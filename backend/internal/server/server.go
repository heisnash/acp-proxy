// Package server implements the Anthropic-compatible HTTP API and the admin
// console in front of the kiro account pool.
package server

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/heisnash/acp-proxy/internal/acctdb"
	"github.com/heisnash/acp-proxy/internal/anthropic"
	"github.com/heisnash/acp-proxy/internal/auth"
	"github.com/heisnash/acp-proxy/internal/cluster"
	"github.com/heisnash/acp-proxy/internal/config"
	"github.com/heisnash/acp-proxy/internal/idc"
	"github.com/heisnash/acp-proxy/internal/kiro"
	"github.com/heisnash/acp-proxy/internal/reqlog"
	"github.com/heisnash/acp-proxy/internal/store"
	"github.com/heisnash/acp-proxy/internal/web"
)

// Server wires the pool, store and HTTP routes.
type Server struct {
	cfg   *config.Config
	pool  *kiro.Pool
	store *store.Store
	idc   *idc.Client         // may be nil
	auth  *auth.Authenticator // may be nil (OIDC disabled)
	log   *slog.Logger
	mux   *http.ServeMux
	sync  *syncState
	rlog  *reqlog.Logger // request log + affinity persistence (never nil after New)

	clus          *cluster.Cluster // nil => single-node (no cross-pod routing)
	stickyHeaders []string         // headers the gateway consistent-hashes on (layer 1)

	acctdb *acctdb.Store // shared persistence for UI/custom accounts (nil => none)
}

// SetManagedStore installs the shared Postgres store for UI/custom accounts and
// starts the background reload loop so every replica converges on the same set
// (survives restarts; IdC-synced/config accounts are unaffected).
func (s *Server) SetManagedStore(ctx context.Context, a *acctdb.Store) {
	s.acctdb = a
	a.Start(ctx, s.loadManagedAccounts)
	go func() {
		t := time.NewTicker(30 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				s.loadManagedAccounts(ctx)
			}
		}
	}()
}

// SetCluster enables multi-replica (layer-2) request routing. stickyHeaders are
// the request headers the gateway already consistent-hashes on (layer 1): a
// request carrying one of them has been routed to a stable replica by the
// gateway, so it is served locally; only requests without any sticky header are
// routed/forwarded by session key here.
func (s *Server) SetCluster(c *cluster.Cluster, stickyHeaders []string) {
	s.clus = c
	s.stickyHeaders = stickyHeaders
}

// New builds the server and its routes.
// rlog may be nil, in which case an in-memory request log is used.
func New(cfg *config.Config, pool *kiro.Pool, st *store.Store, idcClient *idc.Client, authn *auth.Authenticator, rlog *reqlog.Logger, log *slog.Logger) *Server {
	if rlog == nil {
		rlog = reqlog.New(reqlog.Options{Logger: log})
	}
	s := &Server{cfg: cfg, pool: pool, store: st, idc: idcClient, auth: authn, log: log, mux: http.NewServeMux(), sync: &syncState{}, rlog: rlog}
	s.routes()
	return s
}

// Handler returns the root HTTP handler. With server.rootPath set, a request
// whose path carries the prefix has it stripped before routing, so the app works
// both behind a gateway that strips it (URLRewrite) and when reached directly;
// unprefixed paths (/healthz probes, peer forwards) are routed as they are.
func (s *Server) Handler() http.Handler { return StripRoot(s.cfg.Server.RootPath, s.mux) }

// StripRoot removes the root path prefix ("" = none) from matching requests.
func StripRoot(root string, next http.Handler) http.Handler {
	if root == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p != root && !strings.HasPrefix(p, root+"/") {
			next.ServeHTTP(w, r)
			return
		}
		r2 := new(http.Request)
		*r2 = *r
		u := *r.URL
		u.Path = strings.TrimPrefix(p, root)
		if u.Path == "" {
			u.Path = "/"
		}
		if u.RawPath != "" {
			u.RawPath = strings.TrimPrefix(u.RawPath, root)
			if u.RawPath == "" {
				u.RawPath = "/"
			}
		}
		r2.URL = &u
		next.ServeHTTP(w, r2)
	})
}

// Start launches the background directory-sync loop. Call once after New.
func (s *Server) Start(ctx context.Context) { s.startSyncLoop(ctx) }

