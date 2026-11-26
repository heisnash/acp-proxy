package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/heisnash/acp-proxy/internal/kiro"
)

// ownerForward wraps an account-scoped admin action so it runs on the replica
// that owns the account (that is where the account's kiro-cli process and login
// live). In single-node mode, or for an already-forwarded request, it runs
// locally. Account state (the store) is shared, but logging an account in must
// happen on its owner to avoid two replicas driving one HOME.
func (s *Server) ownerForward(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.clus == nil || !s.clus.Multi() || isForwarded(r) {
			next(w, r)
			return
		}
		id := r.PathValue("id")
		owner := s.clus.OwnerOfAccount(id)
		if id == "" || owner == s.clus.Self() {
			next(w, r)
			return
		}
		body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		s.forward(w, r, owner, body)
	}
}

// handleAccountsHealth returns this replica's live health for the accounts it
// owns. The accounts list aggregates this across replicas so the console shows
// fleet-wide health even though each account is served by exactly one replica.
func (s *Server) handleAccountsHealth(w http.ResponseWriter, r *http.Request) {
	out := map[string]kiro.Health{}
	for _, a := range s.store.List() {
		if s.clus == nil || s.clus.OwnsAccount(a.ID) {
			out[a.ID] = s.pool.Health(a.ID)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// fleetHealth returns health per account id, gathered from every replica (local
// for owned accounts, peers for the rest). Falls back to local-only health when
// single-node or when peer calls cannot authenticate.
func (s *Server) fleetHealth(ctx context.Context) map[string]kiro.Health {
	health := map[string]kiro.Health{}
	for _, a := range s.store.List() {
		if s.clus == nil || s.clus.OwnsAccount(a.ID) {
			health[a.ID] = s.pool.Health(a.ID)
		}
	}
	if s.clus == nil || !s.clus.Multi() || s.cfg.Admin.Token == "" {
		return health // single-node, or no shared secret to authenticate peers
	}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, peer := range s.clus.Members() {
		if peer == s.clus.Self() {
			continue
		}
		wg.Add(1)
		go func(peer string) {
			defer wg.Done()
			m := s.peerHealth(ctx, peer)
			mu.Lock()
			for id, h := range m {
				health[id] = h
			}
			mu.Unlock()
		}(peer)
	}
	wg.Wait()
	return health
}

var peerClient = &http.Client{Timeout: 4 * time.Second}

// peerHealth fetches owned-account health from one peer replica.
func (s *Server) peerHealth(ctx context.Context, peer string) map[string]kiro.Health {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+peer+"/admin/api/accounts-health", nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+s.cfg.Admin.Token)
	req.Header.Set(forwardedHeader, "1")
	resp, err := peerClient.Do(req)
	if err != nil {
		s.log.Warn("peer health fetch failed", "peer", peer, "err", err)
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	var m map[string]kiro.Health
	if err := json.NewDecoder(resp.Body).Decode(&m); err != nil {
		return nil
	}
	return m
}
