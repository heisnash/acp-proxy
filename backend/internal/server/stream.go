package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/heisnash/acp-proxy/internal/anthropic"
)

// streamMessages runs a turn and emits Anthropic-compatible SSE events.
func (s *Server) streamMessages(ctx context.Context, w http.ResponseWriter, req *anthropic.Request, model string, webSearch bool, tr *turnTrace) (turnResult, error) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeAPIError(w, http.StatusInternalServerError, "api_error", "streaming unsupported")
		return turnResult{}, fmt.Errorf("streaming unsupported")
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)

	msgID := "msg_" + randID()
	respModel := req.Model
	if respModel == "" {
		respModel = model
	}
	send := func(event string, data any) {
		b, _ := json.Marshal(data)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, b)
		flusher.Flush()
	}

	send("message_start", map[string]any{
		"type": "message_start",
		"message": map[string]any{
			"id": msgID, "type": "message", "role": "assistant", "model": respModel,
			"content": []any{}, "stop_reason": nil, "stop_sequence": nil,
			"usage": map[string]any{"input_tokens": 0, "output_tokens": 0},
		},
	})
	send("ping", map[string]any{"type": "ping"})

	textOpen := false
	openText := func() {
		if !textOpen {
			textOpen = true
			send("content_block_start", map[string]any{
				"type": "content_block_start", "index": 0,
				"content_block": map[string]any{"type": "text", "text": ""},
			})
		}
	}

	onText := func(delta string) {
		openText()
		send("content_block_delta", map[string]any{
			"type": "content_block_delta", "index": 0,
			"delta": map[string]any{"type": "text_delta", "text": delta},
		})
	}

	res, err := s.runTurn(ctx, req, model, webSearch, onText, tr)
	if err != nil {
		// If nothing was sent yet the client still expects a well-formed
		// stream; emit an error event and close.
		if textOpen {
			send("content_block_stop", map[string]any{"type": "content_block_stop", "index": 0})
		}
		send("error", anthropic.NewError("api_error", err.Error()))
		return res, err
	}

	if res.text != "" {
		openText()
	}
	if textOpen {
		send("content_block_stop", map[string]any{"type": "content_block_stop", "index": 0})
	}

	// Tool use blocks.
	idx := 1
	for _, tu := range res.toolUses {
		send("content_block_start", map[string]any{
			"type": "content_block_start", "index": idx,
			"content_block": map[string]any{"type": "tool_use", "id": tu.ID, "name": tu.Name, "input": map[string]any{}},
		})
		send("content_block_delta", map[string]any{
			"type": "content_block_delta", "index": idx,
			"delta": map[string]any{"type": "input_json_delta", "partial_json": string(tu.Input)},
		})
		send("content_block_stop", map[string]any{"type": "content_block_stop", "index": idx})
		idx++
	}

	send("message_delta", map[string]any{
		"type":  "message_delta",
		"delta": map[string]any{"stop_reason": res.stopReason, "stop_sequence": nil},
		"usage": map[string]any{"input_tokens": res.inputTokens, "output_tokens": res.outputTokens},
	})
	send("message_stop", map[string]any{"type": "message_stop"})
	return res, nil
}
