package server

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/heisnash/acp-proxy/internal/reqlog"
)

// RestoreAffinity reloads persisted session pins (used within the affinity TTL)
// into the router. Called when the request-log database becomes available.
func (s *Server) RestoreAffinity(ctx context.Context) {
	aff := s.pool.Affinity()
	if aff == nil {
		return
	}
	pins, err := s.rlog.LivePins(ctx, time.Now().Add(-aff.TTL()))
	if err != nil {
		s.log.Warn("restore session affinity failed", "err", err)
		return
	}
	for _, p := range pins {
		aff.Restore(p.SessionKey, p.AccountID, p.LastSeen)
	}
	s.log.Info("session affinity restored from postgres", "pins", len(pins))
}

func parseTime(v string) time.Time {
	if v == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t
	}
	if ms, err := strconv.ParseInt(v, 10, 64); err == nil {
		return time.UnixMilli(ms)
	}
	return time.Time{}
}

func atoi(v string) int {
	n, _ := strconv.Atoi(v)
	return n
}

// GET /admin/api/logs?session=&account=&status=ok|error&from=&to=&before=&limit=
func (s *Server) handleListLogs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	f := reqlog.Filter{
		SessionKey: strings.TrimSpace(q.Get("session")),
		AccountID:  strings.TrimSpace(q.Get("account")),
		Status:     q.Get("status"),
		From:       parseTime(q.Get("from")),
		To:         parseTime(q.Get("to")),
		Before:     before,
		Limit:      atoi(q.Get("limit")),
	}
	page, err := s.rlog.List(r.Context(), f)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"records":    page.Records,
		"nextBefore": page.NextBefore,
		"persistent": s.rlog.Persistent(),
	})
}

// GET /admin/api/sessions?account=&q=&limit=&offset=
func (s *Server) handleListSessions(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := reqlog.SessionFilter{
		AccountID: strings.TrimSpace(q.Get("account")),
		Query:     strings.TrimSpace(q.Get("q")),
		Limit:     atoi(q.Get("limit")),
		Offset:    atoi(q.Get("offset")),
	}
	rows, err := s.rlog.Sessions(r.Context(), f)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if aff := s.pool.Affinity(); aff != nil {
		live := map[string]string{}
		for _, p := range aff.Snapshot() {
			live[p.Key] = p.Account
		}
		for i := range rows {
			if acct, ok := live[rows[i].SessionKey]; ok {
				rows[i].Live = true
				if acct != rows[i].AccountID { // pin moved; the log write may lag
					rows[i].AccountID, rows[i].AccountUsername = acct, s.store.Username(acct)
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": rows, "persistent": s.rlog.Persistent()})
}

// GET /admin/api/routing — live router state per account.
func (s *Server) handleRouting(w http.ResponseWriter, r *http.Request) {
	type acct struct {
		ID          string `json:"id"`
		Username    string `json:"username"`
		InFlight    int    `json:"inFlight"`
		Capacity    int    `json:"capacity"`
		Pinned      int    `json:"pinned"`
		CoolingDown bool   `json:"coolingDown"`
	}
	out := []acct{}
	for _, a := range s.store.List() {
		if a.Disabled {
			continue
		}
		h := s.pool.Health(a.ID)
		out = append(out, acct{ID: a.ID, Username: a.Username, InFlight: h.InFlight,
			Capacity: s.cfg.Kiro.MaxWorkersPerAccount, Pinned: h.Pinned, CoolingDown: h.CoolingDown})
	}
	live, ttl := 0, time.Duration(0)
	if aff := s.pool.Affinity(); aff != nil {
		live, ttl = aff.Len(), aff.TTL()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"accounts":    out,
		"livePins":    live,
		"affinityTTL": ttl.String(),
		"persistent":  s.rlog.Persistent(),
	})
}

// GET /admin/api/accounts/{id}/credits?range=24h|7d|30d
func (s *Server) handleAccountCredits(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	d, err := s.rlog.Credits(r.Context(), id, r.URL.Query().Get("range"), time.Now())
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	h := s.pool.Health(id)
	username := s.store.Username(id)
	writeJSON(w, http.StatusOK, map[string]any{
		"detail":   d,
		"username": username,
		// Process-lifetime counters from the pool (reset on restart).
		"lifetime":   map[string]any{"creditsUsed": h.CreditsUsed, "turnCount": h.TurnCount},
		"inFlight":   h.InFlight,
		"pinned":     h.Pinned,
		"persistent": s.rlog.Persistent(),
	})
}
