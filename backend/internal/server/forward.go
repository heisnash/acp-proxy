package server

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httputil"
	"time"
)

// forwardedHeader marks a request already forwarded by a peer replica, so the
// receiving replica serves it locally and never forwards again (loop guard).
const forwardedHeader = "X-Acp-Forwarded"

// fwdTransport is shared by all forwards; long-lived streaming responses need no
// response-header timeout (a turn can take minutes).
var fwdTransport = &http.Transport{
	MaxIdleConns:          100,
	MaxIdleConnsPerHost:   16,
	IdleConnTimeout:       90 * time.Second,
	ExpectContinueTimeout: time.Second,
}

// isForwarded reports whether the request was forwarded here by a peer.
func isForwarded(r *http.Request) bool { return r.Header.Get(forwardedHeader) != "" }

// hasStickyHeader reports whether the request carries a header the gateway
// consistent-hashes on (layer 1), meaning it is already pinned to this replica.
func hasStickyHeader(r *http.Request, headers []string) bool {
	for _, h := range headers {
		if r.Header.Get(h) != "" {
			return true
		}
	}
	return false
}

// forward reverse-proxies the request (with its already-read body) to the owner
// replica at ownerAddr and streams the response back. SSE is flushed as it
// arrives (FlushInterval -1).
func (s *Server) forward(w http.ResponseWriter, r *http.Request, ownerAddr string, body []byte) {
	r.Body = io.NopCloser(bytes.NewReader(body))
	r.ContentLength = int64(len(body))
	proxy := &httputil.ReverseProxy{
		Transport:     fwdTransport,
		FlushInterval: -1,
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.Out.URL.Scheme = "http"
			pr.Out.URL.Host = ownerAddr
			pr.Out.Host = ownerAddr
			pr.Out.Header.Set(forwardedHeader, "1")
		},
		ErrorHandler: func(rw http.ResponseWriter, _ *http.Request, err error) {
			s.log.Warn("forward to owner replica failed", "owner", ownerAddr, "err", err)
			writeAPIError(rw, http.StatusBadGateway, "api_error", "forward to owner replica failed: "+err.Error())
		},
	}
	s.log.Info("forwarding request to owner replica", "owner", ownerAddr, "path", r.URL.Path)
	proxy.ServeHTTP(w, r)
}
