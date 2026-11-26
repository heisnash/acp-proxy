package kiro

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"sync"
	"time"
)

// LoginState is the lifecycle of one device-flow login.
type LoginState string

// Login states.
const (
	LoginStarting  LoginState = "starting"
	LoginWaiting   LoginState = "waiting_approval" // URL+code ready; approve manually or automatically
	LoginApproving LoginState = "auto_approving"
	LoginSucceeded LoginState = "succeeded"
	LoginFailed    LoginState = "failed"
)

// LoginStatus is a snapshot of a login attempt, safe to serialize to the UI.
type LoginStatus struct {
	State       LoginState `json:"state"`
	Code        string     `json:"code,omitempty"`
	URL         string     `json:"url,omitempty"`
	AutoApprove bool       `json:"autoApprove"`
	AutoError   string     `json:"autoError,omitempty"`
	Error       string     `json:"error,omitempty"`
	StartedAt   time.Time  `json:"startedAt"`
	FinishedAt  time.Time  `json:"finishedAt,omitzero"`
}

// Login is a running `kiro-cli login --use-device-flow`.
type Login struct {
	mu     sync.Mutex
	st     LoginStatus
	cancel context.CancelFunc
	done   chan struct{}
}

var (
	reCode = regexp.MustCompile(`Code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})`)
	reURL  = regexp.MustCompile(`Open this URL:\s*(https://\S+)`)
)

// Approver completes the browser side of a device authorization.
type Approver func(ctx context.Context, verificationURL, code string) error

// StartLogin launches the IAM Identity Center device flow in the account's
// isolated HOME ("Use with Your Organization": start URL + region). When
// approve is non-nil it is run as soon as the verification URL is known;
// if it fails the login keeps waiting for manual approval until timeout.
func (h *Home) StartLogin(parent context.Context, startURL, region string, timeout time.Duration, approve Approver) *Login {
	ctx, cancel := context.WithTimeout(parent, timeout)
	l := &Login{st: LoginStatus{State: LoginStarting, StartedAt: time.Now().UTC(), AutoApprove: approve != nil}, cancel: cancel, done: make(chan struct{})}
	go func() {
		defer close(l.done)
		defer cancel()
		err := l.run(ctx, h, startURL, region, approve)
		l.mu.Lock()
		defer l.mu.Unlock()
		l.st.FinishedAt = time.Now().UTC()
		if err != nil {
			l.st.State, l.st.Error = LoginFailed, err.Error()
			return
		}
		l.st.State = LoginSucceeded
	}()
	return l
}

func (l *Login) run(ctx context.Context, h *Home, startURL, region string, approve Approver) error {
	// A stale or foreign session must not survive a (re)login.
	_ = h.Logout(ctx)

	cmd := h.Command(ctx, "login", "--identity-provider", startURL, "--region", region, "--use-device-flow")
	pr, pw := io.Pipe()
	cmd.Stdout, cmd.Stderr = pw, pw
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start kiro-cli login: %w", err)
	}
	var tail strings.Builder
	go func() {
		// kiro-cli redraws a spinner with \r; split on both \r and \n.
		sc := bufio.NewScanner(pr)
		sc.Split(scanCRLF)
		started := false
		for sc.Scan() {
			line := sc.Text()
			if strings.Contains(line, "Logging in") {
				continue
			}
			if tail.Len() < 4096 {
				tail.WriteString(line + "\n")
			}
			l.mu.Lock()
			if m := reCode.FindStringSubmatch(line); m != nil {
				l.st.Code = m[1]
			}
			if m := reURL.FindStringSubmatch(line); m != nil {
				l.st.URL = m[1]
			}
			ready := l.st.URL != "" && l.st.Code != "" && !started
			if ready {
				started = true
				l.st.State = LoginWaiting
			}
			url, code := l.st.URL, l.st.Code
			l.mu.Unlock()
			if ready && approve != nil {
				go l.autoApprove(ctx, approve, url, code)
			}
		}
	}()
	err := cmd.Wait()
	_ = pw.Close()
	if ctx.Err() != nil {
		return errors.New("login timed out or was cancelled before approval")
	}
	if err != nil {
		return fmt.Errorf("kiro-cli login: %w: %s", err, strings.TrimSpace(tail.String()))
	}
	id, err := h.WhoAmI(context.WithoutCancel(ctx))
	if err != nil {
		return fmt.Errorf("verify login: %w", err)
	}
	if !id.LoggedIn {
		return errors.New("kiro-cli login exited but whoami reports logged out")
	}
	return nil
}

func (l *Login) autoApprove(ctx context.Context, approve Approver, url, code string) {
	l.set(func(s *LoginStatus) { s.State = LoginApproving })
	err := approve(ctx, url, code)
	l.set(func(s *LoginStatus) {
		if s.State != LoginApproving {
			return
		}
		s.State = LoginWaiting
		if err != nil {
			s.AutoError = err.Error()
		}
	})
}

func (l *Login) set(fn func(*LoginStatus)) {
	l.mu.Lock()
	defer l.mu.Unlock()
	fn(&l.st)
}

// Status returns a snapshot.
func (l *Login) Status() LoginStatus {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.st
}

// Cancel aborts the login.
func (l *Login) Cancel() { l.cancel() }

// Done is closed when the login finished.
func (l *Login) Done() <-chan struct{} { return l.done }

func scanCRLF(data []byte, atEOF bool) (int, []byte, error) {
	for i, b := range data {
		if b == '\n' || b == '\r' {
			return i + 1, data[:i], nil
		}
	}
	if atEOF && len(data) > 0 {
		return len(data), data, nil
	}
	return 0, nil, nil
}
