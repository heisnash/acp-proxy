package anthropic

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestBuildSimpleText(t *testing.T) {
	req := &Request{
		Model:    "claude-opus-5.5",
		System:   json.RawMessage(`"You are terse."`),
		Messages: []Message{{Role: "user", Content: json.RawMessage(`"Hello"`)}},
	}
	p, err := Build(req, false)
	if err != nil {
		t.Fatal(err)
	}
	txt := p.Blocks[0].(map[string]any)["text"].(string)
	if !strings.Contains(txt, "<system_instructions>\nYou are terse.") {
		t.Errorf("system prompt missing: %q", txt)
	}
	if !strings.Contains(txt, "Hello") {
		t.Errorf("user message missing: %q", txt)
	}
}

func TestBuildHistoryAndTools(t *testing.T) {
	req := &Request{
		Model: "claude-opus-5.5",
		Messages: []Message{
			{Role: "user", Content: json.RawMessage(`"Weather in Paris?"`)},
			{Role: "assistant", Content: json.RawMessage(`[{"type":"tool_use","id":"t1","name":"get_weather","input":{"city":"Paris"}}]`)},
			{Role: "user", Content: json.RawMessage(`[{"type":"tool_result","tool_use_id":"t1","content":"Sunny, 21C"}]`)},
		},
		Tools: []Tool{{Name: "get_weather", InputSchema: json.RawMessage(`{"type":"object"}`)}},
	}
	p, err := Build(req, false)
	if err != nil {
		t.Fatal(err)
	}
	txt := p.Blocks[0].(map[string]any)["text"].(string)
	if !strings.Contains(txt, "<context>") || !strings.Contains(txt, "get_weather") {
		t.Errorf("context/history missing tool call: %q", txt)
	}
	if !strings.Contains(txt, "Sunny, 21C") {
		t.Errorf("tool result missing from current message: %q", txt)
	}
	if len(p.Tools) != 1 || p.Tools[0].Name != "get_weather" {
		t.Errorf("tool not forwarded: %+v", p.Tools)
	}
}

func TestWebSearchServerTool(t *testing.T) {
	req := &Request{
		Model:    "claude-opus-5.5",
		Messages: []Message{{Role: "user", Content: json.RawMessage(`"latest Go version?"`)}},
		Tools: []Tool{
			{Type: "web_search_20250305", Name: "web_search"},
			{Name: "get_weather", InputSchema: json.RawMessage(`{"type":"object"}`)},
		},
	}
	if !RequestsWebSearch(req) {
		t.Fatal("RequestsWebSearch should detect the native web_search server tool")
	}
	p, err := Build(req, true)
	if err != nil {
		t.Fatal(err)
	}
	txt := p.Blocks[0].(map[string]any)["text"].(string)
	if !strings.Contains(txt, "Web search is enabled for this request.") {
		t.Errorf("web search directive missing: %q", txt)
	}
	// The server web tool must NOT be forwarded to the @kp client-tool bridge;
	// the real client tool must be.
	if len(p.Tools) != 1 || p.Tools[0].Name != "get_weather" {
		t.Errorf("server web tool should be stripped, client tool kept: %+v", p.Tools)
	}

	// Without opt-in, no directive and (with no server tool) detection is false.
	plain := &Request{Messages: []Message{{Role: "user", Content: json.RawMessage(`"hi"`)}}}
	if RequestsWebSearch(plain) {
		t.Fatal("plain request should not request web search")
	}
	pp, _ := Build(plain, false)
	if strings.Contains(pp.Blocks[0].(map[string]any)["text"].(string), "Web search is enabled") {
		t.Error("directive leaked into a non-search request")
	}
}

func TestMapStopReason(t *testing.T) {
	cases := map[string]string{
		"end_turn": "end_turn", "tool_use": "tool_use", "max_tokens": "max_tokens",
		"content_filter": "refusal", "cancelled": "end_turn", "": "end_turn", "weird": "end_turn",
	}
	for in, want := range cases {
		if got := MapStopReason(in); got != want {
			t.Errorf("MapStopReason(%q)=%q want %q", in, got, want)
		}
	}
}
