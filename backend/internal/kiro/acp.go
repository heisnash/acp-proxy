package kiro

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// RPCError is a JSON-RPC error returned by kiro-cli.
type RPCError struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data,omitempty"`
}

func (e *RPCError) Error() string {
	if len(e.Data) > 0 && string(e.Data) != "null" {
		return fmt.Sprintf("kiro acp error %d: %s (%s)", e.Code, e.Message, truncate(string(e.Data), 300))
	}
	return fmt.Sprintf("kiro acp error %d: %s", e.Code, e.Message)
}

// IsProfileArnError reports whether err is kiro-cli's "profileArn is required"
// failure. It means the account's running kiro-cli process is serving
// CodeWhisperer access tokens that carry no profile ARN, which happens when the
// profile was never selected/persisted for that account (e.g. a freshly
// provisioned Identity Center user, or after a logout cleared the persisted
// `api.codewhisperer.profile` state). A fresh `kiro-cli acp` process re-selects
// and persists the profile during its initialize handshake, so recycling the
// process and retrying recovers.
func IsProfileArnError(err error) bool {
	if err == nil {
		return false
	}
	return strings.Contains(strings.ToLower(err.Error()), "profilearn is required")
}

type rpcMsg struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// Update is one session/update notification routed to a session handler.
type Update struct {
	Method string          // session/update or _kiro.dev/session/update
	Kind   string          // sessionUpdate value, e.g. agent_message_chunk
	Raw    json.RawMessage // the full update object
}

// SessionMetadata mirrors the _kiro.dev/metadata notification for a session.
type SessionMetadata struct {
	ContextUsagePercentage float64         `json:"contextUsagePercentage"`
	MeteringUsage          []MeteringUsage `json:"meteringUsage"`
	TurnDurationMs         float64         `json:"turnDurationMs"`
}

// MeteringUsage is one credit/usage entry.
type MeteringUsage struct {
	Unit       string  `json:"unit"`
	UnitPlural string  `json:"unitPlural"`
	Value      float64 `json:"value"`
}

// ACPConn is a JSON-RPC 2.0 connection to one `kiro-cli acp` process.
type ACPConn struct {
	cmd     *exec.Cmd
	stdin   io.WriteCloser
	writeMu sync.Mutex
	nextID  atomic.Int64

	mu       sync.Mutex
	pending  map[int64]chan rpcMsg
	sessions map[string]func(Update)
	metadata map[string]SessionMetadata
	closed   bool
	exitErr  error
	stderr   *ringBuffer
	done     chan struct{}

	// AgentCapabilities from initialize.
	agentCaps json.RawMessage
}

// StartACP spawns `kiro-cli acp` in the account's isolated HOME and runs the
// ACP initialize handshake. The caller owns ctx: cancelling it kills the
// process. Use a background context and Close() for a long-lived worker.
func (h *Home) StartACP(ctx context.Context, args ...string) (*ACPConn, error) {
	cmd := h.Command(ctx, append([]string{"acp"}, args...)...)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr := newRingBuffer(8192)
	cmd.Stderr = stderr
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start kiro-cli acp: %w", err)
	}
	c := &ACPConn{
		cmd:      cmd,
		stdin:    stdin,
		pending:  map[int64]chan rpcMsg{},
		sessions: map[string]func(Update){},
		metadata: map[string]SessionMetadata{},
		stderr:   stderr,
		done:     make(chan struct{}),
	}
	go c.readLoop(stdout)
	go func() {
		err := cmd.Wait()
		c.mu.Lock()
		c.closed = true
		c.exitErr = err
		for _, ch := range c.pending {
			close(ch)
		}
		c.pending = map[int64]chan rpcMsg{}
		c.mu.Unlock()
		close(c.done)
	}()

	initParams := map[string]any{
		"protocolVersion": 1,
		"clientCapabilities": map[string]any{
			"fs":       map[string]any{"readTextFile": false, "writeTextFile": false},
			"terminal": false,
		},
		"clientInfo": map[string]any{"name": "acp-proxy", "version": "0.1"},
	}
	// The initialize handshake is quick, but a cold kiro-cli process (large
	// binary, model cache warmup) can be slow to come up on a loaded node. Allow
	// a generous margin so a healthy-but-slow start is not spuriously failed; a
	// genuinely stuck process still fails over well within the request timeout.
	initCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	res, err := c.call(initCtx, "initialize", initParams)
	if err != nil {
		_ = c.Close()
		return nil, fmt.Errorf("acp initialize: %w (stderr: %s)", err, c.RecentStderr())
	}
	var init struct {
		AgentCapabilities json.RawMessage `json:"agentCapabilities"`
	}
	_ = json.Unmarshal(res, &init)
	c.agentCaps = init.AgentCapabilities
	return c, nil
}

func (c *ACPConn) readLoop(r io.Reader) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 1024*1024), 32*1024*1024)
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			continue
		}
		var m rpcMsg
		if err := json.Unmarshal(line, &m); err != nil {
			continue
		}
		switch {
		case len(m.ID) > 0 && (len(m.Result) > 0 || m.Error != nil) && m.Method == "":
			// Response to one of our requests.
			var id int64
			if json.Unmarshal(m.ID, &id) == nil {
				c.mu.Lock()
				ch := c.pending[id]
				delete(c.pending, id)
				c.mu.Unlock()
				if ch != nil {
					ch <- m
					close(ch)
				}
			}
		case len(m.ID) > 0 && m.Method != "":
			// Server→client request (e.g. session/request_permission).
			c.handleServerRequest(m)
		case m.Method != "":
			// Notification.
			c.handleNotification(m)
		}
	}
}

