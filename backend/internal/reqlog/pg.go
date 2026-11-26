package reqlog

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	cgsql "github.com/ti/common-go/dependencies/sql" // registers the postgres (lib/pq) driver
)

// migrations are applied in order, each once, under an advisory lock. Every
// statement is also idempotent on its own (IF NOT EXISTS).
var migrations = []string{
	// 1: request log + session affinity.
	`
CREATE TABLE IF NOT EXISTS request_logs (
	id               BIGSERIAL PRIMARY KEY,
	ts               TIMESTAMPTZ      NOT NULL DEFAULT now(),
	api_key          TEXT             NOT NULL DEFAULT '',
	session_key      TEXT             NOT NULL DEFAULT '',
	session_source   TEXT             NOT NULL DEFAULT '',
	account_id       TEXT             NOT NULL DEFAULT '',
	account_username TEXT             NOT NULL DEFAULT '',
	acp_session_id   TEXT             NOT NULL DEFAULT '',
	affinity         TEXT             NOT NULL DEFAULT '',
	model            TEXT             NOT NULL DEFAULT '',
	requested_model  TEXT             NOT NULL DEFAULT '',
	stream           BOOLEAN          NOT NULL DEFAULT false,
	stop_reason      TEXT             NOT NULL DEFAULT '',
	input_tokens     INTEGER          NOT NULL DEFAULT 0,
	output_tokens    INTEGER          NOT NULL DEFAULT 0,
	credits          DOUBLE PRECISION NOT NULL DEFAULT 0,
	latency_ms       BIGINT           NOT NULL DEFAULT 0,
	attempts         INTEGER          NOT NULL DEFAULT 0,
	failovers        INTEGER          NOT NULL DEFAULT 0,
	error            TEXT             NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS request_logs_ts_idx         ON request_logs (ts);
CREATE INDEX IF NOT EXISTS request_logs_session_id_idx ON request_logs (session_key, id DESC);
CREATE INDEX IF NOT EXISTS request_logs_account_id_idx ON request_logs (account_id, id DESC);
CREATE INDEX IF NOT EXISTS request_logs_account_ts_idx ON request_logs (account_id, ts);

CREATE TABLE IF NOT EXISTS session_affinity (
	session_key      TEXT PRIMARY KEY,
	source           TEXT             NOT NULL DEFAULT '',
	api_key          TEXT             NOT NULL DEFAULT '',
	account_id       TEXT             NOT NULL,
	account_username TEXT             NOT NULL DEFAULT '',
	first_seen       TIMESTAMPTZ      NOT NULL DEFAULT now(),
	last_seen        TIMESTAMPTZ      NOT NULL DEFAULT now(),
	requests         BIGINT           NOT NULL DEFAULT 0,
	credits          DOUBLE PRECISION NOT NULL DEFAULT 0,
	repins           INTEGER          NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS session_affinity_last_seen_idx ON session_affinity (last_seen DESC);
CREATE INDEX IF NOT EXISTS session_affinity_account_idx   ON session_affinity (account_id, last_seen DESC);
`,
}

const migrateLockID = 7_302_114_551 // arbitrary, constant per app

// pgOpen opens the database through common-go (lib/pq), creating the database
// first if it does not exist yet.
func pgOpen(ctx context.Context, dsn string) (*sql.DB, error) {
	u, err := url.Parse(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse dsn: %w", err)
	}
	if strings.Trim(u.Path, "/") == "" {
		return nil, errors.New("dsn must name a database (postgres://user:pass@host:5432/<db>)")
	}
	octx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	d, err := cgsql.New(octx, dsn)
	if err != nil && strings.Contains(err.Error(), "3D000") { // invalid_catalog_name
		if cerr := createDatabase(octx, u); cerr != nil {
			return nil, fmt.Errorf("%v; create database: %w", err, cerr)
		}
		d, err = cgsql.New(octx, dsn)
	}
	if err != nil {
		return nil, err
	}
	s, ok := d.(*cgsql.SQL)
	if !ok || s.DB == nil {
		return nil, errors.New("unexpected database implementation")
	}
	s.SetMaxOpenConns(8)
	s.SetMaxIdleConns(4)
	s.SetConnMaxIdleTime(5 * time.Minute)
	return s.DB, nil
}

