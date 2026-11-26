// Package reqlog records every /v1/messages request (which client session went
// to which kiro account / ACP session, tokens, credits, latency, outcome) and
// persists the client-session → account affinity map.
//
// Storage is Postgres when configured (dependencies.db) and reachable; the
// proxy never depends on it. Without a database — or while it is unreachable —
// records are kept in a bounded in-memory ring so the admin console still
// works, and affinity lives only in memory. A background loop keeps trying to
// connect, and once connected runs idempotent migrations and switches over.
package reqlog

import (
	"context"
	"database/sql"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Record is one request log row.
type Record struct {
	ID              int64     `json:"id"`
	Time            time.Time `json:"time"`
	APIKey          string    `json:"apiKey"`
	SessionKey      string    `json:"sessionKey"`
	SessionSource   string    `json:"sessionSource"`
	AccountID       string    `json:"accountId"`
	AccountUsername string    `json:"accountUsername"`
	ACPSessionID    string    `json:"acpSessionId"`
	Affinity        string    `json:"affinity"` // hit | new | repin | ""
	Model           string    `json:"model"`
	RequestedModel  string    `json:"requestedModel"`
	Stream          bool      `json:"stream"`
	StopReason      string    `json:"stopReason"`
	InputTokens     int       `json:"inputTokens"`
	OutputTokens    int       `json:"outputTokens"`
	Credits         float64   `json:"credits"`
	LatencyMs       int64     `json:"latencyMs"`
	Attempts        int       `json:"attempts"`
	Failovers       int       `json:"failovers"`
	Error           string    `json:"error,omitempty"`
}

// Session is one row of the client-session → account affinity table.
type Session struct {
	SessionKey      string    `json:"sessionKey"`
	Source          string    `json:"source"`
	APIKey          string    `json:"apiKey"`
	AccountID       string    `json:"accountId"`
	AccountUsername string    `json:"accountUsername"`
	FirstSeen       time.Time `json:"firstSeen"`
	LastSeen        time.Time `json:"lastSeen"`
	Requests        int64     `json:"requests"`
	Credits         float64   `json:"credits"`
	Repins          int       `json:"repins"`
	Live            bool      `json:"live"` // pin still active in the router (set by the server)
}

// Filter selects request logs (newest first).
type Filter struct {
	SessionKey string
	AccountID  string
	Status     string // "", "ok", "error"
	From, To   time.Time
	Before     int64 // cursor: only ids < Before
	Limit      int
}

// Page is a page of request logs.
type Page struct {
	Records    []Record `json:"records"`
	NextBefore int64    `json:"nextBefore,omitempty"` // 0 when no more
}

// SessionFilter selects affinity rows (most recent first).
type SessionFilter struct {
	AccountID string
	Query     string // session-key prefix
	Limit     int
	Offset    int
}

// Totals aggregates request logs.
type Totals struct {
	Requests     int64   `json:"requests"`
	Errors       int64   `json:"errors"`
	Credits      float64 `json:"credits"`
	InputTokens  int64   `json:"inputTokens"`
	OutputTokens int64   `json:"outputTokens"`
	Sessions     int64   `json:"sessions"`
	AvgLatencyMs float64 `json:"avgLatencyMs"`
}

// Point is one bucket of a usage time series.
type Point struct {
	T            time.Time `json:"t"`
	Requests     int64     `json:"requests"`
	Errors       int64     `json:"errors"`
	Credits      float64   `json:"credits"`
	InputTokens  int64     `json:"inputTokens"`
	OutputTokens int64     `json:"outputTokens"`
}

// ModelUsage is per-model usage within a range.
type ModelUsage struct {
	Model    string  `json:"model"`
	Requests int64   `json:"requests"`
	Credits  float64 `json:"credits"`
}

// CreditsDetail is one account's usage breakdown over a range.
type CreditsDetail struct {
	AccountID string       `json:"accountId"`
	Range     string       `json:"range"`
	Bucket    string       `json:"bucket"` // hour | day
	From      time.Time    `json:"from"`
	To        time.Time    `json:"to"`
	Totals    Totals       `json:"totals"`
	Series    []Point      `json:"series"`
	Models    []ModelUsage `json:"models"`
	Sessions  []Session    `json:"sessions"` // top sessions by credits in range
	Recent    []Record     `json:"recent"`
}

// Options configures the logger.
type Options struct {
	DSN       string        // postgres://… ; empty = memory only
	Retention time.Duration // delete rows older than this (default 7 days)
	MemSize   int           // in-memory ring size (default 2000)
	// Disabled turns request logging off entirely: nothing is stored (neither
	// Postgres nor the in-memory ring) and the /logs views are empty. Session
	// affinity still works in memory within a pod but is not persisted.
	Disabled bool
	Logger   *slog.Logger
}

// Logger is the request log + affinity persistence.
type Logger struct {
	opt Options
	log *slog.Logger
	db  atomic.Pointer[sql.DB]

	ch     chan Record
	wg     sync.WaitGroup
	cancel context.CancelFunc
	// onConnect runs once after the database becomes available (e.g. to restore
	// affinity pins from it).
	onConnect func(context.Context)

	memMu    sync.Mutex
	mem      []Record // ring, oldest first once full
	memPos   int
	memFull  bool
	nextID   int64
	sessions map[string]*Session
	lastErr  atomic.Int64 // unix seconds of the last logged write error
}

// New builds a logger. Call Start to connect and begin writing.
func New(opt Options) *Logger {
	if opt.Retention <= 0 {
		opt.Retention = 7 * 24 * time.Hour
	}
	if opt.MemSize <= 0 {
		opt.MemSize = 2000
	}
	if opt.Logger == nil {
		opt.Logger = slog.Default()
	}
	return &Logger{opt: opt, log: opt.Logger, ch: make(chan Record, 4096), sessions: map[string]*Session{}}
}

// OnConnect registers fn to run (once) when the database becomes available.
// Must be called before Start.
func (l *Logger) OnConnect(fn func(context.Context)) { l.onConnect = fn }

// Start connects to the database (in the background, retrying), runs
// migrations, and starts the writer and retention loops.
func (l *Logger) Start(ctx context.Context) {
	if l.opt.Disabled {
		l.log.Info("request log: disabled by config (logs.enabled=false); not storing request logs")
		return
	}
	ctx, l.cancel = context.WithCancel(ctx)
	l.wg.Add(1)
	go func() { defer l.wg.Done(); l.writer(ctx) }()
	if strings.TrimSpace(l.opt.DSN) == "" {
		l.log.Warn("request log: no database configured (dependencies.db); logs and session affinity are in-memory only")
		return
	}
	l.wg.Add(1)
	go func() { defer l.wg.Done(); l.connectLoop(ctx) }()
}

// Close stops the loops after flushing queued records (bounded wait).
func (l *Logger) Close() {
	if l.cancel != nil {
		l.cancel()
	}
	done := make(chan struct{})
	go func() { l.wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
	}
	if db := l.db.Load(); db != nil {
		_ = db.Close()
	}
}

// Persistent reports whether records are going to Postgres.
func (l *Logger) Persistent() bool { return l.db.Load() != nil }

// Write records one request (non-blocking; drops with a warning if the queue is
// full). The record is visible in memory immediately.
func (l *Logger) Write(r Record) {
	if l.opt.Disabled {
		return
	}
	if r.Time.IsZero() {
		r.Time = time.Now().UTC()
	}
	r.Time = r.Time.UTC()
	l.memAdd(&r)
	select {
	case l.ch <- r:
	default:
		l.warnOnce("request log queue full; dropping record")
	}
}

func (l *Logger) warnOnce(msg string, args ...any) {
	now := time.Now().Unix()
	if prev := l.lastErr.Load(); now-prev >= 60 && l.lastErr.CompareAndSwap(prev, now) {
		l.log.Warn(msg, args...)
	}
}

const logBatchSize = 128

// writer drains the record queue into batches and hands each full or timed-out
// batch to a dedicated flusher goroutine (double buffering), so it keeps
// draining the queue while the previous batch is being written to Postgres
// instead of blocking on the database.
func (l *Logger) writer(ctx context.Context) {
	flushCh := make(chan []Record, 8)
	var fwg sync.WaitGroup
	fwg.Add(1)
	go func() { defer fwg.Done(); l.flusher(ctx, flushCh) }()
	defer func() { close(flushCh); fwg.Wait() }()

	batch := make([]Record, 0, logBatchSize)
	hand := func() {
		if len(batch) == 0 {
			return
		}
		flushCh <- batch // ownership passes to the flusher
		batch = make([]Record, 0, logBatchSize)
	}
	tick := time.NewTicker(500 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case r := <-l.ch:
			batch = append(batch, r)
			if len(batch) >= logBatchSize {
				hand()
			}
		case <-tick.C:
			hand()
		case <-ctx.Done():
			for {
				select {
				case r := <-l.ch:
					batch = append(batch, r)
					if len(batch) >= logBatchSize {
						hand()
					}
				default:
					hand()
					return
				}
			}
		}
	}
}