func (c *ACPConn) handleServerRequest(m rpcMsg) {
	switch m.Method {
	case "session/request_permission":
		var p struct {
			Options []struct {
				OptionID string `json:"optionId"`
				Kind     string `json:"kind"`
			} `json:"options"`
		}
		_ = json.Unmarshal(m.Params, &p)
		optionID := ""
		// Prefer allow_always, then allow_once, then any "allow" kind, then first.
		for _, o := range p.Options {
			if o.OptionID == "allow_always" {
				optionID = o.OptionID
			}
		}
		if optionID == "" {
			for _, o := range p.Options {
				if o.OptionID == "allow_once" {
					optionID = o.OptionID
				}
			}
		}
		if optionID == "" {
			for _, o := range p.Options {
				if strings.Contains(o.Kind, "allow") {
					optionID = o.OptionID
					break
				}
			}
		}
		if optionID == "" && len(p.Options) > 0 {
			optionID = p.Options[0].OptionID
		}
		c.respond(m.ID, map[string]any{"outcome": map[string]any{"outcome": "selected", "optionId": optionID}})
	default:
		// fs/* and terminal/* requests: we declined these capabilities, so
		// answer with an empty result rather than leaving kiro hanging.
		c.respond(m.ID, map[string]any{})
	}
}

func (c *ACPConn) handleNotification(m rpcMsg) {
	switch m.Method {
	case "session/update", "_kiro.dev/session/update":
		var p struct {
			SessionID string          `json:"sessionId"`
			Update    json.RawMessage `json:"update"`
		}
		if json.Unmarshal(m.Params, &p) != nil {
			return
		}
		var u struct {
			SessionUpdate string `json:"sessionUpdate"`
		}
		_ = json.Unmarshal(p.Update, &u)
		c.mu.Lock()
		cb := c.sessions[p.SessionID]
		c.mu.Unlock()
		if cb != nil {
			cb(Update{Method: m.Method, Kind: u.SessionUpdate, Raw: p.Update})
		}
	case "_kiro.dev/metadata":
		var p struct {
			SessionID string `json:"sessionId"`
			SessionMetadata
		}
		if json.Unmarshal(m.Params, &p) != nil || p.SessionID == "" {
			return
		}
		c.mu.Lock()
		c.metadata[p.SessionID] = p.SessionMetadata
		c.mu.Unlock()
	}
}

func (c *ACPConn) respond(id json.RawMessage, result any) {
	b, _ := json.Marshal(result)
	_ = c.writeRaw(rpcMsg{JSONRPC: "2.0", ID: id, Result: b})
}

func (c *ACPConn) writeRaw(m rpcMsg) error {
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	c.mu.Lock()
	closed := c.closed
	c.mu.Unlock()
	if closed {
		return errors.New("acp connection closed")
	}
	if _, err := c.stdin.Write(append(b, '\n')); err != nil {
		return err
	}
	return nil
}

// call sends a JSON-RPC request and waits for its response.
func (c *ACPConn) call(ctx context.Context, method string, params any) (json.RawMessage, error) {
	id := c.nextID.Add(1)
	pb, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	ch := make(chan rpcMsg, 1)
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil, fmt.Errorf("acp connection closed: %v", c.exitErr)
	}
	c.pending[id] = ch
	c.mu.Unlock()

	idb, _ := json.Marshal(id)
	if err := c.writeRaw(rpcMsg{JSONRPC: "2.0", ID: idb, Method: method, Params: pb}); err != nil {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return nil, err
	}
	select {
	case <-ctx.Done():
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return nil, ctx.Err()
	case m, ok := <-ch:
		if !ok {
			return nil, fmt.Errorf("acp connection closed: %v", c.exitErr)
		}
		if m.Error != nil {
			return nil, m.Error
		}
		return m.Result, nil
	}
}

// NewSession creates a new ACP session with the given cwd and MCP servers.
func (c *ACPConn) NewSession(ctx context.Context, cwd string, mcpServers []map[string]any) (*Session, error) {
	if mcpServers == nil {
		mcpServers = []map[string]any{}
	}
	res, err := c.call(ctx, "session/new", map[string]any{"cwd": cwd, "mcpServers": mcpServers})
	if err != nil {
		return nil, err
	}
	var s struct {
		SessionID string `json:"sessionId"`
		Models    struct {
			CurrentModelID  string `json:"currentModelId"`
			AvailableModels []struct {
				ModelID string `json:"modelId"`
			} `json:"availableModels"`
		} `json:"models"`
	}
	if err := json.Unmarshal(res, &s); err != nil {
		return nil, err
	}
	sess := &Session{conn: c, id: s.SessionID, currentModel: s.Models.CurrentModelID}
	for _, m := range s.Models.AvailableModels {
		sess.availableModels = append(sess.availableModels, m.ModelID)
	}
	return sess, nil
}

// Close terminates the kiro-cli process.
func (c *ACPConn) Close() error {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil
	}
	c.mu.Unlock()
	_ = c.stdin.Close()
	if c.cmd.Process != nil {
		_ = c.cmd.Process.Kill()
	}
	select {
	case <-c.done:
	case <-time.After(6 * time.Second):
	}
	return nil
}

// Done is closed when the process exits.
func (c *ACPConn) Done() <-chan struct{} { return c.done }

// RecentStderr returns the tail of kiro-cli stderr.
func (c *ACPConn) RecentStderr() string { return strings.TrimSpace(c.stderr.String()) }

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

// IsNoSeatError reports whether a login/turn failed because the user has no Kiro
// seat (kiro-cli: "No profiles available ... not granted you access to Kiro").
func IsNoSeatError(err error) bool {
	return err != nil && strings.Contains(err.Error(), "No profiles available")
}
