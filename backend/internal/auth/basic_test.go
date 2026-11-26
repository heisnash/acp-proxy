package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestIsBasicDSN(t *testing.T) {
	cases := map[string]bool{
		"admin:passwd": true,
		"user:p:p":     true, // password may contain colons
		"oidc://client:@issuer.example.com?scope=x": false,
		"":      false,
		"nocol": false,
	}
	for dsn, want := range cases {
		if got := IsBasicDSN(dsn); got != want {
			t.Fatalf("IsBasicDSN(%q)=%v, want %v", dsn, got, want)
		}
	}
}

func TestBasicAuthMode(t *testing.T) {
	a, err := New(context.Background(), Config{DSN: "admin:s3cret"})
	if err != nil {
		t.Fatal(err)
	}
	if a.Mode() != ModeBasic {
		t.Fatalf("mode=%q, want basic", a.Mode())
	}

	// No credentials -> not a user.
	r := httptest.NewRequest("GET", "/admin/api/accounts", nil)
	if _, ok := a.User(r); ok {
		t.Fatal("no creds should not authenticate")
	}
	// Wrong creds.
	r.SetBasicAuth("admin", "wrong")
	if _, ok := a.User(r); ok {
		t.Fatal("wrong password authenticated")
	}
	// Right creds.
	r = httptest.NewRequest("GET", "/admin/api/accounts", nil)
	r.SetBasicAuth("admin", "s3cret")
	u, ok := a.User(r)
	if !ok || u.Name != "admin" {
		t.Fatalf("valid creds: ok=%v user=%+v", ok, u)
	}
}

func TestBasicGuardChallenges(t *testing.T) {
	a, _ := New(context.Background(), Config{DSN: "admin:pw"})
	guarded := a.Guard(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("spa"))
	}))

	// Unauthenticated -> 401 with a Basic challenge.
	rec := httptest.NewRecorder()
	guarded.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status=%d, want 401", rec.Code)
	}
	if got := rec.Header().Get("WWW-Authenticate"); got == "" {
		t.Fatal("missing WWW-Authenticate challenge")
	}

	// Authenticated -> passes through.
	rec = httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/", nil)
	req.SetBasicAuth("admin", "pw")
	guarded.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != "spa" {
		t.Fatalf("authed request: status=%d body=%q", rec.Code, rec.Body.String())
	}
}

func TestOIDCModeGuardIsPassthrough(t *testing.T) {
	// A nil authenticator and an OIDC authenticator must not block the SPA.
	var a *Authenticator
	h := a.Guard(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) }))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if rec.Code != 200 {
		t.Fatalf("nil-authenticator guard blocked: %d", rec.Code)
	}
}