// flusher writes handed-off batches to Postgres, one at a time, with a single
// bounded retry before dropping the batch with a warning.
func (l *Logger) flusher(ctx context.Context, in <-chan []Record) {
	for batch := range in {
		db := l.db.Load()
		if db == nil {
			continue // no database: the records are already in the memory ring
		}
		var err error
		for attempt := 0; attempt < 2; attempt++ {
			fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
			err = pgInsert(fctx, db, batch)
			cancel()
			if err == nil {
				break
			}
		}
		if err != nil {
			l.warnOnce("request log write failed (dropping batch)", "err", err, "records", len(batch))
		}
	}
}

func (l *Logger) connectLoop(ctx context.Context) {
	backoff := 5 * time.Second
	for {
		db, err := pgOpen(ctx, l.opt.DSN)
		if err == nil {
			mctx, cancel := context.WithTimeout(ctx, time.Minute)
			err = pgMigrate(mctx, db)
			cancel()
			if err != nil {
				_ = db.Close()
			}
		}
		if err == nil {
			l.db.Store(db)
			l.log.Info("request log: connected to postgres; migrations applied")
			if l.onConnect != nil {
				l.onConnect(ctx)
			}
			l.retentionLoop(ctx, db)
			return
		}
		l.log.Warn("request log: postgres unavailable; using in-memory logs and affinity", "err", err, "retryIn", backoff)
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		if backoff < 5*time.Minute {
			backoff *= 2
		}
	}
}

