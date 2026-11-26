// Package auth is the console's OAuth (OIDC) front door. It runs the
// authorization-code + PKCE flow against the configured OIDC provider
// server-side — the browser never holds a token or talks to the provider's
// token endpoint — and issues a signed, HttpOnly session cookie. The admin API
// then authenticates requests from that cookie.
//
// The OIDC provider itself (discovery, JWKS, the authorization URL, the
// code/token exchange, JWT validation and the claim-based access policy) is
// common-go's dependencies/oidc package, configured from the single
// dependencies.auth DSN:
//
//	oidc://<clientID>:<secret>@<issuer host>?scope=...&groups=labs%20admin
//
// This mirrors the scaffold reference backend, which wires the same
// oidc.Provider; the difference is only the transport: scaffold exposes
// Authorize/Token/Logout as ConnectRPC methods consumed by a browser-side PKCE
// flow, whereas acp-proxy keeps its server-side BFF over net/http and a signed
// claims cookie.
package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/ti/common-go/dependencies/oidc"
)

const (
	sessionCookie = "acp_session"
	flowCookie    = "acp_oauth"
	sessionTTL    = 12 * time.Hour
	flowTTL       = 10 * time.Minute

	// basicRealm is shown in the browser's native Basic Auth prompt.
	basicRealm = "acp-proxy"
)

// Mode is how the console authenticates.
const (
	ModeOIDC  = "oidc"  // OAuth (OIDC) authorization-code + PKCE
	ModeBasic = "basic" // HTTP Basic Auth (a single user:pass)
)

// User is the authenticated identity carried in the session.
type User struct {
	Sub     string `json:"sub"`
	Email   string `json:"email,omitempty"`
	Name    string `json:"name,omitempty"`
	Picture string `json:"picture,omitempty"`
	Exp     int64  `json:"exp"`
}

// Authenticator wires the console's front door. In OIDC mode it runs the
// common-go OIDC provider behind the BFF endpoints; in basic mode it checks a
// single user:pass with HTTP Basic Auth.
type Authenticator struct {
	mode string // ModeOIDC | ModeBasic

	// OIDC mode.
	provider     *oidc.Provider
	redirectURL  string
	rootPath     string // "" or "/prefix": default post-login destination + cookie path
	key          []byte // HMAC key for cookies
	secureCookie bool

	// Basic mode.
	basicUser string
	basicPass string
}

// Config configures the Authenticator.
type Config struct {
	// DSN is the dependencies.auth value. Two forms are accepted:
	//   - an OIDC URI: oidc://clientID:secret@issuer?scope=...&groups=...
	//   - a basic-auth credential pair (no scheme): "user:pass"
	DSN string
	// RedirectURL is the absolute OIDC callback URL registered with the issuer.
	RedirectURL string
	// RootPath is the path prefix the app is mounted under ("" = the root). It is
	// the default post-login destination and scopes the session cookies.
	RootPath string
	// CookieKey is any secret; it is hashed to the HMAC key for signed cookies.
	CookieKey string
	// Secure marks cookies Secure (set when the public URL is https).
	Secure bool
}

// IsBasicDSN reports whether a dependencies.auth value selects HTTP Basic Auth
// (a schemeless "user:pass") rather than an OIDC URI.
func IsBasicDSN(dsn string) bool {
	return dsn != "" && !strings.Contains(dsn, "://") && strings.Contains(dsn, ":")
}

// New builds an Authenticator from the DSN. A schemeless "user:pass" DSN selects
// HTTP Basic Auth; otherwise the DSN is an OIDC URI and the common-go OIDC
// provider is opened (discovery + JWKS), matching the scaffold backend.
func New(ctx context.Context, c Config) (*Authenticator, error) {
	if IsBasicDSN(c.DSN) {
		user, pass, _ := strings.Cut(c.DSN, ":")
		if user == "" || pass == "" {
			return nil, fmt.Errorf("basic auth DSN must be \"user:pass\"")
		}
		return &Authenticator{mode: ModeBasic, rootPath: c.RootPath, basicUser: user, basicPass: pass}, nil
	}
	provider, err := oidc.Open(ctx, c.DSN)
	if err != nil {
		return nil, fmt.Errorf("oidc open: %w", err)
	}
	key := sha256.Sum256([]byte(c.CookieKey))
	return &Authenticator{
		mode:         ModeOIDC,
		provider:     provider,
		redirectURL:  c.RedirectURL,
		rootPath:     c.RootPath,
		key:          key[:],
		secureCookie: c.Secure,
	}, nil
}

// Mode reports the console auth mode (ModeOIDC or ModeBasic).
func (a *Authenticator) Mode() string { return a.mode }

