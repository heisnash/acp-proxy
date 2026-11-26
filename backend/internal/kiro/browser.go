package kiro

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/chromedp/chromedp"
)

// Credentials supplies the IdC sign-in secrets for browser approval.
type Credentials struct {
	Username string
	Password string
	// SetPassword persists a new password chosen when the portal forces a
	// change (after a one-time password reset). It is called BEFORE the new
	// password is submitted so a crash cannot lose it.
	SetPassword func(newPassword string) error
}

// BrowserApprover returns an Approver that signs in to the IAM Identity
// Center portal with headless Chromium and approves the device code:
// username → password → (set new password) → "Confirm and continue" →
// "Allow access". It never touches kiro-cli itself.
func BrowserApprover(browser string, creds Credentials) Approver {
	return func(ctx context.Context, verificationURL, code string) error {
		if creds.Password == "" {
			return errors.New("no password stored; approve manually or reset the password")
		}
		profile, err := os.MkdirTemp("", "kp-chrome-*")
		if err != nil {
			return err
		}
		defer func() { _ = os.RemoveAll(profile) }()
		opts := append(chromedp.DefaultExecAllocatorOptions[:],
			chromedp.ExecPath(browser), chromedp.UserDataDir(profile),
			chromedp.Flag("headless", true), chromedp.NoSandbox, chromedp.DisableGPU,
			chromedp.Flag("disable-dev-shm-usage", true),
		)
		actx, cancelA := chromedp.NewExecAllocator(ctx, opts...)
		defer cancelA()
		bctx, cancelB := chromedp.NewContext(actx)
		defer cancelB()
		bctx, cancelT := context.WithTimeout(bctx, 4*time.Minute)
		defer cancelT()

		if err := chromedp.Do(bctx, chromedp.Navigate(verificationURL)); err != nil {
			return fmt.Errorf("open verification url: %w", err)
		}
		return drivePortal(bctx, creds, code)
	}
}

// pageState is what the classifier script reports about the current page.
type pageState struct {
	Text      string   `json:"text"`
	TextInput bool     `json:"textInput"`
	Passwords int      `json:"passwords"`
	Buttons   []string `json:"buttons"`
}

// classify tags the visible inputs/buttons with data-kp attributes so Go can
// address them with stable selectors, and returns a summary of the page.
const classify = `(() => {
  const vis = e => e.offsetParent !== null && !e.disabled;
  document.querySelectorAll('[data-kp]').forEach(e => e.removeAttribute('data-kp'));
  const txt = [...document.querySelectorAll('input[type=text],input[type=email],input:not([type])')].filter(vis);
  if (txt[0]) txt[0].setAttribute('data-kp', 'user');
  const pws = [...document.querySelectorAll('input[type=password]')].filter(vis);
  pws.forEach((e, i) => e.setAttribute('data-kp', 'pw' + i));
  const btns = [...document.querySelectorAll('button,input[type=submit],a[role=button]')].filter(vis);
  const names = btns.map((b, i) => { b.setAttribute('data-kp-b', String(i)); return (b.innerText || b.value || '').trim(); });
  return {text: (document.body ? document.body.innerText : '').slice(0, 2000), textInput: !!txt[0], passwords: pws.length, buttons: names};
})()`

func drivePortal(ctx context.Context, creds Credentials, code string) error {
	var last string
	repeats := 0
	for {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("browser approval timed out at page: %.120q", last)
		}
		_ = chromedp.Do(ctx, chromedp.Sleep(1500*time.Millisecond))
		st, err := chromedp.Run(ctx, chromedp.Evaluate[pageState](classify))
		if err != nil {
			continue // navigation in progress
		}
		low := strings.ToLower(st.Text)
		sig := fmt.Sprintf("%d|%v|%v|%.200s", st.Passwords, st.TextInput, st.Buttons, st.Text)
		if sig == last {
			if repeats++; repeats > 12 {
				return fmt.Errorf("browser approval stuck at page: %.200q", st.Text)
			}
			continue
		}
		last, repeats = sig, 0

		switch {
		case strings.Contains(low, "request approved") || strings.Contains(low, "you can close this window") || strings.Contains(low, "access allowed"):
			return nil
		case strings.Contains(low, "incorrect username or password") || strings.Contains(low, "invalid username or password"):
			return errors.New("identity center rejected the stored password")
		case strings.Contains(low, "authenticator app") || strings.Contains(low, "register mfa") || strings.Contains(low, "mfa code") || strings.Contains(low, "verification code"):
			return errors.New("identity center asks for MFA; disable MFA or approve manually")
		case strings.Contains(low, "set new password") && st.Passwords >= 2:
			np, err := newPassword()
			if err != nil {
				return err
			}
			if creds.SetPassword != nil {
				if err := creds.SetPassword(np); err != nil {
					return fmt.Errorf("persist new password: %w", err)
				}
			}
			creds.Password = np
			if err := chromedp.Do(ctx,
				chromedp.SendKeys(chromedp.CSS(`[data-kp="pw0"]`), np),
				chromedp.SendKeys(chromedp.CSS(`[data-kp="pw1"]`), np),
			); err != nil {
				return err
			}
			if err := clickButton(ctx, st.Buttons, "set new password"); err != nil {
				return err
			}
		case st.Passwords == 1:
			if err := chromedp.Do(ctx, chromedp.SendKeys(chromedp.CSS(`[data-kp="pw0"]`), creds.Password)); err != nil {
				return err
			}
			if err := clickButton(ctx, st.Buttons, "sign in", "next", "continue"); err != nil {
				return err
			}
		case hasButton(st.Buttons, "confirm and continue"):
			if code != "" && !strings.Contains(st.Text, code) {
				return fmt.Errorf("portal shows a different device code than %s; refusing to approve", code)
			}
			if err := clickButton(ctx, st.Buttons, "confirm and continue"); err != nil {
				return err
			}
		case hasButton(st.Buttons, "allow access"), hasButton(st.Buttons, "allow"):
			if err := clickButton(ctx, st.Buttons, "allow access", "allow"); err != nil {
				return err
			}
		case st.TextInput && strings.Contains(low, "username"):
			if err := chromedp.Do(ctx, chromedp.SendKeys(chromedp.CSS(`[data-kp="user"]`), creds.Username)); err != nil {
				return err
			}
			if err := clickButton(ctx, st.Buttons, "next", "sign in", "continue"); err != nil {
				return err
			}
		}
	}
}

func hasButton(buttons []string, name string) bool {
	for _, b := range buttons {
		if strings.EqualFold(strings.TrimSpace(b), name) {
			return true
		}
	}
	return false
}

func clickButton(ctx context.Context, buttons []string, names ...string) error {
	for _, n := range names {
		for i, b := range buttons {
			if strings.EqualFold(strings.TrimSpace(b), n) {
				return chromedp.Do(ctx, chromedp.Click(chromedp.CSS(fmt.Sprintf(`[data-kp-b="%d"]`, i))))
			}
		}
	}
	return fmt.Errorf("button %q not found among %q", names[0], buttons)
}

// newPassword generates a password satisfying the IdC policy
// (8-64 chars, upper, lower, digit, symbol).
func newPassword() (string, error) {
	b := make([]byte, 15)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "Kp" + strings.NewReplacer("+", "x", "/", "y", "=", "").Replace(base64.StdEncoding.EncodeToString(b)) + "7!", nil
}