// createDatabase creates u's database via the server's maintenance database.
// (common-go's EnsureDatabase emits MySQL syntax, so it is not used here.)
func createDatabase(ctx context.Context, u *url.URL) error {
	name := strings.Trim(u.Path, "/")
	admin := *u
	admin.Path = "/postgres"
	d, err := cgsql.New(ctx, admin.String())
	if err != nil {
		return err
	}
	defer d.Close(ctx)
	_, err = d.(*cgsql.SQL).ExecContext(ctx, `CREATE DATABASE "`+strings.ReplaceAll(name, `"`, `""`)+`"`)
	if err != nil && strings.Contains(err.Error(), "already exists") {
		return nil
	}
	return err
}

func pgMigrate(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock($1)`, migrateLockID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`); err != nil {
		return err
	}
	var current int
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&current); err != nil {
		return err
	}
	for i := current; i < len(migrations); i++ {
		if _, err := tx.ExecContext(ctx, migrations[i]); err != nil {
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, i+1); err != nil {
			return err
		}
	}
	return tx.Commit()
}

const logColCount = 19

const insertLogPrefix = `INSERT INTO request_logs (ts, api_key, session_key, session_source, account_id,
	account_username, acp_session_id, affinity, model, requested_model, stream, stop_reason,
	input_tokens, output_tokens, credits, latency_ms, attempts, failovers, error) VALUES `

const upsertAffinity = `INSERT INTO session_affinity (session_key, source, api_key, account_id,
	account_username, first_seen, last_seen, requests, credits, repins)
	VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
	ON CONFLICT (session_key) DO UPDATE SET
		repins = session_affinity.repins + $10 + CASE WHEN session_affinity.account_id <> EXCLUDED.account_id THEN 1 ELSE 0 END,
		source = EXCLUDED.source,
		api_key = EXCLUDED.api_key,
		account_id = EXCLUDED.account_id,
		account_username = EXCLUDED.account_username,
		last_seen = GREATEST(session_affinity.last_seen, EXCLUDED.last_seen),
		requests = session_affinity.requests + EXCLUDED.requests,
		credits = session_affinity.credits + EXCLUDED.credits`

