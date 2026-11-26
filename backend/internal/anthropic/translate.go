package anthropic

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/heisnash/acp-proxy/internal/kiro"
)

// Prompt is the ACP-ready form of an Anthropic request.
type Prompt struct {
	Blocks []any            // ACP session/prompt content blocks
	Tools  []kiro.BridgeTool
}

// isWebServerTool reports whether a tool entry is an Anthropic server-side web
// tool (web search / web fetch) rather than a client-executed tool. These are
// executed inside kiro (its built-in web_search / web_fetch tools), so they must
// NOT be registered on the @kp client-tool bridge.
func isWebServerTool(t Tool) bool {
	if strings.HasPrefix(t.Type, "web_search") || strings.HasPrefix(t.Type, "web_fetch") {
		return true
	}
	// Some clients send name-only (no input schema) for the server tool.
	return len(t.InputSchema) == 0 && (t.Name == "web_search" || t.Name == "web_fetch")
}

// RequestsWebSearch reports whether the request opts into web search by carrying
// an Anthropic native web-search / web-fetch server tool. A header can also force
// it on (see server.wantsWebSearch).
func RequestsWebSearch(req *Request) bool {
	for _, t := range req.Tools {
		if isWebServerTool(t) {
			return true
		}
	}
	return false
}

// webSearchDirective is injected into the prompt when web search is enabled. It
// matches the gate in the acp-proxy agent prompt (agentfile.go), which forbids
// the built-in web tools unless this directive is present.
const webSearchDirective = "Web search is enabled for this request. You may use the web_search and web_fetch tools to look up current, real-time, or external information when it helps you answer accurately. Prefer them for questions about recent events, versions, prices, or anything you are unsure about, and cite the source URLs in your answer."

// Build converts an Anthropic request into an ACP prompt. The whole
// conversation is replayed as a single message (kiro sessions are created
// fresh per request), with the system prompt wrapped in <system_instructions>,
// prior turns in <context>, and the latest user turn as the actual ask. Images
// from the latest user turn are attached as native ACP image blocks.
//
// When webSearch is true the prompt carries a directive permitting kiro's
// built-in web_search / web_fetch tools (off by default so the proxy stays a
// deterministic LLM passthrough).
func Build(req *Request, webSearch bool) (Prompt, error) {
	var sections []string

	if sys := systemText(req.System); sys != "" {
		sections = append(sections, "<system_instructions>\n"+sys+"\n</system_instructions>")
	}
	if webSearch {
		sections = append(sections, webSearchDirective)
	}

	// Parse all messages into content blocks.
	parsed := make([][]ContentBlock, len(req.Messages))
	for i, m := range req.Messages {
		blocks, err := decodeContent(m.Content)
		if err != nil {
			return Prompt{}, fmt.Errorf("message %d content: %w", i, err)
		}
		parsed[i] = blocks
	}

	// Find the last message index whose rendered text becomes the "current"
	// ask. For a normal completion that is the trailing user message; for a
	// tool-continuation it is the trailing user message holding tool_result.
	last := len(parsed) - 1

	var history []string
	for i := 0; i < len(req.Messages); i++ {
		if i == last {
			continue
		}
		role := req.Messages[i].Role
		txt := renderBlocks(parsed[i])
		if txt == "" {
			continue
		}
		history = append(history, titleCase(role)+": "+txt)
	}
	if len(history) > 0 {
		sections = append(sections, "<context>\n"+strings.Join(history, "\n\n")+"\n</context>")
	}

	var currentText string
	var images []any
	if last >= 0 {
		currentText = renderBlocks(parsed[last])
		images = imageBlocks(parsed[last])
	}
	if currentText == "" {
		currentText = "Continue the conversation and respond to the latest turn."
	}
	sections = append(sections, "Resume and respond to the following message.\n\n"+currentText)

	blocks := []any{map[string]any{"type": "text", "text": strings.Join(sections, "\n\n")}}
	blocks = append(blocks, images...)

	p := Prompt{Blocks: blocks}
	for _, t := range req.Tools {
		// Server-side web tools are executed by kiro itself, never by the client,
		// so they are not registered on the @kp client-tool bridge.
		if isWebServerTool(t) {
			continue
		}
		schema := t.InputSchema
		if len(schema) == 0 {
			schema = json.RawMessage(`{"type":"object"}`)
		}
		p.Tools = append(p.Tools, kiro.BridgeTool{Name: t.Name, Description: t.Description, InputSchema: schema})
	}
	return p, nil
}

