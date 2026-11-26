package server

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/heisnash/acp-proxy/internal/anthropic"
)

func req(t *testing.T, body string) *anthropic.Request {
	t.Helper()
	var r anthropic.Request
	if err := json.Unmarshal([]byte(body), &r); err != nil {
		t.Fatal(err)
	}
	return &r
}

func TestDeriveSessionKeyOrder(t *testing.T) {
	jsonUID := `{"model":"m","metadata":{"user_id":"{\"device_id\":\"d1\",\"account_uuid\":\"a1\",\"session_id\":\"sess-json\"}"},"messages":[{"role":"user","content":"hi"}]}`
	legacyUID := `{"model":"m","metadata":{"user_id":"user_abc123_account_acc-1_session_sess-legacy"},"messages":[{"role":"user","content":"hi"}]}`
	plainUID := `{"model":"m","metadata":{"user_id":"alice@example.com"},"messages":[{"role":"user","content":"hi"}]}`
	bare := `{"model":"m","system":"be brief","messages":[{"role":"user","content":"hi"}]}`

	cases := []struct {
		name    string
		headers map[string]string
		body    string
		key     string
		src     string
	}{
		{"claude code header beats everything", map[string]string{"X-Claude-Code-Session-Id": "cc-1", "X-Session-Id": "gen-1"}, jsonUID, "cc-1", SessionSrcClaudeCode},
		{"generic header", map[string]string{"x-session-id": " gen-1 "}, jsonUID, "gen-1", SessionSrcHeader},
		{"metadata json session", nil, jsonUID, "sess-json", SessionSrcMetaSession},
		{"metadata legacy session", nil, legacyUID, "sess-legacy", SessionSrcMetaSession},
		{"metadata plain user", nil, plainUID, "alice@example.com", SessionSrcMetaUser},
		{"fingerprint", nil, bare, "", SessionSrcFingerprint},
		{"nothing", nil, `{"model":"m","messages":[{"role":"assistant","content":""}]}`, "", SessionSrcNone},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			h := http.Header{}
			for k, v := range c.headers {
				h.Set(k, v)
			}
			key, src := deriveSessionKey(h, req(t, c.body), "default")
			if src != c.src {
				t.Fatalf("source = %q, want %q", src, c.src)
			}
			if c.key != "" && key != c.key {
				t.Fatalf("key = %q, want %q", key, c.key)
			}
			if c.src == SessionSrcFingerprint && !strings.HasPrefix(key, "fp:") {
				t.Fatalf("fingerprint key = %q", key)
			}
		})
	}
}

func TestFingerprintStableAcrossTurns(t *testing.T) {
	turn1 := `{"model":"m","system":"sys","messages":[{"role":"user","content":"plan a trip"}]}`
	turn2 := `{"model":"m","system":[{"type":"text","text":"sys"}],"messages":[
		{"role":"user","content":[{"type":"text","text":"plan a trip"}]},
		{"role":"assistant","content":"where to?"},
		{"role":"user","content":"Japan"}]}`
	other := `{"model":"m","system":"sys","messages":[{"role":"user","content":"write a poem"}]}`
	k1, _ := deriveSessionKey(http.Header{}, req(t, turn1), "default")
	k2, _ := deriveSessionKey(http.Header{}, req(t, turn2), "default")
	k3, _ := deriveSessionKey(http.Header{}, req(t, other), "default")
	k4, _ := deriveSessionKey(http.Header{}, req(t, turn1), "other-key")
	if k1 != k2 {
		t.Fatalf("same conversation hashed differently: %s vs %s", k1, k2)
	}
	if k1 == k3 {
		t.Fatal("different conversations share a fingerprint")
	}
	if k1 == k4 {
		t.Fatal("fingerprint not scoped to the API key")
	}
}

func TestCleanKey(t *testing.T) {
	long := strings.Repeat("x", 500)
	if k := cleanKey(long); !strings.HasPrefix(k, "h:") || len(k) > maxSessionKeyLen {
		t.Fatalf("long key not hashed: %q", k)
	}
	if k := cleanKey("a\nb"); !strings.HasPrefix(k, "h:") {
		t.Fatalf("control chars not hashed: %q", k)
	}
	if cleanKey(long) != cleanKey(long) {
		t.Fatal("hash not stable")
	}
}

// The session key must never reach the prompt sent to kiro.
func TestSessionKeyNotInPrompt(t *testing.T) {
	r := req(t, `{"model":"m","metadata":{"user_id":"user_x_account_y_session_SECRET-SESSION"},"messages":[{"role":"user","content":"hi"}]}`)
	p, err := anthropic.Build(r, false)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(p.Blocks)
	if strings.Contains(string(b), "SECRET-SESSION") || strings.Contains(string(b), "user_x") {
		t.Fatalf("session metadata leaked into prompt: %s", b)
	}
}
