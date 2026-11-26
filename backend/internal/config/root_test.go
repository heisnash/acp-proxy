package config

import "testing"

func TestRootPath(t *testing.T) {
	for in, want := range map[string]string{"": "", "/": "", "acp-proxy": "/acp-proxy", "/acp-proxy/": "/acp-proxy", " /a/b/ ": "/a/b"} {
		if got := NormalizeRootPath(in); got != want {
			t.Errorf("NormalizeRootPath(%q) = %q, want %q", in, got, want)
		}
	}
	for _, tc := range []struct{ pub, root, want string }{
		{"https://h", "", "https://h"},
		{"https://h/", "/acp-proxy", "https://h/acp-proxy"},
		{"https://h/acp-proxy", "/acp-proxy", "https://h/acp-proxy"},
	} {
		if got := (Server{PublicURL: tc.pub, RootPath: tc.root}).PublicBase(); got != tc.want {
			t.Errorf("PublicBase(%q,%q) = %q, want %q", tc.pub, tc.root, got, tc.want)
		}
	}
}