func (s *Server) routes() {
	s.mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) })
	s.mux.HandleFunc("POST /v1/messages", s.handleMessages)
	s.mux.HandleFunc("GET /v1/models", s.handleModels)

	// OAuth (OIDC) login endpoints.
	if s.auth != nil {
		s.auth.Routes(s.mux)
	}

	// Admin API (bearer-token protected).
	s.mux.HandleFunc("GET /admin/api/accounts", s.adminAuth(s.handleListAccounts))
	s.mux.HandleFunc("GET /admin/api/accounts-health", s.adminAuth(s.handleAccountsHealth))
	s.mux.HandleFunc("POST /admin/api/accounts", s.adminAuth(s.handleCreateAccount))
	// Account-scoped actions run on the account's owning replica (ownerForward).
	s.mux.HandleFunc("DELETE /admin/api/accounts/{id}", s.adminAuth(s.ownerForward(s.handleDeleteAccount)))
	s.mux.HandleFunc("POST /admin/api/accounts/{id}/login", s.adminAuth(s.ownerForward(s.handleLoginAccount)))
	s.mux.HandleFunc("POST /admin/api/accounts/{id}/manual-login", s.adminAuth(s.ownerForward(s.handleManualLogin)))
	s.mux.HandleFunc("GET /admin/api/accounts/{id}/login-status", s.adminAuth(s.ownerForward(s.handleLoginStatus)))
	s.mux.HandleFunc("POST /admin/api/accounts/{id}/check", s.adminAuth(s.ownerForward(s.handleCheckAccount)))
	s.mux.HandleFunc("POST /admin/api/accounts/{id}/reset-password", s.adminAuth(s.ownerForward(s.handleResetPassword)))
	s.mux.HandleFunc("POST /admin/api/sync", s.adminAuth(s.handleSync))
	s.mux.HandleFunc("GET /admin/api/mfa", s.adminAuth(s.handleGetMFA))
	s.mux.HandleFunc("POST /admin/api/mfa", s.adminAuth(s.handleSetMFA))
	s.mux.HandleFunc("GET /admin/api/config", s.adminAuth(s.handleGetConfig))
	s.mux.HandleFunc("GET /admin/api/logs", s.adminAuth(s.handleListLogs))
	s.mux.HandleFunc("GET /admin/api/sessions", s.adminAuth(s.handleListSessions))
	s.mux.HandleFunc("GET /admin/api/routing", s.adminAuth(s.handleRouting))
	s.mux.HandleFunc("GET /admin/api/accounts/{id}/credits", s.adminAuth(s.handleAccountCredits))

	// Admin SPA (embedded) + SPA fallback for client routes. Registered last and
	// on "/" so the API routes above win; web.Handler() serves index.html for
	// any unknown path. In basic-auth mode the root is guarded so the browser
	// prompts for credentials on first load (a no-op in OIDC mode).
	var spa http.Handler = web.Handler(s.cfg.Server.RootPath)
	if s.auth != nil {
		spa = s.auth.Guard(spa)
	}
	s.mux.Handle("/", spa)
}

// --- API key auth (Anthropic style: x-api-key or Authorization: Bearer) ---

func (s *Server) authAPIKey(r *http.Request) (string, bool) {
	key := r.Header.Get("x-api-key")
	if key == "" {
		if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
			key = strings.TrimPrefix(h, "Bearer ")
		}
	}
	if key == "" {
		return "", false
	}
	for _, k := range s.cfg.APIKeys {
		if subtle.ConstantTimeCompare([]byte(k.Key), []byte(key)) == 1 {
			return k.Name, true
		}
	}
	return "", false
}

// adminAuth accepts either a valid OIDC session cookie (the console) or the
// static admin bearer token (scripts/CI). Either is sufficient.
func (s *Server) adminAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.auth != nil {
			if _, ok := s.auth.User(r); ok {
				next(w, r)
				return
			}
		}
		token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if s.cfg.Admin.Token != "" && subtle.ConstantTimeCompare([]byte(s.cfg.Admin.Token), []byte(token)) == 1 {
			next(w, r)
			return
		}
		if s.auth != nil && s.auth.Mode() == auth.ModeBasic {
			s.auth.Challenge(w) // prompt for Basic credentials
			return
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
	}
}

// resolveModel maps an Anthropic model id to a kiro runtime model id.
func (s *Server) resolveModel(requested string) string {
	k := s.cfg.Kiro
	if requested == "" {
		return k.DefaultModel
	}
	if alias, ok := k.ModelAliases[requested]; ok {
		return alias
	}
	// Exact match against configured kiro models.
	for _, m := range k.Models {
		if m == requested {
			return m
		}
	}
	// Heuristic by family.
	low := strings.ToLower(requested)
	switch {
	case strings.Contains(low, "opus"):
		return pick(k.Models, "opus", k.DefaultModel)
	case strings.Contains(low, "sonnet"):
		return pick(k.Models, "sonnet", k.DefaultModel)
	case strings.Contains(low, "haiku"):
		return pick(k.Models, "haiku", k.DefaultModel)
	}
	return k.DefaultModel
}

func pick(models []string, family, dflt string) string {
	for _, m := range models {
		if strings.Contains(strings.ToLower(m), family) {
			return m
		}
	}
	return dflt
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeAPIError(w http.ResponseWriter, code int, typ, msg string) {
	writeJSON(w, code, anthropic.NewError(typ, msg))
}