// pgInsert writes a batch of request-log records in one transaction: a single
// multi-row INSERT for the logs, and one merged upsert per distinct client
// session (a session appearing several times in one batch collapses into one
// statement). The batch is capped (writer flushes at <=128) well under
// Postgres's 65535-parameter limit.
func pgInsert(ctx context.Context, db *sql.DB, recs []Record) error {
	if len(recs) == 0 {
		return nil
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var sb strings.Builder
	sb.WriteString(insertLogPrefix)
	args := make([]any, 0, len(recs)*logColCount)
	for i, r := range recs {
		if i > 0 {
			sb.WriteByte(',')
		}
		sb.WriteByte('(')
		for j := 0; j < logColCount; j++ {
			if j > 0 {
				sb.WriteByte(',')
			}
			sb.WriteByte('$')
			sb.WriteString(strconv.Itoa(i*logColCount + j + 1))
		}
		sb.WriteByte(')')
		args = append(args, r.Time, r.APIKey, r.SessionKey, r.SessionSource, r.AccountID,
			r.AccountUsername, r.ACPSessionID, r.Affinity, r.Model, r.RequestedModel,
			r.Stream, r.StopReason, r.InputTokens, r.OutputTokens, r.Credits, r.LatencyMs,
			r.Attempts, r.Failovers, r.Error)
	}
	if _, err := tx.ExecContext(ctx, sb.String(), args...); err != nil {
		return err
	}

	for _, m := range mergeAffinity(recs) {
		if _, err := tx.ExecContext(ctx, upsertAffinity, m.sessionKey, m.source, m.apiKey,
			m.accountID, m.accountUsername, m.firstSeen, m.lastSeen, m.requests, m.credits, m.repins); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// affAgg is one session's merged affinity update within a batch.
type affAgg struct {
	sessionKey, source, apiKey string
	accountID, accountUsername string
	firstSeen, lastSeen        time.Time
	requests, repins           int
	credits                    float64
	prevAccount                string
}

// mergeAffinity collapses a batch's records into one update per client session,
// in first-seen order. requests is the count, credits the sum, and repins the
// number of account changes seen within the batch (the final account is used
// for the upsert; the DB-vs-final boundary repin is added in SQL).
func mergeAffinity(recs []Record) []affAgg {
	idx := map[string]int{}
	out := make([]affAgg, 0, len(recs))
	for _, r := range recs {
		if r.SessionKey == "" || r.AccountID == "" {
			continue
		}
		i, ok := idx[r.SessionKey]
		if !ok {
			idx[r.SessionKey] = len(out)
			out = append(out, affAgg{
				sessionKey: r.SessionKey, source: r.SessionSource, apiKey: r.APIKey,
				accountID: r.AccountID, accountUsername: r.AccountUsername,
				firstSeen: r.Time, lastSeen: r.Time, requests: 1, credits: r.Credits,
				prevAccount: r.AccountID,
			})
			continue
		}
		a := &out[i]
		if a.prevAccount != r.AccountID {
			a.repins++
		}
		a.prevAccount = r.AccountID
		a.source, a.apiKey, a.accountID, a.accountUsername = r.SessionSource, r.APIKey, r.AccountID, r.AccountUsername
		if r.Time.After(a.lastSeen) {
			a.lastSeen = r.Time
		}
		if r.Time.Before(a.firstSeen) {
			a.firstSeen = r.Time
		}
		a.requests++
		a.credits += r.Credits
	}
	return out
}

func pgPrune(ctx context.Context, db *sql.DB, before time.Time) (int64, error) {
	res, err := db.ExecContext(ctx, `DELETE FROM request_logs WHERE ts < $1`, before)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	res, err = db.ExecContext(ctx, `DELETE FROM session_affinity WHERE last_seen < $1`, before)
	if err != nil {
		return n, err
	}
	m, _ := res.RowsAffected()
	return n + m, nil
}

const logCols = `id, ts, api_key, session_key, session_source, account_id, account_username,
	acp_session_id, affinity, model, requested_model, stream, stop_reason, input_tokens,
	output_tokens, credits, latency_ms, attempts, failovers, error`

func scanRecords(rows *sql.Rows) ([]Record, error) {
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		var r Record
		if err := rows.Scan(&r.ID, &r.Time, &r.APIKey, &r.SessionKey, &r.SessionSource, &r.AccountID,
			&r.AccountUsername, &r.ACPSessionID, &r.Affinity, &r.Model, &r.RequestedModel, &r.Stream,
			&r.StopReason, &r.InputTokens, &r.OutputTokens, &r.Credits, &r.LatencyMs, &r.Attempts,
			&r.Failovers, &r.Error); err != nil {
			return nil, err
		}
		r.Time = r.Time.UTC()
		out = append(out, r)
	}
	return out, rows.Err()
}

// where builds a parameterised WHERE clause.
type where struct {
	conds []string
	args  []any
}

func (w *where) add(cond string, v any) {
	w.args = append(w.args, v)
	w.conds = append(w.conds, strings.ReplaceAll(cond, "?", "$"+strconv.Itoa(len(w.args))))
}

func (w *where) String() string {
	if len(w.conds) == 0 {
		return ""
	}
	return " WHERE " + strings.Join(w.conds, " AND ")
}

func pgList(ctx context.Context, db *sql.DB, f Filter) (Page, error) {
	var w where
	if f.SessionKey != "" {
		w.add("session_key = ?", f.SessionKey)
	}
	if f.AccountID != "" {
		w.add("account_id = ?", f.AccountID)
	}
	switch f.Status {
	case "ok":
		w.conds = append(w.conds, "error = ''")
	case "error":
		w.conds = append(w.conds, "error <> ''")
	}
	if !f.From.IsZero() {
		w.add("ts >= ?", f.From)
	}
	if !f.To.IsZero() {
		w.add("ts < ?", f.To)
	}
	if f.Before > 0 {
		w.add("id < ?", f.Before)
	}
	q := `SELECT ` + logCols + ` FROM request_logs` + w.String() + ` ORDER BY id DESC LIMIT ` + strconv.Itoa(f.Limit+1)
	rows, err := db.QueryContext(ctx, q, w.args...)
	if err != nil {
		return Page{}, err
	}
	recs, err := scanRecords(rows)
	if err != nil {
		return Page{}, err
	}
	p := Page{Records: recs}
	if len(recs) > f.Limit {
		p.Records = recs[:f.Limit]
		p.NextBefore = p.Records[f.Limit-1].ID
	}
	return p, nil
}

const sessCols = `session_key, source, api_key, account_id, account_username, first_seen, last_seen, requests, credits, repins`

func scanSessions(rows *sql.Rows) ([]Session, error) {
	defer rows.Close()
	out := []Session{}
	for rows.Next() {
		var s Session
		if err := rows.Scan(&s.SessionKey, &s.Source, &s.APIKey, &s.AccountID, &s.AccountUsername,
			&s.FirstSeen, &s.LastSeen, &s.Requests, &s.Credits, &s.Repins); err != nil {
			return nil, err
		}
		s.FirstSeen, s.LastSeen = s.FirstSeen.UTC(), s.LastSeen.UTC()
		out = append(out, s)
	}
	return out, rows.Err()
}

func pgSessions(ctx context.Context, db *sql.DB, f SessionFilter) ([]Session, error) {
	var w where
	if f.AccountID != "" {
		w.add("account_id = ?", f.AccountID)
	}
	if f.Query != "" {
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(f.Query)
		w.add("session_key ILIKE ?", esc+"%")
	}
	q := `SELECT ` + sessCols + ` FROM session_affinity` + w.String() +
		` ORDER BY last_seen DESC LIMIT ` + strconv.Itoa(f.Limit) + ` OFFSET ` + strconv.Itoa(f.Offset)
	rows, err := db.QueryContext(ctx, q, w.args...)
	if err != nil {
		return nil, err
	}
	return scanSessions(rows)
}

func pgLivePins(ctx context.Context, db *sql.DB, since time.Time) ([]Session, error) {
	rows, err := db.QueryContext(ctx, `SELECT `+sessCols+` FROM session_affinity WHERE last_seen >= $1
		ORDER BY last_seen DESC LIMIT 100000`, since)
	if err != nil {
		return nil, err
	}
	return scanSessions(rows)
}

func pgCredits(ctx context.Context, db *sql.DB, d *CreditsDetail) error {
	args := []any{d.AccountID, d.From, d.To}
	const rng = ` FROM request_logs WHERE account_id = $1 AND ts >= $2 AND ts < $3`
	t := &d.Totals
	if err := db.QueryRowContext(ctx, `SELECT count(*), count(*) FILTER (WHERE error <> ''),
		COALESCE(sum(credits),0), COALESCE(sum(input_tokens),0), COALESCE(sum(output_tokens),0),
		count(DISTINCT NULLIF(session_key,'')), COALESCE(avg(latency_ms),0)`+rng, args...).
		Scan(&t.Requests, &t.Errors, &t.Credits, &t.InputTokens, &t.OutputTokens, &t.Sessions, &t.AvgLatencyMs); err != nil {
		return fmt.Errorf("totals: %w", err)
	}

	unit := "hour"
	if d.Bucket == "day" {
		unit = "day"
	}
	rows, err := db.QueryContext(ctx, `SELECT date_trunc('`+unit+`', ts, 'UTC') AS b, count(*),
		count(*) FILTER (WHERE error <> ''), COALESCE(sum(credits),0), COALESCE(sum(input_tokens),0),
		COALESCE(sum(output_tokens),0)`+rng+` GROUP BY b ORDER BY b`, args...)
	if err != nil {
		return fmt.Errorf("series: %w", err)
	}
	for rows.Next() {
		var p Point
		if err := rows.Scan(&p.T, &p.Requests, &p.Errors, &p.Credits, &p.InputTokens, &p.OutputTokens); err != nil {
			rows.Close()
			return err
		}
		d.Series = append(d.Series, p)
	}
	rows.Close()

	rows, err = db.QueryContext(ctx, `SELECT model, count(*), COALESCE(sum(credits),0)`+rng+
		` GROUP BY model ORDER BY 3 DESC, 2 DESC LIMIT 20`, args...)
	if err != nil {
		return fmt.Errorf("models: %w", err)
	}
	d.Models = []ModelUsage{}
	for rows.Next() {
		var m ModelUsage
		if err := rows.Scan(&m.Model, &m.Requests, &m.Credits); err != nil {
			rows.Close()
			return err
		}
		d.Models = append(d.Models, m)
	}
	rows.Close()

	rows, err = db.QueryContext(ctx, `SELECT session_key, max(session_source), max(api_key), $1::text,
		max(account_username), min(ts), max(ts), count(*), COALESCE(sum(credits),0), 0`+rng+
		` AND session_key <> '' GROUP BY session_key ORDER BY 9 DESC, 8 DESC LIMIT 10`, args...)
	if err != nil {
		return fmt.Errorf("sessions: %w", err)
	}
	if d.Sessions, err = scanSessions(rows); err != nil {
		return err
	}

	rows, err = db.QueryContext(ctx, `SELECT `+logCols+rng+` ORDER BY id DESC LIMIT 20`, args...)
	if err != nil {
		return fmt.Errorf("recent: %w", err)
	}
	d.Recent, err = scanRecords(rows)
	return err
}
