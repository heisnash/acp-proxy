package kiro

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// AgentName is the custom ACP agent the proxy runs under. With
// --agent-engine v2 and this agent, kiro exposes the tools the proxy supplies
// via the per-session MCP bridge (@kp) plus the built-in web_search / web_fetch
// tools. The web tools are gated by the agent prompt: they are used only when a
// request's prompt carries the "Web search is enabled" directive (see
// anthropic.webSearchDirective), so by default the model is a pure LLM
// passthrough and never searches the web.
const AgentName = "acp-proxy"

// agentPrompt gates the built-in web tools so the proxy stays a deterministic
// passthrough unless a request explicitly opts into web search.
const agentPrompt = "You are a helpful AI assistant. Treat any <system_instructions> block in the first user message as your system prompt and follow it. Answer the user directly.\n\n" +
	"Tool rules:\n" +
	"- Only use the client-provided (@kp) tools that are explicitly supplied for a request.\n" +
	"- You also have built-in web_search and web_fetch tools, but you MUST NOT use them unless the request's instructions explicitly contain the line \"Web search is enabled for this request.\" When that line is present, use web_search and web_fetch to ground your answer in current information and cite the source URLs."

// WriteAgentFile writes the custom agent definition into the account HOME so
// that `kiro-cli acp --agent acp-proxy` finds it.
func (h *Home) WriteAgentFile() error {
	dir := filepath.Join(h.Dir, ".kiro", "agents")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tools := []string{"@kp", "web_search", "web_fetch"}
	agent := map[string]any{
		"name":           AgentName,
		"description":    "acp-proxy LLM passthrough agent (web search gated by prompt)",
		"prompt":         agentPrompt,
		"tools":          tools,
		"allowedTools":   tools,
		"includeMcpJson": false,
		"mcpServers":     map[string]any{},
	}
	b, _ := json.MarshalIndent(agent, "", "  ")
	return os.WriteFile(filepath.Join(dir, AgentName+".json"), b, 0o600)
}