// Config returns the resolved OIDC configuration (OIDC mode only).
func (a *Authenticator) Config() oidc.Config { return a.provider.Config() }

// Challenge writes a 401 that makes the browser show its native Basic Auth
// prompt (basic mode only).
func (a *Authenticator) Challenge(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", `Basic realm="`+basicRealm+`", charset="UTF-8"`)
	writeJSON(w, http.StatusUnauthorized, map[string]any{"authenticated": false})
}

// Guard wraps a handler so that, in basic mode, an unauthenticated request gets
// a Basic Auth challenge before reaching it. Used on the SPA root so the browser
// prompts on first load and then sends credentials with every request. In OIDC
// mode it is a pass-through (the SPA handles sign-in via /auth/login).
func (a *Authenticator) Guard(next http.Handler) http.Handler {
	if a == nil || a.mode != ModeBasic {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := a.User(r); !ok {
			a.Challenge(w)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// returnPath is the post-login destination: the "return" query parameter when it
// is a same-origin path, else the app's root. A path without the root prefix
// (e.g. from a client unaware of it) is prefixed, so the browser stays in the app.
func (a *Authenticator) returnPath(r *http.Request) string {
	ret := r.URL.Query().Get("return")
	// "//host" and "/\\host" are protocol-relative: an open redirect, not a path.
	if ret == "" || !strings.HasPrefix(ret, "/") || strings.HasPrefix(ret, "//") || strings.HasPrefix(ret, "/\\") {
		return a.rootPath + "/"
	}
	if a.rootPath != "" && ret != a.rootPath && !strings.HasPrefix(ret, a.rootPath+"/") {
		return a.rootPath + ret
	}
	return ret
}

// cookiePath scopes the console cookies to the app's mount point.
func (a *Authenticator) cookiePath() string {
	if a.rootPath == "" {
		return "/"
	}
	return a.rootPath
}

// Routes registers the auth endpoints on a mux.
func (a *Authenticator) Routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /auth/login", a.handleLogin)
	mux.HandleFunc("GET /auth/oidc/callback", a.handleCallback)
	mux.HandleFunc("GET /auth/me", a.handleMe)
	mux.HandleFunc("POST /auth/logout", a.handleLogout)
}

func (a *Authenticator) handleLogin(w http.ResponseWriter, r *http.Request) {
	if a.mode == ModeBasic {
		// No redirect flow: trigger (or confirm) the browser's Basic prompt, then
		// bounce to the post-login destination.
		if _, ok := a.User(r); !ok {
			a.Challenge(w)
			return
		}
		ret := a.returnPath(r)
		http.Redirect(w, r, ret, http.StatusFound)
		return
	}
	verifier := randToken()
	state := randToken()
	nonce := randToken()
	// Stash the PKCE verifier, state and the post-login destination in a signed
	// HttpOnly cookie — the browser cannot read or forge it.
	ret := a.returnPath(r)
	a.setSigned(w, flowCookie, flowState{Verifier: verifier, State: state, Nonce: nonce, Return: ret}, flowTTL)
	authURL := a.provider.AuthorizationURL(oidc.AuthRequest{
		RedirectURI:   a.redirectURL,
		State:         state,
		CodeChallenge: pkceChallenge(verifier),
		Extra:         url.Values{"nonce": {nonce}},
	})
	http.Redirect(w, r, authURL, http.StatusFound)
}

func (a *Authenticator) handleCallback(w http.ResponseWriter, r *http.Request) {
	var fs flowState
	if !a.getSigned(r, flowCookie, &fs) {
		http.Error(w, "login session expired; try again", http.StatusBadRequest)
		return
	}
	a.clearCookie(w, flowCookie)
	if q := r.URL.Query(); q.Get("error") != "" {
		http.Error(w, "sign-in failed: "+q.Get("error"), http.StatusBadRequest)
		return
	}
	if r.URL.Query().Get("state") != fs.State {
		http.Error(w, "state mismatch", http.StatusBadRequest)
		return
	}
	code := r.URL.Query().Get("code")
	if code == "" {
		http.Error(w, "missing code", http.StatusBadRequest)
		return
	}
	tok, err := a.provider.Exchange(r.Context(), oidc.AuthorizationCode{
		Code:         code,
		RedirectURI:  a.redirectURL,
		CodeVerifier: fs.Verifier,
	})
	if err != nil {
		http.Error(w, "token exchange failed: "+err.Error(), http.StatusBadGateway)
		return
	}
	if tok.IDToken == "" {
		http.Error(w, "no id_token in response", http.StatusBadGateway)
		return
	}
	// Identity comes from the ID token.
	idClaims, err := a.provider.ValidateToken(r.Context(), tok.IDToken)
	if err != nil {
		http.Error(w, "id_token invalid: "+err.Error(), http.StatusBadGateway)
		return
	}
	if ns, _ := idClaims.Raw["nonce"].(string); ns != fs.Nonce {
		http.Error(w, "nonce mismatch", http.StatusBadRequest)
		return
	}
	// Access policy (e.g. groups=labs admin) is enforced against the access
	// token when present — that is where the issuer carries group membership,
	// matching the scaffold backend's bearer-token gating — falling back to the
	// ID token's claims otherwise.
	policyClaims := idClaims
	if tok.AccessToken != "" {
		if ac, verr := a.provider.ValidateToken(r.Context(), tok.AccessToken); verr == nil {
			policyClaims = ac
		}
	}
	if err := a.provider.Authorize(policyClaims); err != nil {
		http.Error(w, "access denied: "+err.Error(), http.StatusForbidden)
		return
	}
	u := User{Sub: idClaims.Sub, Email: idClaims.Email, Name: idClaims.Name, Picture: idClaims.Picture,
		Exp: time.Now().Add(sessionTTL).Unix()}
	a.setSigned(w, sessionCookie, u, sessionTTL)
	http.Redirect(w, r, fs.Return, http.StatusFound)
}

func (a *Authenticator) handleMe(w http.ResponseWriter, r *http.Request) {
	u, ok := a.User(r)
	if !ok {
		if a.mode == ModeBasic {
			a.Challenge(w) // prompt (or re-prompt) for Basic credentials
			return
		}
		writeJSON(w, http.StatusUnauthorized, map[string]any{"authenticated": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"authenticated": true, "user": u})
}

func (a *Authenticator) handleLogout(w http.ResponseWriter, r *http.Request) {
	if a.mode == ModeBasic {
		// Basic Auth has no server-side session to clear; answer 401 so the
		// browser drops the cached credentials and re-prompts.
		a.Challenge(w)
		return
	}
	a.clearCookie(w, sessionCookie)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// User returns the authenticated user: from the signed session cookie in OIDC
// mode, or from the HTTP Basic Auth header in basic mode.
func (a *Authenticator) User(r *http.Request) (User, bool) {
	if a.mode == ModeBasic {
		user, pass, ok := r.BasicAuth()
		if !ok {
			return User{}, false
		}
		userOK := subtle.ConstantTimeCompare([]byte(user), []byte(a.basicUser)) == 1
		passOK := subtle.ConstantTimeCompare([]byte(pass), []byte(a.basicPass)) == 1
		if !userOK || !passOK {
			return User{}, false
		}
		return User{Sub: user, Name: user}, true
	}
	var u User
	if !a.getSigned(r, sessionCookie, &u) {
		return User{}, false
	}
	if u.Exp < time.Now().Unix() {
		return User{}, false
	}
	return u, true
}

// flowState is the per-login secret held in the flow cookie.
type flowState struct {
	Verifier string `json:"v"`
	State    string `json:"s"`
	Nonce    string `json:"n"`
	Return   string `json:"r"`
}

// --- signed cookies (base64url(json).hmac) ---

func (a *Authenticator) setSigned(w http.ResponseWriter, name string, v any, ttl time.Duration) {
	b, _ := json.Marshal(v)
	payload := base64.RawURLEncoding.EncodeToString(b)
	sig := a.sign(payload)
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: payload + "." + sig, Path: a.cookiePath(),
		HttpOnly: true, Secure: a.secureCookie, SameSite: http.SameSiteLaxMode,
		MaxAge: int(ttl.Seconds()),
	})
}

func (a *Authenticator) getSigned(r *http.Request, name string, v any) bool {
	c, err := r.Cookie(name)
	if err != nil {
		return false
	}
	payload, sig, ok := strings.Cut(c.Value, ".")
	if !ok || !hmac.Equal([]byte(sig), []byte(a.sign(payload))) {
		return false
	}
	b, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return false
	}
	return json.Unmarshal(b, v) == nil
}

func (a *Authenticator) sign(payload string) string {
	m := hmac.New(sha256.New, a.key)
	m.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (a *Authenticator) clearCookie(w http.ResponseWriter, name string) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: "", Path: a.cookiePath(), MaxAge: -1,
		HttpOnly: true, Secure: a.secureCookie, SameSite: http.SameSiteLaxMode})
}

// randToken returns a 32-byte URL-safe random string, used for the PKCE
// verifier, the state and the nonce.
func randToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// pkceChallenge is the S256 code challenge for a verifier.
func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