// MapStopReason converts an ACP stop reason to an Anthropic one.
func MapStopReason(acp string) string {
	switch acp {
	case "end_turn":
		return "end_turn"
	case "max_tokens":
		return "max_tokens"
	case "tool_use":
		return "tool_use"
	case "content_filter":
		return "refusal"
	case "", "cancelled":
		return "end_turn"
	default:
		return "end_turn"
	}
}

func systemText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return strings.TrimSpace(s)
	}
	var blocks []ContentBlock
	if json.Unmarshal(raw, &blocks) == nil {
		var parts []string
		for _, b := range blocks {
			if b.Type == "text" && b.Text != "" {
				parts = append(parts, b.Text)
			}
		}
		return strings.TrimSpace(strings.Join(parts, "\n\n"))
	}
	return ""
}

// decodeContent handles the string-or-blocks union.
func decodeContent(raw json.RawMessage) ([]ContentBlock, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return []ContentBlock{{Type: "text", Text: s}}, nil
	}
	var blocks []ContentBlock
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return nil, err
	}
	return blocks, nil
}

// renderBlocks renders a message's blocks to plain text for context/replay.
func renderBlocks(blocks []ContentBlock) string {
	var parts []string
	for _, b := range blocks {
		switch b.Type {
		case "text":
			if b.Text != "" {
				parts = append(parts, b.Text)
			}
		case "tool_use":
			parts = append(parts, fmt.Sprintf("[Called tool %s with input %s]", b.Name, string(b.Input)))
		case "tool_result":
			parts = append(parts, fmt.Sprintf("[Tool result for %s: %s]", b.ToolUseID, resultText(b.Content)))
		case "image":
			parts = append(parts, "[image]")
		}
	}
	return strings.TrimSpace(strings.Join(parts, "\n"))
}

// imageBlocks extracts native ACP image blocks from base64 image parts.
func imageBlocks(blocks []ContentBlock) []any {
	var out []any
	for _, b := range blocks {
		if b.Type == "image" && b.Source != nil && b.Source.Type == "base64" && b.Source.Data != "" {
			out = append(out, map[string]any{
				"type":     "image",
				"data":     b.Source.Data,
				"mimeType": b.Source.MediaType,
			})
		}
	}
	return out
}

func resultText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var blocks []ContentBlock
	if json.Unmarshal(raw, &blocks) == nil {
		var parts []string
		for _, b := range blocks {
			if b.Type == "text" {
				parts = append(parts, b.Text)
			}
		}
		return strings.Join(parts, "\n")
	}
	return string(raw)
}

func titleCase(role string) string {
	switch role {
	case "user":
		return "User"
	case "assistant":
		return "Assistant"
	default:
		if role == "" {
			return "User"
		}
		return strings.ToUpper(role[:1]) + role[1:]
	}
}

// SystemText returns the request's system prompt as plain text.
func SystemText(req *Request) string { return systemText(req.System) }

// FirstUserText returns the rendered text of the first user message ("" if
// none). Together with SystemText it identifies a conversation across the
// stateless requests that replay its history.
func FirstUserText(req *Request) string {
	for _, m := range req.Messages {
		if m.Role != "user" {
			continue
		}
		blocks, err := decodeContent(m.Content)
		if err != nil {
			return ""
		}
		return renderBlocks(blocks)
	}
	return ""
}
