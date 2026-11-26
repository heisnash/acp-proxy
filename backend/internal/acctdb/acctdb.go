// Package acctdb persists "managed" accounts (added through the admin UI, incl.
// custom accounts tied to the operator's own Identity Center) in the shared
// Postgres database, so they survive pod restarts and are visible and ownable
// on every replica. Identity-Center-synced accounts need no such store (every
// replica rebuilds them from the directory); config accounts come from the
// config file. Only UI/custom accounts have no other source of truth.
//
// It uses its own small connection pool (common-go lib/pq) and a single
// idempotent CREATE TABLE, deliberately independent of the request-log package's
// schema_migrations sequence so the two never contend over migration versions.
package acctdb

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	cgsql "github.com/ti/common-go/dependencies/sql" // registers the postgres (lib/pq) driver
)

// Account is one persisted managed account. It mirrors the fields of
// store.Account that are not derivable at runtime.
type Account struct {
	ID        string
	Username  string
	Source    string // "custom" | "ui"
	StartURL  string
	Region    string
	Password  string // sealed ("enc:..."); empty for custom accounts
	Models    []string
	Disabled  bool
	AutoLogin bool
	CreatedAt time.Time
}

// Store is the Postgres-backed managed-account store. Methods return
// ErrNotReady until the background connection is established.
type Store struct {
	dsn string
	log *slog.Logger

	db   atomic.Pointer[sql.DB]
	once sync.Once
}

// ErrNotReady is returned while the database connection is not yet established.
var ErrNotReady = errors.New("acctdb: database not connected yet")

const createTable = `
CREATE TABLE IF NOT EXISTS managed_accounts (
	id          TEXT PRIMARY KEY,
	username    TEXT        NOT NULL DEFAULT '',
	source      TEXT        NOT NULL DEFAULT 'ui',
	start_url   TEXT        NOT NULL DEFAULT '',
	region      TEXT        NOT NULL DEFAULT '',
	password    TEXT        NOT NULL DEFAULT '',
	models      TEXT        NOT NULL DEFAULT '',
	disabled    BOOLEAN     NOT NULL DEFAULT false,
	auto_login  BOOLEAN     NOT NULL DEFAULT false,
	created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);`

// New builds a store for the given DSN. Call Start to connect.
func New(dsn string, log *slog.Logger) *Store {
	if log == nil {
		log = slog.Default()
	}
	return &Store{dsn: dsn, log: log}
}

// Start connects in the background (retrying) and creates the table once
// connected, so the proxy keeps serving while Postgres is unavailable. onReady
// (optional) runs once after the first successful connect, e.g. to load accounts.
func (s *Store) Start(ctx context.Context, onReady func(context.Context)) {
	if s.dsn == "" {
		return
	}
	go func() {
		backoff := 2 * time.Second
		for {
			db, err := open(ctx, s.dsn)
			if err == nil {
				s.db.Store(db)
				s.log.Info("acctdb: connected to postgres")
				if onReady != nil {
					onReady(ctx)
				}
				go func() { <-ctx.Done(); _ = db.Close() }()
				return
			}
			s.log.Warn("acctdb: postgres unavailable; managed accounts not yet persistent, retrying", "err", err, "retryIn", backoff)
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
			}
			if backoff < time.Minute {
				backoff *= 2
			}
		}
	}()
}

// Ready reports whether the store is connected.
func (s *Store) Ready() bool { return s.db.Load() != nil }

// Close releases the connection.
func (s *Store) Close() {
	if db := s.db.Load(); db != nil {
		_ = db.Close()
	}
}

// Upsert inserts or replaces a managed account.
func (s *Store) Upsert(ctx context.Context, a Account) error {
	db := s.db.Load()
	if db == nil {
		return ErrNotReady
	}
	models, _ := json.Marshal(a.Models)
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now().UTC()
	}
	_, err := db.ExecContext(ctx, `
		INSERT INTO managed_accounts (id, username, source, start_url, region, password, models, disabled, auto_login, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		ON CONFLICT (id) DO UPDATE SET
			username = EXCLUDED.username, source = EXCLUDED.source, start_url = EXCLUDED.start_url,
			region = EXCLUDED.region, password = EXCLUDED.password, models = EXCLUDED.models,
			disabled = EXCLUDED.disabled, auto_login = EXCLUDED.auto_login`,
		a.ID, a.Username, a.Source, a.StartURL, a.Region, a.Password, string(models), a.Disabled, a.AutoLogin, a.CreatedAt)
	return err
}

// Delete removes a managed account. A no-op (nil) when the id is absent.
func (s *Store) Delete(ctx context.Context, id string) error {
	db := s.db.Load()
	if db == nil {
		return ErrNotReady
	}
	_, err := db.ExecContext(ctx, `DELETE FROM managed_accounts WHERE id = $1`, id)
	return err
}

// List returns all persisted managed accounts.
func (s *Store) List(ctx context.Context) ([]Account, error) {
	db := s.db.Load()
	if db == nil {
		return nil, ErrNotReady
	}
	rows, err := db.QueryContext(ctx, `SELECT id, username, source, start_url, region, password, models, disabled, auto_login, created_at FROM managed_accounts`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Account
	for rows.Next() {
		var a Account
		var models string
		if err := rows.Scan(&a.ID, &a.Username, &a.Source, &a.StartURL, &a.Region, &a.Password, &models, &a.Disabled, &a.AutoLogin, &a.CreatedAt); err != nil {
			return nil, err
		}
		if models != "" {
			_ = json.Unmarshal([]byte(models), &a.Models)
		}
		a.CreatedAt = a.CreatedAt.UTC()
		out = append(out, a)
	}
	return out, rows.Err()
}

// open connects and ensures the table exists, creating the database first if the
// server reports it is missing (mirrors the request-log package).
func open(ctx context.Context, dsn string) (*sql.DB, error) {
	u, err := url.Parse(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse dsn: %w", err)
	}
	if strings.Trim(u.Path, "/") == "" {
		return nil, errors.New("dsn must name a database")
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
	s.SetMaxOpenConns(4)
	s.SetMaxIdleConns(2)
	s.SetConnMaxIdleTime(5 * time.Minute)
	if _, err := s.DB.ExecContext(octx, createTable); err != nil {
		_ = s.DB.Close()
		return nil, fmt.Errorf("create table: %w", err)
	}
	return s.DB, nil
}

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
