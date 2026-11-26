// Package kiro runs kiro-cli on behalf of pooled accounts.
//
// Token isolation: every account gets its own HOME under
// <dataDir>/accounts/<id>/home and every kiro-cli process for that account
// runs with HOME, XDG_* and TMPDIR pointing inside it and with a minimal
// environment (no AWS_* / KIRO_* leakage from the proxy process). kiro-cli
// therefore keeps a separate credential database
// (~/.local/share/kiro-cli/data.sqlite3), settings, logs and sessions per
// account, and it refreshes each account's access token itself.
package kiro

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Home describes the isolated filesystem of one account.
type Home struct {
	Bin string
	Dir string // the HOME directory
}

// NewHome prepares <dataDir>/accounts/<id>/home.
func NewHome(bin, dataDir, accountID string) (*Home, error) {
	dir := filepath.Join(dataDir, "accounts", accountID, "home")
	for _, d := range []string{dir, filepath.Join(dir, "tmp"), filepath.Join(dir, ".run"), filepath.Join(dir, "work")} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			return nil, err
		}
	}
	return &Home{Bin: bin, Dir: dir}, nil
}

// WorkDir is the cwd used for ACP sessions (an empty sandbox directory).
func (h *Home) WorkDir() string { return filepath.Join(h.Dir, "work") }

// Env returns the isolated environment for kiro-cli.
func (h *Home) Env() []string {
	// Privacy: kiro-cli (and the model behind it) must never learn anything about
	// the API CLIENT — not its IP, not its timezone, not its locale. The prompt is
	// built only from the request's message content (see internal/anthropic), and
	// the environment here is fixed, not derived from the request or even the host:
	// TZ and locale are pinned to UTC / C.UTF-8 so the host timezone/locale cannot
	// leak either. Only neutral infrastructure (PATH, TLS roots, egress proxy) is
	// forwarded; HTTP headers and request metadata are never passed through.
	env := []string{
		"HOME=" + h.Dir,
		"XDG_DATA_HOME=" + filepath.Join(h.Dir, ".local", "share"),
		"XDG_CONFIG_HOME=" + filepath.Join(h.Dir, ".config"),
		"XDG_CACHE_HOME=" + filepath.Join(h.Dir, ".cache"),
		"XDG_STATE_HOME=" + filepath.Join(h.Dir, ".local", "state"),
		"XDG_RUNTIME_DIR=" + filepath.Join(h.Dir, ".run"),
		"TMPDIR=" + filepath.Join(h.Dir, "tmp"),
		"TERM=dumb",
		"NO_COLOR=1",
		"TZ=UTC",
		"LANG=C.UTF-8",
		"LC_ALL=C.UTF-8",
	}
	// Neutral infrastructure only — nothing request- or timezone-derived.
	for _, k := range []string{"PATH", "SSL_CERT_FILE", "SSL_CERT_DIR", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"} {
		if v, ok := os.LookupEnv(k); ok {
			env = append(env, k+"="+v)
		}
	}
	return env
}

// Command builds an isolated kiro-cli command.
func (h *Home) Command(ctx context.Context, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, h.Bin, args...)
	cmd.Env = h.Env()
	cmd.Dir = h.WorkDir()
	cmd.WaitDelay = 5 * time.Second
	return cmd
}

// Identity is the parsed output of `kiro-cli whoami --format json`.
type Identity struct {
	LoggedIn    bool   `json:"loggedIn"`
	AccountType string `json:"accountType,omitempty"`
	Email       string `json:"email,omitempty"`
	StartURL    string `json:"startUrl,omitempty"`
	Region      string `json:"region,omitempty"`
	Raw         string `json:"-"`
}

// HasProfile reports whether kiro-cli resolved a Kiro (CodeWhisperer) profile
// for this login. whoami prints a "Profile: … arn:aws:codewhisperer:…" trailer
// only when the user has a Kiro seat; without one the account cannot serve.
func (id Identity) HasProfile() bool {
	return strings.Contains(id.Raw, "arn:aws:codewhisperer:")
}

// WhoAmI asks kiro-cli whether the account is logged in. kiro-cli refreshes
// an expired access token from its refresh token as part of this call, so a
// periodic WhoAmI doubles as proactive token rotation.
func (h *Home) WhoAmI(ctx context.Context) (Identity, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	var out bytes.Buffer
	cmd := h.Command(ctx, "whoami", "--format", "json")
	cmd.Stdout, cmd.Stderr = &out, &out
	runErr := cmd.Run()
	id := Identity{Raw: out.String()}
	obj := firstJSONObject(out.String())
	if obj != "" {
		var m map[string]any
		if json.Unmarshal([]byte(obj), &m) == nil {
			if t, _ := m["accountType"].(string); strings.TrimSpace(t) != "" {
				id.LoggedIn, id.AccountType = true, t
			}
			id.Email, _ = m["email"].(string)
			id.StartURL, _ = m["startUrl"].(string)
			id.Region, _ = m["region"].(string)
			return id, nil
		}
	}
	if ctx.Err() != nil {
		return id, ctx.Err()
	}
	if runErr != nil && obj == "" {
		return id, runErr
	}
	return id, nil
}

// Logout clears the account's kiro-cli credentials.
func (h *Home) Logout(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return h.Command(ctx, "logout").Run()
}

// firstJSONObject extracts the first balanced {...} object from text
// (whoami appends a non-JSON "Profile:" trailer).
func firstJSONObject(s string) string {
	start := strings.IndexByte(s, '{')
	if start < 0 {
		return ""
	}
	depth, inStr, esc := 0, false, false
	for i := start; i < len(s); i++ {
		c := s[i]
		if inStr {
			switch {
			case esc:
				esc = false
			case c == '\\':
				esc = true
			case c == '"':
				inStr = false
			}
			continue
		}
		switch c {
		case '"':
			inStr = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return s[start : i+1]
			}
		}
	}
	return ""
}
