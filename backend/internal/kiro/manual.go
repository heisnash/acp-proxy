package kiro

import (
	"context"
	"errors"
	"sync"
	"time"
)

// ManualLogin is a human-approved device-flow login: the proxy starts the flow
// and surfaces the verification URL + code, and a human signs in to the Identity
// Center portal to approve it. Unlike the headless path, a real interactive
// sign-in also provisions the user's Kiro (CodeWhisperer) profile on first use —
// which the automated OAuth approval does not — so a freshly-created account
// becomes fully usable.
type ManualLogin struct {
	login     *Login
	cancel    context.CancelFunc
	username  string
	otp       string
	started   time.Time
	finalized bool
	mu        sync.Mutex
}

// ManualStatus is a snapshot for the admin UI.
type ManualStatus struct {
	State    string `json:"state"` // starting | waiting_approval | succeeded | failed
	URL      string `json:"url,omitempty"`
	Code     string `json:"code,omitempty"`
	Username string `json:"username,omitempty"`
	OTP      string `json:"otp,omitempty"` // one-time password to sign in with
	Error    string `json:"error,omitempty"`
}

// StartManualLogin begins a human-approved device-flow login for an account. It
// resets the account to a one-time password (creating/provisioning the IdC user
// and group membership if needed), starts the device flow WITHOUT the headless
// approver, and returns the verification URL, code and OTP for a human to use.
func (p *Pool) StartManualLogin(ctx context.Context, id string) (ManualStatus, error) {
	w := p.worker(id)
	h, err := w.home()
	if err != nil {
		return ManualStatus{}, err
	}
	username := p.accts.Username(id)
	if username == "" {
		return ManualStatus{}, errors.New("unknown account")
	}

	// Custom accounts belong to the user's own Identity Center: there is no
	// managed password to reset and no OTP; the user signs in with their own
	// credentials and approves the device flow in their own portal.
	custom := p.accts.Custom(id)

	// For a managed account, reset to a one-time password so the human has
	// credentials to sign in with; this also provisions the IdC user + group
	// membership when missing. Skipped for custom accounts.
	var otp string
	if !custom && p.reset != nil {
		otp, err = p.reset.EnsureUser(ctx, username)
		if err != nil {
			return ManualStatus{}, err
		}
		if err := p.accts.SetPassword(id, otp); err != nil {
			return ManualStatus{}, err
		}
	}

	// Drop any live process and clear a cooldown so this account can serve again.
	w.close()
	w.mu.Lock()
	w.cooldownUntil = time.Time{}
	w.mu.Unlock()

	// Cancel a previous manual login for this account.
	p.manualMu.Lock()
	if prev := p.manual[id]; prev != nil && prev.cancel != nil {
		prev.cancel()
	}
	lctx, cancel := context.WithTimeout(context.Background(), p.cfg.LoginTimeout+2*time.Minute)
	// No approver → the login waits for a human to approve in the browser.
	// Custom accounts use their own Identity Center endpoint.
	startURL, region := p.endpoint(id)
	l := h.StartLogin(lctx, startURL, region, p.cfg.LoginTimeout, nil)
	ml := &ManualLogin{login: l, cancel: cancel, username: username, otp: otp, started: time.Now()}
	p.manual[id] = ml
	p.manualMu.Unlock()

	// Finalize when the human approves: persist the profile and mark logged in.
	go func() {
		<-l.Done()
		if l.Status().State == LoginSucceeded {
			p.accts.MarkLogin(id)
			w.persistProfile(context.Background())
			if !w.seated(context.Background()) {
				w.markNoSeat(p.cfg.HealthInterval)
				p.log.Warn("manual login ok but account has no Kiro seat", "account", username)
			} else {
				w.setHealth(func(s *Health) { s.LoggedIn, s.Fails, s.LastError, s.NeedsRelogin = true, 0, "", false })
				w.clearCooldown()
				p.log.Info("manual login succeeded", "account", username)
			}
		}
		cancel()
		// Drop the finished login after a grace period so the UI can still show
		// its final state, then it stops leaking memory for the life of the pod.
		p.forgetManualLater(id, ml, 10*time.Minute)
	}()

	// Wait briefly for the verification URL + code to appear.
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		st := l.Status()
		if st.URL != "" && st.Code != "" {
			break
		}
		if st.State == LoginFailed {
			break
		}
		time.Sleep(300 * time.Millisecond)
	}
	return p.ManualLoginStatus(id), nil
}

// forgetManualLater removes a finished manual login from the pool after d,
// unless it has already been replaced by a newer login for the same account.
func (p *Pool) forgetManualLater(id string, ml *ManualLogin, d time.Duration) {
	time.AfterFunc(d, func() {
		p.manualMu.Lock()
		if p.manual[id] == ml {
			delete(p.manual, id)
		}
		p.manualMu.Unlock()
	})
}

// ManualLoginStatus returns the current manual-login snapshot for an account.
func (p *Pool) ManualLoginStatus(id string) ManualStatus {
	p.manualMu.Lock()
	ml := p.manual[id]
	p.manualMu.Unlock()
	if ml == nil {
		return ManualStatus{State: "none"}
	}
	st := ml.login.Status()
	state := string(st.State)
	if st.State == LoginStarting && st.URL != "" {
		state = string(LoginWaiting)
	}
	return ManualStatus{
		State:    state,
		URL:      st.URL,
		Code:     st.Code,
		Username: ml.username,
		OTP:      ml.otp,
		Error:    st.Error,
	}
}