func (l *Logger) retentionLoop(ctx context.Context, db *sql.DB) {
	run := func() {
		rctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
		defer cancel()
		n, err := pgPrune(rctx, db, time.Now().Add(-l.opt.Retention))
		if err != nil {
			l.log.Warn("request log: retention prune failed", "err", err)
		} else if n > 0 {
			l.log.Info("request log: pruned old rows", "rows", n)
		}
	}
	run()
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			run()
		}
	}
}

// --- reads (Postgres when connected, else memory) ---

// List returns request logs matching f, newest first.
func (l *Logger) List(ctx context.Context, f Filter) (Page, error) {
	f.Limit = clampLimit(f.Limit, 50, 200)
	if db := l.db.Load(); db != nil {
		return pgList(ctx, db, f)
	}
	return l.memList(f), nil
}

// Sessions returns affinity rows, most recently used first.
func (l *Logger) Sessions(ctx context.Context, f SessionFilter) ([]Session, error) {
	f.Limit = clampLimit(f.Limit, 50, 500)
	if f.Offset < 0 {
		f.Offset = 0
	}
	if db := l.db.Load(); db != nil {
		return pgSessions(ctx, db, f)
	}
	return l.memSessions(f), nil
}

// LivePins returns persisted pins used since `since` (for restoring affinity).
func (l *Logger) LivePins(ctx context.Context, since time.Time) ([]Session, error) {
	db := l.db.Load()
	if db == nil {
		return nil, nil
	}
	return pgLivePins(ctx, db, since)
}

// Credits returns one account's usage detail. rng is 24h, 7d or 30d.
func (l *Logger) Credits(ctx context.Context, accountID, rng string, now time.Time) (CreditsDetail, error) {
	d := CreditsDetail{AccountID: accountID}
	d.Range, d.Bucket, d.From, d.To = rangeBounds(rng, now)
	var err error
	if db := l.db.Load(); db != nil {
		err = pgCredits(ctx, db, &d)
	} else {
		l.memCredits(&d)
	}
	if err != nil {
		return d, err
	}
	d.Series = fillSeries(d.Series, d.Bucket, d.From, d.To)
	return d, nil
}

func rangeBounds(rng string, now time.Time) (string, string, time.Time, time.Time) {
	now = now.UTC()
	switch rng {
	case "7d":
		to := truncDay(now).Add(24 * time.Hour)
		return "7d", "day", to.Add(-7 * 24 * time.Hour), to
	case "30d":
		to := truncDay(now).Add(24 * time.Hour)
		return "30d", "day", to.Add(-30 * 24 * time.Hour), to
	default:
		to := now.Truncate(time.Hour).Add(time.Hour)
		return "24h", "hour", to.Add(-24 * time.Hour), to
	}
}

func truncDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

func bucketOf(t time.Time, bucket string) time.Time {
	t = t.UTC()
	if bucket == "day" {
		return truncDay(t)
	}
	return t.Truncate(time.Hour)
}

// fillSeries returns one point per bucket in [from, to), zero-filled.
func fillSeries(pts []Point, bucket string, from, to time.Time) []Point {
	step := time.Hour
	if bucket == "day" {
		step = 24 * time.Hour
	}
	byT := map[int64]Point{}
	for _, p := range pts {
		byT[bucketOf(p.T, bucket).Unix()] = p
	}
	out := []Point{}
	for t := from; t.Before(to); t = t.Add(step) {
		p := byT[t.Unix()]
		p.T = t
		out = append(out, p)
	}
	return out
}

func clampLimit(n, def, max int) int {
	if n <= 0 {
		return def
	}
	if n > max {
		return max
	}
	return n
}

// --- memory fallback ---

func (l *Logger) memAdd(r *Record) {
	l.memMu.Lock()
	defer l.memMu.Unlock()
	l.nextID++
	r.ID = l.nextID
	if len(l.mem) < l.opt.MemSize {
		l.mem = append(l.mem, *r)
	} else {
		l.mem[l.memPos] = *r
		l.memPos = (l.memPos + 1) % l.opt.MemSize
		l.memFull = true
	}
	if r.SessionKey == "" || r.AccountID == "" {
		return
	}
	s := l.sessions[r.SessionKey]
	if s == nil {
		if len(l.sessions) >= l.opt.MemSize*5 {
			l.evictOldestSessionLocked()
		}
		s = &Session{SessionKey: r.SessionKey, FirstSeen: r.Time}
		l.sessions[r.SessionKey] = s
	} else if s.AccountID != r.AccountID {
		s.Repins++
	}
	s.Source, s.APIKey, s.AccountID, s.AccountUsername, s.LastSeen = r.SessionSource, r.APIKey, r.AccountID, r.AccountUsername, r.Time
	s.Requests++
	s.Credits += r.Credits
}

func (l *Logger) evictOldestSessionLocked() {
	var oldK string
	var oldT time.Time
	for k, s := range l.sessions {
		if oldK == "" || s.LastSeen.Before(oldT) {
			oldK, oldT = k, s.LastSeen
		}
	}
	delete(l.sessions, oldK)
}

