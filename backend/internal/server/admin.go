package server

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/heisnash/acp-proxy/internal/cluster"
	"github.com/heisnash/acp-proxy/internal/kiro"
	"github.com/heisnash/acp-proxy/internal/reqlog"
	"github.com/heisnash/acp-proxy/internal/store"
)

type accountView struct {
	ID          string    `json:"id"`
	Username    string    `json:"username"`
	Disabled    bool      `json:"disabled"`
	AutoLogin   bool      `json:"autoLogin"`
	HasPassword bool      `json:"hasPassword"`
	Source      string    `json:"source"`
	Models      []string  `json:"models,omitempty"`
	LastLoginAt time.Time `json:"lastLoginAt,omitzero"`
	LoggedIn    bool      `json:"loggedIn"`
	// Runtime health (from the pool).
	Active      bool      `json:"active"`
	Email       string    `json:"email,omitempty"`
	LastCheckAt time.Time `json:"lastCheckAt,omitzero"`
	LastError   string    `json:"lastError,omitempty"`
	Fails       int       `json:"fails"`
	CreditsUsed float64   `json:"creditsUsed"`
	TurnCount   int       `json:"turnCount"`
	CoolingDown bool      `json:"coolingDown"`
	NeedsSeat   bool      `json:"needsSeat"`
	// Custom marks a self-managed account (user's own Identity Center, device-flow
	// login); StartURL/Region echo its endpoint. NeedsRelogin is set when such an
	// account's sign-in expired and the user must sign in again.
	Custom       bool   `json:"custom"`
	StartURL     string `json:"startUrl,omitempty"`
	Region       string `json:"region,omitempty"`
	NeedsRelogin bool   `json:"needsRelogin"`
	// Replica is the address of the pod that owns (serves) this account in a
	// multi-replica deployment ("" when single-node).
	Replica string `json:"replica,omitempty"`
	// Persistent usage over the last 30 days (Postgres when connected).
	Usage30d reqlog.Totals `json:"usage30d"`
}

func (s *Server) handleListAccounts(w http.ResponseWriter, r *http.Request) {
	out := []accountView{}
	totals, err := s.rlog.AccountTotals(r.Context(), time.Now().Add(-30*24*time.Hour))
	if err != nil {
		s.log.Warn("account totals", "err", err)
	}
	health := s.fleetHealth(r.Context())
	for _, a := range s.store.List() {
		h := health[a.ID]
		replica := ""
		if s.clus != nil && s.clus.Multi() {
			replica = cluster.PodID(s.clus.OwnerOfAccount(a.ID)) // short pod id, e.g. acp-proxy-0
		}
		out = append(out, accountView{
			ID: a.ID, Username: a.Username, Disabled: a.Disabled, AutoLogin: a.AutoLogin,
			HasPassword: a.Password != "", Source: a.Source, Models: a.Models, LastLoginAt: a.LastLoginAt,
			LoggedIn: h.LoggedIn, Active: h.Active, Email: h.Email, LastCheckAt: h.LastCheckAt,
			LastError: h.LastError, Fails: h.Fails, CreditsUsed: h.CreditsUsed, TurnCount: h.TurnCount,
			CoolingDown: h.CoolingDown, NeedsSeat: h.LastError == kiro.NoSeatMessage,
			Custom: a.IsCustom(), StartURL: a.StartURL, Region: a.Region, NeedsRelogin: h.NeedsRelogin,
			Replica:  replica,
			Usage30d: totals[a.ID],
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": out, "sync": s.sync.snapshot()})
}

func (s *Server) handleManualLogin(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.store.Get(id); err != nil {
		// A UI/custom account created on another replica may not have reconciled
		// into this (owner) pod's store yet; pull the shared store on demand before
		// giving up, so "add then Login" works without waiting for the 30s loop.
		s.loadManagedAccounts(r.Context())
		if _, err := s.store.Get(id); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	st, err := s.pool.StartManualLogin(ctx, id)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleLoginStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.pool.ManualLoginStatus(r.PathValue("id")))
}

func (s *Server) handleCheckAccount(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.store.Get(id); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), s.cfg.Login.Timeout+time.Minute)
	defer cancel()
	healthy := s.pool.CheckNow(ctx, id)
	h := s.pool.Health(id)
	writeJSON(w, http.StatusOK, map[string]any{"healthy": healthy, "loggedIn": h.LoggedIn, "error": h.LastError})
}

func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	if s.idc == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "identity center not configured"})
		return
	}
	s.syncNow(context.Background())
	writeJSON(w, http.StatusOK, s.sync.snapshot())
}

