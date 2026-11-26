package server

import (
	"context"
	"sync"
	"time"

	"github.com/heisnash/acp-proxy/internal/store"
)

// syncState records the last directory sync for the admin UI.
type syncState struct {
	mu       sync.Mutex
	last     time.Time
	added    int
	disabled int
	total    int
	err      string
}

func (s *syncState) snapshot() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return map[string]any{
		"lastSyncAt": s.last,
		"added":      s.added,
		"disabled":   s.disabled,
		"total":      s.total,
		"error":      s.err,
	}
}

// startSyncLoop keeps the account pool in step with the Identity Center group:
// every member of the subscription group becomes a pooled account, and a former
// member that this proxy had synced is disabled. Accounts added by hand or from
// the config file (source != "idc-sync") are never touched.
func (s *Server) startSyncLoop(ctx context.Context) {
	if s.idc == nil || !s.cfg.IdentityCenter.AutoSync {
		return
	}
	go func() {
		// Initial sync shortly after boot, then on the configured interval.
		s.syncNow(ctx)
		t := time.NewTicker(s.cfg.IdentityCenter.SyncInterval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.syncNow(ctx)
			}
		}
	}()
}

// syncNow performs one directory sync. Safe to call from an admin request.
func (s *Server) syncNow(parent context.Context) {
	if s.idc == nil {
		return
	}
	ctx, cancel := context.WithTimeout(parent, 2*time.Minute)
	defer cancel()

	members, err := s.idc.GroupMembers(ctx)
	if err != nil {
		s.sync.mu.Lock()
		s.sync.err = err.Error()
		s.sync.last = time.Now().UTC()
		s.sync.mu.Unlock()
		s.log.Warn("idc sync failed", "err", err)
		return
	}

	want := make(map[string]bool, len(members))
	added := 0
	for _, m := range members {
		id := store.IDFor(m.Username)
		want[id] = true
		if _, err := s.store.Get(id); err != nil {
			// New member → add to the pool. No password yet: the first login
			// resets it to a one-time password (Resetter), handled by the pool.
			_ = s.store.Upsert(store.Account{
				ID: id, Username: m.Username, IdcUserID: m.UserID,
				AutoLogin: true, Source: "idc-sync",
			})
			added++
		}
	}

	// Disable accounts we had synced that are no longer in the group.
	disabled := 0
	for _, a := range s.store.List() {
		if a.Source == "idc-sync" && !a.Disabled && !want[a.ID] {
			s.store.Disable(a.ID)
			s.pool.Forget(a.ID)
			disabled++
		}
	}

	s.sync.mu.Lock()
	s.sync.last = time.Now().UTC()
	s.sync.added, s.sync.disabled, s.sync.total, s.sync.err = added, disabled, len(members), ""
	s.sync.mu.Unlock()
	if added > 0 || disabled > 0 {
		s.log.Info("idc sync", "members", len(members), "added", added, "disabled", disabled)
	}
	// Pre-warm logins so the first request does not pay a cold device-flow login.
	// Use the long-lived parent context, not the 2-minute sync ctx above (which
	// is cancelled as soon as this function returns): warm-up runs in the
	// background and must outlive the sync call.
	s.pool.Warm(parent)
}
