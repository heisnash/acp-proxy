package server

import (
	"context"
	"reflect"
	"time"

	"github.com/heisnash/acp-proxy/internal/acctdb"
	"github.com/heisnash/acp-proxy/internal/store"
)

// managedSources are the account sources that live in the shared Postgres store
// (acctdb) rather than being rebuilt from Identity Center or the config file.
// These are the accounts a human adds through the admin UI — custom accounts
// (the operator's own IdC) and provisioned UI accounts — which otherwise have no
// source of truth to survive a restart or to reach a peer replica.
func isManagedSource(src string) bool { return src == "custom" || src == "ui" }

// loadManagedAccounts reconciles the local store with the shared managed-account
// table: it upserts every persisted account and drops local managed accounts
// that were deleted elsewhere. It is a no-op until acctdb is connected, and
// never converges on a read error (so a transient DB blip cannot wipe accounts).
func (s *Server) loadManagedAccounts(ctx context.Context) {
	if s.acctdb == nil || !s.acctdb.Ready() {
		return
	}
	lctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	rows, err := s.acctdb.List(lctx)
	if err != nil {
		s.log.Warn("managed accounts: load failed", "err", err)
		return
	}
	want := make(map[string]bool, len(rows))
	added := 0
	for _, r := range rows {
		want[r.ID] = true
		next := store.Account{
			ID: r.ID, Username: r.Username, Source: r.Source, StartURL: r.StartURL, Region: r.Region,
			Password: r.Password, Models: r.Models, Disabled: r.Disabled, AutoLogin: r.AutoLogin,
			CreatedAt: r.CreatedAt,
		}
		cur, err := s.store.Get(r.ID)
		if err == nil && managedEqual(cur, next) {
			continue // unchanged; avoid a needless store write
		}
		if err != nil {
			added++
		}
		if err := s.store.Upsert(next); err != nil {
			s.log.Warn("managed accounts: upsert failed", "id", r.ID, "err", err)
		}
	}
	// Drop local managed accounts that no longer exist in the shared store (they
	// were deleted on another replica).
	removed := 0
	for _, a := range s.store.List() {
		if isManagedSource(a.Source) && !want[a.ID] {
			_ = s.store.Delete(a.ID)
			s.pool.Forget(a.ID)
			removed++
		}
	}
	if added > 0 || removed > 0 {
		s.log.Info("managed accounts: reconciled from postgres", "total", len(rows), "added", added, "removed", removed)
	}
}

// managedEqual reports whether the persisted fields of two accounts match, so an
// unchanged reload does not rewrite the store file.
func managedEqual(a, b store.Account) bool {
	a.LastLoginAt, b.LastLoginAt = time.Time{}, time.Time{}
	a.CreatedAt, b.CreatedAt = time.Time{}, time.Time{}
	a.IdcUserID, b.IdcUserID = "", ""
	return reflect.DeepEqual(a, b)
}

// persistManaged writes a UI/custom account through to the shared store so peers
// and restarts keep it. Best-effort: a failure is logged, and the 60s reconcile
// loop plus the next write will heal it. No-op for non-managed accounts or when
// no shared store is configured.
func (s *Server) persistManaged(ctx context.Context, id string) {
	if s.acctdb == nil {
		return
	}
	a, err := s.store.Get(id)
	if err != nil || !isManagedSource(a.Source) {
		return
	}
	pctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := s.acctdb.Upsert(pctx, acctdb.Account{
		ID: a.ID, Username: a.Username, Source: a.Source, StartURL: a.StartURL, Region: a.Region,
		Password: a.Password, Models: a.Models, Disabled: a.Disabled, AutoLogin: a.AutoLogin,
		CreatedAt: a.CreatedAt,
	}); err != nil {
		s.log.Warn("managed accounts: persist failed", "id", id, "err", err)
	}
}

// unpersistManaged removes an account from the shared store (best-effort).
func (s *Server) unpersistManaged(ctx context.Context, id string) {
	if s.acctdb == nil {
		return
	}
	pctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := s.acctdb.Delete(pctx, id); err != nil {
		s.log.Warn("managed accounts: delete failed", "id", id, "err", err)
	}
}
