package server

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/heisnash/acp-proxy/internal/anthropic"
)

// Session-key sources, in derivation priority order.
const (
	SessionSrcClaudeCode   = "claude-code-header" // X-Claude-Code-Session-Id
	SessionSrcHeader       = "header"             // X-Session-Id (generic clients)
	SessionSrcMetaSession  = "metadata-session"   // session id inside metadata.user_id
	SessionSrcMetaUser     = "metadata-user"      // metadata.user_id as a whole
	SessionSrcFingerprint  = "fingerprint"        // hash(api key, system, first user msg)
	SessionSrcNone         = ""
	maxSessionKeyLen       = 128
	headerClaudeCodeSessID = "X-Claude-Code-Session-Id"
	headerSessionID        = "X-Session-Id"
)

// deriveSessionKey identifies the client conversation a request belongs to, so
// session affinity can route every turn of it to the same kiro account.
//
// Priority (first non-empty wins):
//  1. X-Claude-Code-Session-Id header — Claude Code sends its session UUID on
//     every API request.
//  2. X-Session-Id header — generic opt-in for any client.
//  3. A session id inside metadata.user_id — Claude Code ≥2.1 sends a JSON
//     string {"device_id":…,"account_uuid":…,"session_id":…}; older versions
//     send "user_<hash>_account_<uuid>_session_<uuid>".
//  4. metadata.user_id itself (per end-user stickiness).
//  5. A fingerprint: sha256 of the API key name, system prompt and first user
//     message. Stateless clients replay the whole history, so every turn of one
//     conversation hashes the same.
//
// The key is routing/logging metadata only. It is NEVER placed into a prompt or
// the kiro-cli environment (see internal/kiro/env.go privacy rules).
func deriveSessionKey(h http.Header, req *anthropic.Request, apiKey string) (key, source string) {
	if v := cleanKey(h.Get(headerClaudeCodeSessID)); v != "" {
		return v, SessionSrcClaudeCode
	}
	if v := cleanKey(h.Get(headerSessionID)); v != "" {
		return v, SessionSrcHeader
	}
	if uid := metadataUserID(req.Metadata); uid != "" {
		if sid := sessionFromUserID(uid); sid != "" {
			return cleanKey(sid), SessionSrcMetaSession
		}
		if v := cleanKey(uid); v != "" {
			return v, SessionSrcMetaUser
		}
	}
	sys, first := anthropic.SystemText(req), anthropic.FirstUserText(req)
	if sys == "" && first == "" {
		return "", SessionSrcNone
	}
	sum := sha256.Sum256([]byte(apiKey + "\x00" + sys + "\x00" + first))
	return "fp:" + hex.EncodeToString(sum[:16]), SessionSrcFingerprint
}

func metadataUserID(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var md struct {
		UserID string `json:"user_id"`
	}
	if json.Unmarshal(raw, &md) != nil {
		return ""
	}
	return strings.TrimSpace(md.UserID)
}

// sessionFromUserID extracts a session id embedded in a Claude Code user_id.
func sessionFromUserID(uid string) string {
	if strings.HasPrefix(uid, "{") {
		var v struct {
			SessionID string `json:"session_id"`
		}
		if json.Unmarshal([]byte(uid), &v) == nil {
			return strings.TrimSpace(v.SessionID)
		}
		return ""
	}
	if i := strings.LastIndex(uid, "_session_"); i >= 0 {
		return strings.TrimSpace(uid[i+len("_session_"):])
	}
	return ""
}

// cleanKey trims a key and replaces over-long or control-character values with
// a stable hash so stored keys stay bounded and printable.
func cleanKey(v string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return ""
	}
	if len(v) > maxSessionKeyLen || strings.ContainsFunc(v, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		sum := sha256.Sum256([]byte(v))
		return "h:" + hex.EncodeToString(sum[:16])
	}
	return v
}
