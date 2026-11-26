package server

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestStripRoot(t *testing.T) {
	var got string
	h := StripRoot("/acp-proxy", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { got = r.URL.Path }))
	for in, want := range map[string]string{
		"/acp-proxy":                "/",
		"/acp-proxy/":               "/",
		"/acp-proxy/v1/messages":    "/v1/messages",
		"/acp-proxy/admin/api/logs": "/admin/api/logs",
		"/v1/messages":              "/v1/messages", // already stripped by the gateway
		"/healthz":                  "/healthz",
		"/acp-proxyx/v1":            "/acp-proxyx/v1", // not the prefix: a whole path element only
	} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, in, nil))
		if got != want {
			t.Errorf("%s -> %s, want %s", in, got, want)
		}
	}
	// No root: the handler is passed through unchanged.
	inner := http.NotFoundHandler()
	if StripRoot("", inner) == nil {
		t.Fatal("nil handler")
	}
}
