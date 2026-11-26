package web

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func testFS() fstest.MapFS {
	return fstest.MapFS{
		"index.html":         {Data: []byte(`<link href="/__acp_base__/assets/app.css"><script src="/__acp_base__/assets/app.js"></script>`)},
		"assets/app.js":      {Data: []byte("const base=`/__acp_base__/`;")},
		"assets/app.css":     {Data: []byte("@font-face{src:url(/__acp_base__/assets/f.woff2)}")},
		"assets/f.woff2":     {Data: []byte("\x00/__acp_base__/")},
		"assets/icons/a.svg": {Data: []byte("<svg/>")},
	}
}

func get(t *testing.T, h http.Handler, path string) (int, string, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	b, _ := io.ReadAll(rec.Body)
	return rec.Code, rec.Header().Get("Content-Type"), string(b)
}

func TestRewritesPlaceholder(t *testing.T) {
	for _, tc := range []struct{ root, want string }{
		{"", "/"},
		{"/acp-proxy", "/acp-proxy/"},
	} {
		h := newHandler(testFS(), tc.root)
		_, ct, body := get(t, h, "/")
		if !strings.Contains(body, `href="`+tc.want+`assets/app.css"`) || strings.Contains(body, BasePlaceholder) {
			t.Fatalf("root %q: index not rewritten: %s", tc.root, body)
		}
		if !strings.HasPrefix(ct, "text/html") {
			t.Fatalf("index content-type %q", ct)
		}
		if _, ct, body := get(t, h, "/assets/app.js"); body != "const base=`"+tc.want+"`;" || !strings.Contains(ct, "javascript") {
			t.Fatalf("root %q: js = %q (%s)", tc.root, body, ct)
		}
		if _, _, body := get(t, h, "/assets/app.css"); !strings.Contains(body, "url("+tc.want+"assets/f.woff2)") {
			t.Fatalf("root %q: css = %q", tc.root, body)
		}
		// Binaries are served untouched.
		if _, _, body := get(t, h, "/assets/f.woff2"); body != "\x00/__acp_base__/" {
			t.Fatalf("root %q: binary rewritten: %q", tc.root, body)
		}
	}
}

func TestSPAFallbackAndDirs(t *testing.T) {
	h := newHandler(testFS(), "/acp-proxy")
	for _, p := range []string{"/accounts", "/logs/x", "/assets", "/assets/"} {
		code, ct, body := get(t, h, p)
		if code != 200 || !strings.HasPrefix(ct, "text/html") || !strings.Contains(body, "/acp-proxy/assets/app.js") {
			t.Fatalf("%s: want the shell, got %d %s %q", p, code, ct, body)
		}
	}
}
