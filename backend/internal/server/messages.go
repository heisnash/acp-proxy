package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	mrand "math/rand/v2"
	"net/http"
	"strings"
	"time"

	"github.com/heisnash/acp-proxy/internal/anthropic"
	"github.com/heisnash/acp-proxy/internal/kiro"
	"github.com/heisnash/acp-proxy/internal/reqlog"
)

const toolBatchWindow = 150 * time.Millisecond

type toolUse struct {
	ID    string
	Name  string
	Input json.RawMessage
}

// turnResult is the outcome of one ACP prompt.
type turnResult struct {
	text         string
	toolUses     []toolUse
	stopReason   string // anthropic stop reason
	inputTokens  int
	outputTokens int
}

func (s *Server) handleModels(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.authAPIKey(r); !ok {
		writeAPIError(w, http.StatusUnauthorized, "authentication_error", "invalid x-api-key")
		return
	}
	var data []map[string]any
	for _, m := range s.cfg.Kiro.Models {
		data = append(data, map[string]any{"type": "model", "id": m, "display_name": m})
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": data, "has_more": false})
}

func (s *Server) handleMessages(w http.ResponseWriter, r *http.Request) {
	name, ok := s.authAPIKey(r)
	if !ok {
		writeAPIError(w, http.StatusUnauthorized, "authentication_error", "invalid x-api-key")
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 32<<20))
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, "invalid_request_error", "read body: "+err.Error())
		return
	}
	var req anthropic.Request
	if err := json.Unmarshal(body, &req); err != nil {
		writeAPIError(w, http.StatusBadRequest, "invalid_request_error", "parse body: "+err.Error())
		return
	}
	if len(req.Messages) == 0 {
		writeAPIError(w, http.StatusBadRequest, "invalid_request_error", "messages must not be empty")
		return
	}
	model := s.resolveModel(req.Model)
	webSearch := s.wantsWebSearch(r, &req)
	// Client-session key: routing/logging metadata only, never sent to kiro.
	sessKey, sessSrc := deriveSessionKey(r.Header, &req, name)

	// Multi-replica layer-2 routing. Layer 1 is the gateway, which
	// consistent-hashes requests that carry a sticky header (e.g.
	// X-Claude-Code-Session-Id) to a stable replica — those are served here
	// directly. Only requests without any sticky header reach this fallback: if
	// such a session is owned by another replica, forward the whole request there
	// so every turn stays on the same warm kiro process. Forwarded requests carry
	// a loop-guard header and are always served locally.
	if s.clus != nil && !isForwarded(r) && sessKey != "" && !hasStickyHeader(r, s.stickyHeaders) {
		if owner := s.clus.OwnerOfSession(sessKey); owner != s.clus.Self() {
			s.forward(w, r, owner, body)
			return
		}
	}

	s.log.Info("messages", "apiKey", name, "model", req.Model, "resolved", model, "stream", req.Stream,
		"messages", len(req.Messages), "tools", len(req.Tools), "webSearch", webSearch, "session", sessKey,
		"sessionSource", sessSrc, "forwarded", isForwarded(r))

	tr := &turnTrace{sessionKey: sessKey}
	start := time.Now()
	ctx := r.Context()
	var res turnResult
	if req.Stream {
		res, err = s.streamMessages(ctx, w, &req, model, webSearch, tr)
	} else {
		res, err = s.runTurn(ctx, &req, model, webSearch, nil, tr)
	}
	s.logRequest(name, sessKey, sessSrc, &req, model, start, res, tr, err)
	if req.Stream {
		return
	}
	if err != nil {
		s.log.Warn("turn failed", "err", err)
		writeAPIError(w, http.StatusBadGateway, "api_error", err.Error())
		return
	}
	resp := anthropic.Response{
		ID:         "msg_" + randID(),
		Type:       "message",
		Role:       "assistant",
		Model:      req.Model,
		Content:    buildContent(res),
		StopReason: res.stopReason,
		Usage:      anthropic.Usage{InputTokens: res.inputTokens, OutputTokens: res.outputTokens},
	}
	if resp.Model == "" {
		resp.Model = model
	}
	writeJSON(w, http.StatusOK, resp)
}

// wantsWebSearch reports whether a request opts into kiro's built-in web search.
// A request opts in either by carrying an Anthropic native web-search / web-fetch
// server tool, or by sending the X-Acp-Web-Search header (true/1/on). Off by
// default so the proxy stays a deterministic LLM passthrough.
func (s *Server) wantsWebSearch(r *http.Request, req *anthropic.Request) bool {
	switch strings.ToLower(strings.TrimSpace(r.Header.Get("X-Acp-Web-Search"))) {
	case "1", "true", "on", "yes":
		return true
	case "0", "false", "off", "no":
		return false
	}
	return anthropic.RequestsWebSearch(req)
}