// memAll returns the ring newest first.
func (l *Logger) memAll() []Record {
	l.memMu.Lock()
	defer l.memMu.Unlock()
	out := make([]Record, 0, len(l.mem))
	n := len(l.mem)
	for i := 0; i < n; i++ {
		idx := i
		if l.memFull {
			idx = (l.memPos + i) % n
		}
		out = append(out, l.mem[idx])
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out
}

func (f Filter) match(r Record) bool {
	if f.SessionKey != "" && r.SessionKey != f.SessionKey {
		return false
	}
	if f.AccountID != "" && r.AccountID != f.AccountID {
		return false
	}
	switch f.Status {
	case "ok":
		if r.Error != "" {
			return false
		}
	case "error":
		if r.Error == "" {
			return false
		}
	}
	if !f.From.IsZero() && r.Time.Before(f.From) {
		return false
	}
	if !f.To.IsZero() && !r.Time.Before(f.To) {
		return false
	}
	if f.Before > 0 && r.ID >= f.Before {
		return false
	}
	return true
}

func (l *Logger) memList(f Filter) Page {
	var p Page
	p.Records = []Record{}
	for _, r := range l.memAll() {
		if !f.match(r) {
			continue
		}
		if len(p.Records) == f.Limit {
			p.NextBefore = p.Records[len(p.Records)-1].ID
			break
		}
		p.Records = append(p.Records, r)
	}
	return p
}

func (l *Logger) memSessions(f SessionFilter) []Session {
	l.memMu.Lock()
	all := make([]Session, 0, len(l.sessions))
	for _, s := range l.sessions {
		if f.AccountID != "" && s.AccountID != f.AccountID {
			continue
		}
		if f.Query != "" && !strings.HasPrefix(strings.ToLower(s.SessionKey), strings.ToLower(f.Query)) {
			continue
		}
		all = append(all, *s)
	}
	l.memMu.Unlock()
	sort.Slice(all, func(i, j int) bool { return all[i].LastSeen.After(all[j].LastSeen) })
	if f.Offset >= len(all) {
		return []Session{}
	}
	all = all[f.Offset:]
	if len(all) > f.Limit {
		all = all[:f.Limit]
	}
	return all
}

func (l *Logger) memCredits(d *CreditsDetail) {
	buckets := map[int64]*Point{}
	models := map[string]*ModelUsage{}
	sess := map[string]*Session{}
	var latency int64
	d.Recent = []Record{}
	for _, r := range l.memAll() {
		if r.AccountID != d.AccountID || r.Time.Before(d.From) || !r.Time.Before(d.To) {
			continue
		}
		t := &d.Totals
		t.Requests++
		t.Credits += r.Credits
		t.InputTokens += int64(r.InputTokens)
		t.OutputTokens += int64(r.OutputTokens)
		latency += r.LatencyMs
		if r.Error != "" {
			t.Errors++
		}
		bt := bucketOf(r.Time, d.Bucket)
		p := buckets[bt.Unix()]
		if p == nil {
			p = &Point{T: bt}
			buckets[bt.Unix()] = p
		}
		p.Requests++
		p.Credits += r.Credits
		p.InputTokens += int64(r.InputTokens)
		p.OutputTokens += int64(r.OutputTokens)
		if r.Error != "" {
			p.Errors++
		}
		m := models[r.Model]
		if m == nil {
			m = &ModelUsage{Model: r.Model}
			models[r.Model] = m
		}
		m.Requests++
		m.Credits += r.Credits
		if r.SessionKey != "" {
			s := sess[r.SessionKey]
			if s == nil {
				s = &Session{SessionKey: r.SessionKey, Source: r.SessionSource, APIKey: r.APIKey, AccountID: r.AccountID, AccountUsername: r.AccountUsername, FirstSeen: r.Time, LastSeen: r.Time}
				sess[r.SessionKey] = s
			}
			s.Requests++
			s.Credits += r.Credits
			if r.Time.Before(s.FirstSeen) {
				s.FirstSeen = r.Time
			}
			if r.Time.After(s.LastSeen) {
				s.LastSeen = r.Time
			}
		}
		if len(d.Recent) < 20 {
			d.Recent = append(d.Recent, r)
		}
	}
	if d.Totals.Requests > 0 {
		d.Totals.AvgLatencyMs = float64(latency) / float64(d.Totals.Requests)
	}
	d.Totals.Sessions = int64(len(sess))
	for _, p := range buckets {
		d.Series = append(d.Series, *p)
	}
	d.Models = []ModelUsage{}
	for _, m := range models {
		d.Models = append(d.Models, *m)
	}
	sort.Slice(d.Models, func(i, j int) bool { return d.Models[i].Credits > d.Models[j].Credits })
	d.Sessions = []Session{}
	for _, s := range sess {
		d.Sessions = append(d.Sessions, *s)
	}
	sort.Slice(d.Sessions, func(i, j int) bool { return d.Sessions[i].Credits > d.Sessions[j].Credits })
	if len(d.Sessions) > 10 {
		d.Sessions = d.Sessions[:10]
	}
}

// AccountTotals returns per-account usage (requests, errors, credits, tokens)
// since the given time — a cheap aggregate for the accounts list. It reads
// Postgres when connected, else the in-memory ring.
func (l *Logger) AccountTotals(ctx context.Context, since time.Time) (map[string]Totals, error) {
	out := map[string]Totals{}
	if db := l.db.Load(); db != nil {
		rows, err := db.QueryContext(ctx, `SELECT account_id, count(*),
			count(*) FILTER (WHERE error <> ''), coalesce(sum(credits),0),
			coalesce(sum(input_tokens),0), coalesce(sum(output_tokens),0)
			FROM request_logs WHERE ts >= $1 AND account_id <> '' GROUP BY account_id`, since)
		if err != nil {
			return out, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			var t Totals
			if err := rows.Scan(&id, &t.Requests, &t.Errors, &t.Credits, &t.InputTokens, &t.OutputTokens); err != nil {
				return out, err
			}
			out[id] = t
		}
		return out, rows.Err()
	}
	for _, r := range l.memAll() {
		if r.AccountID == "" || r.Time.Before(since) {
			continue
		}
		t := out[r.AccountID]
		t.Requests++
		if r.Error != "" {
			t.Errors++
		}
		t.Credits += r.Credits
		t.InputTokens += int64(r.InputTokens)
		t.OutputTokens += int64(r.OutputTokens)
		out[r.AccountID] = t
	}
	return out, nil
}