func (s *Server) handleCreateAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username  string   `json:"username"`
		AutoLogin bool     `json:"autoLogin"`
		Models    []string `json:"models"`
		Provision bool     `json:"provision"` // create IdC user + reset password now
		// Custom account: the operator's own Identity Center. A non-empty StartURL
		// makes this a custom account (device-flow login the user approves in their
		// own portal; no managed password, no provisioning).
		StartURL string `json:"startUrl"`
		Region   string `json:"region"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Username == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "username required"})
		return
	}
	custom := strings.TrimSpace(body.StartURL) != ""
	if custom && strings.TrimSpace(body.Region) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "region required for a custom account"})
		return
	}
	acct := store.Account{
		Username:  body.Username,
		Models:    body.Models,
		AutoLogin: body.AutoLogin,
		Source:    "ui",
	}
	if custom {
		// Device-flow is human-approved, so never auto-login; endpoint is the
		// user's own org.
		acct.Source = "custom"
		acct.AutoLogin = false
		acct.StartURL = strings.TrimSpace(body.StartURL)
		acct.Region = strings.TrimSpace(body.Region)
	}
	if err := s.store.Upsert(acct); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	id := store.IDFor(body.Username)
	if body.Provision && !custom {
		res := NewResetter(s.idc)
		if res == nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "identity center not configured"})
			return
		}
		otp, err := res.EnsureUser(r.Context(), body.Username)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		if err := s.store.SetPassword(id, otp); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
	}
	// Persist UI/custom accounts to the shared store so they survive restarts and
	// reach peer replicas (IdC-synced/config accounts rebuild from their source).
	s.persistManaged(r.Context(), id)
	a, _ := s.store.Get(id)
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "username": a.Username})
}

func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.store.Delete(id); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	s.pool.Forget(id)
	s.unpersistManaged(r.Context(), id)
	_ = os.RemoveAll(filepath.Join(s.cfg.DataDir, "accounts", id))
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s *Server) handleLoginAccount(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.store.Get(id); err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), s.cfg.Login.Timeout+time.Minute)
	defer cancel()
	if err := s.pool.Login(ctx, id); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "logged_in"})
}

func (s *Server) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a, err := s.store.Get(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
		return
	}
	if a.IsCustom() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "custom account is not managed by Identity Center; sign in with your own credentials"})
		return
	}
	res := NewResetter(s.idc)
	if res == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "identity center not configured"})
		return
	}
	otp, err := res.EnsureUser(r.Context(), a.Username)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if err := s.store.SetPassword(id, otp); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_reset"})
}

func (s *Server) handleGetMFA(w http.ResponseWriter, r *http.Request) {
	if s.idc == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "identity center not configured"})
		return
	}
	mode, err := s.idc.MFAMode(r.Context())
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"mfaMode": mode, "enabled": mode != "DISABLED"})
}

func (s *Server) handleSetMFA(w http.ResponseWriter, r *http.Request) {
	if s.idc == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "identity center not configured"})
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if err := s.idc.SetMFA(r.Context(), body.Enabled); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"enabled": body.Enabled})
}

func (s *Server) handleGetConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"models":       s.cfg.Kiro.Models,
		"defaultModel": s.cfg.Kiro.DefaultModel,
		"modelAliases": s.cfg.Kiro.ModelAliases,
		"identityCenter": map[string]any{
			"startUrl": s.cfg.IdentityCenter.StartURL,
			"region":   s.cfg.IdentityCenter.Region,
			"group":    s.cfg.IdentityCenter.Group,
			"autoSync": s.cfg.IdentityCenter.AutoSync,
		},
		"apiKeys":       len(s.cfg.APIKeys),
		"apiUrl":        s.cfg.Server.APIURL,
		"idcConfigured": s.idc != nil,
		"sync":          s.sync.snapshot(),
	})
}
