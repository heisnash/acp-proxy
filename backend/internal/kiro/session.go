package kiro

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
)

// Session is one ACP session on an ACPConn.
type Session struct {
	conn            *ACPConn
	id              string
	currentModel    string
	availableModels []string
}

// ID returns the ACP session id.
func (s *Session) ID() string { return s.id }

// AvailableModels lists the model ids the session offers.
func (s *Session) AvailableModels() []string { return s.availableModels }

// SetModel switches the session's model via the kiro commands/execute channel.
func (s *Session) SetModel(ctx context.Context, modelID string) error {
	if modelID == "" || modelID == s.currentModel {
		return nil
	}
	_, err := s.conn.call(ctx, "_kiro.dev/commands/execute", map[string]any{
		"sessionId": s.id,
		"command":   map[string]any{"command": "model", "args": map[string]any{"value": modelID}},
	})
	if err != nil {
		return fmt.Errorf("set model %q: %w", modelID, err)
	}
	s.currentModel = modelID
	return nil
}

// SetEffort sets the reasoning effort level (best-effort; failures are ignored
// by the caller when the value is unsupported).
func (s *Session) SetEffort(ctx context.Context, level string) error {
	if level == "" {
		return nil
	}
	_, err := s.conn.call(ctx, "_kiro.dev/commands/execute", map[string]any{
		"sessionId": s.id,
		"command":   map[string]any{"command": "effort", "args": map[string]any{"value": level}},
	})
	return err
}

// Prompt sends content blocks and streams session updates to onUpdate until
// the turn ends, returning the stop reason (end_turn, tool_use, max_tokens,
// cancelled, content_filter, ...).
func (s *Session) Prompt(ctx context.Context, prompt []any, onUpdate func(Update)) (string, error) {
	var once sync.Once
	s.conn.mu.Lock()
	s.conn.sessions[s.id] = func(u Update) { onUpdate(u) }
	s.conn.mu.Unlock()
	defer func() {
		once.Do(func() {
			s.conn.mu.Lock()
			delete(s.conn.sessions, s.id)
			s.conn.mu.Unlock()
		})
	}()

	res, err := s.conn.call(ctx, "session/prompt", map[string]any{
		"sessionId": s.id,
		"prompt":    prompt,
	})
	if err != nil {
		return "", err
	}
	var r struct {
		StopReason string `json:"stopReason"`
	}
	_ = json.Unmarshal(res, &r)
	return r.StopReason, nil
}

// Cancel aborts the in-flight prompt for this session.
func (s *Session) Cancel(ctx context.Context) {
	_ = s.conn.writeRaw(rpcMsg{JSONRPC: "2.0", Method: "session/cancel", Params: mustJSON(map[string]any{"sessionId": s.id})})
}

// Metadata returns the latest session metadata (context usage, metering).
func (s *Session) Metadata() SessionMetadata {
	s.conn.mu.Lock()
	defer s.conn.mu.Unlock()
	return s.conn.metadata[s.id]
}

// Delete removes the session on the agent side (best-effort).
func (s *Session) Delete(ctx context.Context) {
	_, _ = s.conn.call(ctx, "_kiro.dev/session/delete", map[string]any{"sessionId": s.id})
	s.conn.mu.Lock()
	delete(s.conn.sessions, s.id)
	delete(s.conn.metadata, s.id)
	s.conn.mu.Unlock()
}

func mustJSON(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}
