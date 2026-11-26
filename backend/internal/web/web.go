// Package web embeds the built admin SPA (frontend/dist/client, copied here by
// scripts/build-frontend.sh) and serves it with SPA fallback.
//
// The SPA is built with a placeholder base (VITE_BASE=/__acp_base__/). Every URL
// the build emits — the shell's <link>/<script> tags, Vite's chunk preloader, CSS
// url()s, the router base, the API client's BASE — starts with it, so serving the
// console under a sub-path is a byte substitution done once at startup: the
// placeholder becomes the configured root path ("/" or e.g. "/acp-proxy/"). One
// binary therefore serves the console at the domain root or under any prefix.
package web

import (
	"bytes"
	"embed"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
	"time"
)

//go:embed all:dist
var embedded embed.FS

// BasePlaceholder is the VITE_BASE the SPA is built with (scripts/build-frontend.sh).
const BasePlaceholder = "/__acp_base__/"

func init() {
	// Not in Go's built-in table; browsers want the manifest MIME type.
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
}

// rewritable lists the extensions of files that may reference the base path.
var rewritable = map[string]bool{
	".html": true, ".js": true, ".mjs": true, ".css": true, ".json": true,
	".webmanifest": true, ".svg": true, ".txt": true,
}

// Handler returns an http.Handler that serves the embedded SPA mounted at
// rootPath ("" = the domain root, else "/prefix" without a trailing slash).
// Requests arrive with the prefix already stripped (server.Handler / the
// gateway's URLRewrite). Real assets are served directly; anything else falls
// back to index.html so the client router can resolve it. API paths must be
// routed BEFORE this handler.
func Handler(rootPath string) http.Handler {
	sub, err := fs.Sub(embedded, "dist")
	if err != nil {
		panic(err)
	}
	return newHandler(sub, rootPath)
}

func newHandler(sub fs.FS, rootPath string) http.Handler {
	base := []byte(strings.TrimRight(rootPath, "/") + "/")
	// Text files are rewritten once, up front; binaries (fonts, images) are
	// served straight from the embed FS.
	texts := map[string][]byte{}
	_ = fs.WalkDir(sub, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !rewritable[path.Ext(p)] {
			return nil
		}
		b, rerr := fs.ReadFile(sub, p)
		if rerr == nil {
			texts[p] = bytes.ReplaceAll(b, []byte(BasePlaceholder), base)
		}
		return nil
	})
	fileServer := http.FileServer(http.FS(sub))
	index := texts["index.html"]
	// A fixed modtime lets http.ServeContent answer conditional requests.
	started := time.Now()

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if p == "" || p == "index.html" {
			serveIndex(w, index)
			return
		}
		if b, ok := texts[p]; ok {
			if ct := mime.TypeByExtension(path.Ext(p)); ct != "" {
				w.Header().Set("Content-Type", ct)
			}
			http.ServeContent(w, r, p, started, bytes.NewReader(b))
			return
		}
		if f, err := sub.Open(p); err == nil {
			st, serr := f.Stat()
			_ = f.Close()
			if serr == nil && !st.IsDir() {
				fileServer.ServeHTTP(w, r)
				return
			}
		}
		// Unknown path: a client route. Serve the shell.
		serveIndex(w, index)
	})
}

func serveIndex(w http.ResponseWriter, index []byte) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write(index)
}