func buildContent(res turnResult) []anthropic.ContentBlock {
	var blocks []anthropic.ContentBlock
	if res.text != "" {
		blocks = append(blocks, anthropic.ContentBlock{Type: "text", Text: res.text})
	}
	for _, tu := range res.toolUses {
		blocks = append(blocks, anthropic.ContentBlock{Type: "tool_use", ID: tu.ID, Name: tu.Name, Input: tu.Input})
	}
	if len(blocks) == 0 {
		blocks = append(blocks, anthropic.ContentBlock{Type: "text", Text: ""})
	}
	return blocks
}

// runTurn builds the ACP prompt and runs it, retrying once when the account's
// kiro-cli process serves a token with no CodeWhisperer profile selected.
//
// A freshly-provisioned / auto-synced Identity Center user can briefly end up
// with a warm kiro-cli process whose access token carries no profileArn, so the
// backend rejects the prompt with -32603 "profileArn is required". Recycling the
// account's process forces a fresh ACP initialize handshake, during which
// kiro-cli re-selects and persists the single CodeWhisperer profile, so a retry
// on a fresh process succeeds. The retry is only taken while nothing has yet
// been streamed to the client, so it can never duplicate output.
func (s *Server) runTurn(ctx context.Context, req *anthropic.Request, model string, webSearch bool, onText func(string), tr *turnTrace) (turnResult, error) {
	prompt, err := anthropic.Build(req, webSearch)
	if err != nil {
		return turnResult{}, err
	}
	promptText := promptPlainText(prompt.Blocks)

	// Try up to a few accounts: a freshly-provisioned user whose Kiro entitlement
	// has not propagated serves no profileArn, so cool it down and fail over to a
	// healthy account. The retry is only taken while nothing has streamed yet.
	var lastErr error
	for attempt := 0; attempt < 4; attempt++ {
		tr.attempts++
		res, retryable, err := s.runTurnOnce(ctx, prompt, promptText, model, onText, tr)
		if err == nil {
			return res, nil
		}
		lastErr = err
		if !retryable {
			return turnResult{}, err
		}
		// The account was cooled down; the next AcquireFor re-pins the session.
		tr.failovers++
	}
	return turnResult{}, lastErr
}

// runTurnOnce leases an account, creates a session, runs the prompt and collects
// the result. When onText is non-nil it is called with each text delta as it
// streams. The returned bool reports whether the error (if any) is safe to retry
// on a fresh account: true only for a "profileArn is required" failure that
// occurred before any output streamed, after the leased account was recycled.
func (s *Server) runTurnOnce(ctx context.Context, prompt anthropic.Prompt, promptText, model string, onText func(string), tr *turnTrace) (turnResult, bool, error) {
	lease, err := s.pool.AcquireFor(ctx, tr.sessionKey)
	if err != nil {
		return turnResult{}, false, err
	}
	defer lease.Release()
	tr.account, tr.affinity, tr.acpSession = lease.Account(), lease.Affinity(), ""

	token, url, lane := s.pool.Bridge().Register(prompt.Tools)
	defer s.pool.Bridge().Unregister(token)

	mcpServers := []map[string]any{{"type": "http", "name": "kp", "url": url, "headers": []any{}}}
	sessCtx, cancel := context.WithTimeout(ctx, s.cfg.Kiro.RequestTimeout)
	defer cancel()

	// streamed records whether any text has reached the client yet; a retry is
	// only safe while it is false.
	streamed := false

	sess, err := lease.Conn().NewSession(sessCtx, leaseWorkDir(s, lease), mcpServers)
	if err != nil {
		if kiro.IsProfileArnError(err) {
			s.log.Warn("profileArn missing on new session; cooling account down and failing over", "account", lease.Account())
			s.pool.Cooldown(lease.Account(), 5*time.Minute)
			return turnResult{}, true, fmt.Errorf("new session: %w", err)
		}
		return turnResult{}, false, fmt.Errorf("new session: %w", err)
	}
	// Delete the ACP session off the critical path: a best-effort agent-side
	// cleanup round trip should not add latency to every response. The pool owns
	// the connection, so it outlives this request.
	defer func() {
		go func() {
			dctx, dcancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer dcancel()
			sess.Delete(dctx)
		}()
	}()
	tr.acpSession = sess.ID()

	if err := sess.SetModel(sessCtx, model); err != nil {
		s.log.Warn("set model failed; using session default", "model", model, "err", err)
	}

	// textB accumulates the reply. A strings.Builder avoids the quadratic
	// reallocation of repeated string concatenation on long completions. It is
	// written only on the prompt goroutine below and read after promptDone, so no
	// extra synchronisation is needed.
	var textB strings.Builder
	onUpdate := func(u kiro.Update) {
		if u.Kind != "agent_message_chunk" {
			return
		}
		var up struct {
			Content struct {
				Text string `json:"text"`
			} `json:"content"`
		}
		if json.Unmarshal(u.Raw, &up) == nil && up.Content.Text != "" {
			textB.WriteString(up.Content.Text)
			if onText != nil {
				streamed = true
				onText(up.Content.Text)
			}
		}
	}

	// Optional timing jitter: a small random delay before the prompt so upstream
	// request timing is not perfectly regular (anti-fingerprinting). Disabled
	// (0) by default; respects the session deadline / client disconnect.
	if j := s.cfg.Kiro.RequestJitter; j > 0 {
		select {
		case <-time.After(time.Duration(mrand.Int64N(int64(j) + 1))):
		case <-sessCtx.Done():
			return turnResult{}, false, sessCtx.Err()
		}
	}

	promptDone := make(chan struct{})
	var stopReason string
	var promptErr error
	go func() {
		stopReason, promptErr = sess.Prompt(sessCtx, prompt.Blocks, onUpdate)
		close(promptDone)
	}()

	first := lane.FirstCall()
	armed := false
	released := false
	release := func() {
		if !released {
			released = true
			lane.Release()
		}
	}
loop:
	for {
		select {
		case <-first:
			first = nil // stop selecting this channel
			if !armed {
				armed = true
				go func() {
					time.Sleep(toolBatchWindow)
					sess.Cancel(sessCtx)
				}()
			}
		case <-promptDone:
			break loop
		case <-sessCtx.Done():
			sess.Cancel(sessCtx)
			release()
			<-promptDone
			if ctx.Err() != nil {
				return turnResult{}, false, ctx.Err()
			}
			return turnResult{}, false, fmt.Errorf("request timed out")
		}
	}
	release()

	text := textB.String()
	calls := lane.Calls()
	res := turnResult{text: text}
	switch {
	case len(calls) > 0:
		res.stopReason = "tool_use"
		for _, c := range calls {
			input := c.Args
			if len(input) == 0 {
				input = json.RawMessage(`{}`)
			}
			res.toolUses = append(res.toolUses, toolUse{ID: "toolu_" + randID(), Name: c.Name, Input: input})
		}
	case promptErr != nil:
		if kiro.IsProfileArnError(promptErr) && !streamed {
			s.log.Warn("profileArn missing on prompt; cooling account down and failing over", "account", lease.Account())
			s.pool.Cooldown(lease.Account(), 5*time.Minute)
			return turnResult{}, true, promptErr
		}
		return turnResult{}, false, promptErr
	default:
		res.stopReason = anthropic.MapStopReason(stopReason)
	}

	res.inputTokens = approxTokens(promptText)
	res.outputTokens = approxTokens(text)
	if res.outputTokens == 0 && len(res.toolUses) > 0 {
		res.outputTokens = 1
	}

	// Record kiro credit usage for this account (best-effort, from turn metadata).
	var credits float64
	for _, m := range sess.Metadata().MeteringUsage {
		if m.Unit == "credit" {
			credits += m.Value
		}
	}
	s.pool.AddUsage(lease.Account(), credits)
	tr.credits = credits

	return res, false, nil
}

