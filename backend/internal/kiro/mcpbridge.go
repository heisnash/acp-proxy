package kiro

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"sync"
	"time"
)

// BridgeTool is one tool definition exposed to kiro over MCP.
type BridgeTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"inputSchema"`
}

// ToolCall is a tool invocation kiro made through the bridge.
type ToolCall struct {
	ID   string          // MCP progress/request id rendered as string
	Name string          `json:"name"`
	Args json.RawMessage `json:"arguments"`
}

// Lane is the per-request bridge state: the tool set offered to kiro and the
// calls kiro made. A request registers a Lane, runs the prompt, and reads back
// any tool calls to translate into Anthropic tool_use blocks.
type Lane struct {
	tools []BridgeTool

	mu      sync.Mutex
	calls   []ToolCall
	firstCh chan struct{}
	doneCh  chan struct{}
	once    sync.Once
}

func newLane(tools []BridgeTool) *Lane {
	return &Lane{tools: tools, firstCh: make(chan struct{}), doneCh: make(chan struct{})}
}

// FirstCall is closed as soon as kiro makes its first tool call.
func (l *Lane) FirstCall() <-chan struct{} { return l.firstCh }

// Release unblocks any tools/call handlers kiro is waiting on. Call it once the
// request has decided to end the turn (after cancelling the prompt).
func (l *Lane) Release() { close(l.doneCh) }

// Calls returns the tool calls collected so far.
func (l *Lane) Calls() []ToolCall {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := make([]ToolCall, len(l.calls))
	copy(out, l.calls)
	return out
}

func (l *Lane) record(tc ToolCall) {
	l.mu.Lock()
	l.calls = append(l.calls, tc)
	l.mu.Unlock()
	l.once.Do(func() { close(l.firstCh) })
}

// Bridge is an HTTP MCP server shared by all requests. Each request registers a
// Lane under a random token; kiro connects to /mcp/<token>.
type Bridge struct {
	mu    sync.Mutex
	lanes map[string]*Lane
	srv   *http.Server
	ln    net.Listener
	addr  string
}

// StartBridge binds the bridge to a loopback port and starts serving.
func StartBridge() (*Bridge, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	b := &Bridge{lanes: map[string]*Lane{}, ln: ln, addr: ln.Addr().String()}
	mux := http.NewServeMux()
	mux.HandleFunc("/mcp/", b.handle)
	b.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = b.srv.Serve(ln) }()
	return b, nil
}

// Register creates a Lane and returns its token and the MCP URL for kiro.
func (b *Bridge) Register(tools []BridgeTool) (token, url string, lane *Lane) {
	buf := make([]byte, 12)
	_, _ = rand.Read(buf)
	token = hex.EncodeToString(buf)
	lane = newLane(tools)
	b.mu.Lock()
	b.lanes[token] = lane
	b.mu.Unlock()
	return token, "http://" + b.addr + "/mcp/" + token, lane
}

// Unregister drops a Lane.
func (b *Bridge) Unregister(token string) {
	b.mu.Lock()
	delete(b.lanes, token)
	b.mu.Unlock()
}

// Close stops the bridge server.
func (b *Bridge) Close() error { return b.srv.Close() }

func (b *Bridge) handle(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Path[len("/mcp/"):]
	b.mu.Lock()
	lane := b.lanes[token]
	b.mu.Unlock()
	if lane == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	switch r.Method {
	case http.MethodDelete:
		w.WriteHeader(http.StatusOK)
		return
	case http.MethodGet:
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	case http.MethodPost:
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	body, _ := io.ReadAll(r.Body)
	var raw json.RawMessage = body
	var batch []json.RawMessage
	isBatch := false
	if len(body) > 0 && body[0] == '[' {
		isBatch = true
		_ = json.Unmarshal(body, &batch)
	} else {
		batch = []json.RawMessage{raw}
	}

	var out []json.RawMessage
	for _, item := range batch {
		var msg struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(item, &msg) != nil {
			continue
		}
		if len(msg.ID) == 0 {
			// Notification (e.g. notifications/initialized): no response.
			continue
		}
		result := b.dispatch(r.Context(), lane, msg.Method, msg.Params)
		resp, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": result})
		out = append(out, resp)
	}

	if len(out) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	w.Header().Set("content-type", "application/json")
	w.Header().Set("mcp-session-id", token)
	if isBatch {
		_ = json.NewEncoder(w).Encode(out)
		return
	}
	_, _ = w.Write(out[0])
}

func (b *Bridge) dispatch(ctx interface{ Done() <-chan struct{} }, lane *Lane, method string, params json.RawMessage) any {
	switch method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(params, &p)
		if p.ProtocolVersion == "" {
			p.ProtocolVersion = "2025-06-18"
		}
		return map[string]any{
			"protocolVersion": p.ProtocolVersion,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "acp-proxy-bridge", "version": "0.1"},
		}
	case "tools/list":
		tools := lane.tools
		if tools == nil {
			tools = []BridgeTool{}
		}
		return map[string]any{"tools": tools}
	case "tools/call":
		var p struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
			Meta      struct {
				ProgressToken json.RawMessage `json:"progressToken"`
			} `json:"_meta"`
		}
		_ = json.Unmarshal(params, &p)
		id := string(p.Meta.ProgressToken)
		lane.record(ToolCall{ID: id, Name: p.Name, Args: p.Arguments})
		// Block until the request decides the turn is over (it cancels the
		// prompt and surfaces this call to the Anthropic caller as a tool_use).
		select {
		case <-lane.doneCh:
		case <-ctx.Done():
		}
		return map[string]any{
			"content": []map[string]any{{"type": "text", "text": "Tool call forwarded to the client; awaiting result in the next turn."}},
			"isError": true,
		}
	default:
		return map[string]any{}
	}
}
