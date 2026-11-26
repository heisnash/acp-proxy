package auth

import (
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestReturnPath(t *testing.T) {
	for _, tc := range []struct{ root, ret, want string }{
		{"", "", "/"},
		{"", "/logs?x=1", "/logs?x=1"},
		{"", "//evil.example", "/"},
		{"", "https://evil.example/", "/"},
		{"/acp-proxy", "", "/acp-proxy/"},
		{"/acp-proxy", "/acp-proxy/logs", "/acp-proxy/logs"},
		{"/acp-proxy", "/acp-proxy", "/acp-proxy"},
		{"/acp-proxy", "/logs", "/acp-proxy/logs"},
		{"/acp-proxy", `/\evil.example`, "/acp-proxy/"},
	} {
		a := &Authenticator{rootPath: tc.root}
		r := httptest.NewRequest("GET", "/auth/login?return="+url.QueryEscape(tc.ret), nil)
		if got := a.returnPath(r); got != tc.want {
			t.Errorf("root %q return %q -> %q, want %q", tc.root, tc.ret, got, tc.want)
		}
	}
}