// turnTrace collects routing facts about one request for the request log.
type turnTrace struct {
	sessionKey string  // client session key (routing only)
	account    string  // account of the last attempt
	affinity   string  // affinity outcome of the last attempt
	acpSession string  // ACP session id of the last attempt
	attempts   int     // runTurnOnce calls
	failovers  int     // attempts that cooled an account down and moved on
	credits    float64 // kiro credits metered for the turn
}

// logRequest writes one request-log record (best-effort, non-blocking).
func (s *Server) logRequest(apiKey, sessKey, sessSrc string, req *anthropic.Request, model string, start time.Time, res turnResult, tr *turnTrace, err error) {
	if s.rlog == nil {
		return
	}
	rec := reqlog.Record{
		Time:           start.UTC(),
		APIKey:         apiKey,
		SessionKey:     sessKey,
		SessionSource:  sessSrc,
		AccountID:      tr.account,
		ACPSessionID:   tr.acpSession,
		Affinity:       tr.affinity,
		Model:          model,
		RequestedModel: req.Model,
		Stream:         req.Stream,
		StopReason:     res.stopReason,
		InputTokens:    res.inputTokens,
		OutputTokens:   res.outputTokens,
		Credits:        tr.credits,
		LatencyMs:      time.Since(start).Milliseconds(),
		Attempts:       tr.attempts,
		Failovers:      tr.failovers,
	}
	if tr.account != "" {
		rec.AccountUsername = s.store.Username(tr.account)
	}
	if err != nil {
		rec.Error = truncateErr(err.Error(), 2000)
	}
	s.rlog.Write(rec)
}

func truncateErr(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

func leaseWorkDir(s *Server, lease *kiro.Lease) string {
	// Each account's isolated HOME has a work/ dir used as the ACP cwd.
	return fmt.Sprintf("%s/accounts/%s/home/work", s.cfg.DataDir, lease.Account())
}

func promptPlainText(blocks []any) string {
	var out string
	for _, b := range blocks {
		if m, ok := b.(map[string]any); ok {
			if t, _ := m["text"].(string); t != "" {
				out += t
			}
		}
	}
	return out
}

func approxTokens(s string) int {
	n := len([]rune(s))
	if n == 0 {
		return 0
	}
	return (n + 3) / 4
}

func randID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
