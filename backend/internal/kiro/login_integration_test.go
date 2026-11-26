package kiro

import (
	"context"
	"os"
	"testing"
	"time"
)

// TestLoginIntegration runs a real device-flow login with browser approval.
// Enabled only when KP_IT_USER, KP_IT_PASSWORD_FILE and KP_IT_START_URL are set.
func TestLoginIntegration(t *testing.T) {
	user, pwFile, startURL := os.Getenv("KP_IT_USER"), os.Getenv("KP_IT_PASSWORD_FILE"), os.Getenv("KP_IT_START_URL")
	if user == "" || pwFile == "" || startURL == "" {
		t.Skip("integration test disabled")
	}
	pw, err := os.ReadFile(pwFile)
	if err != nil {
		t.Fatal(err)
	}
	h, err := NewHome("kiro-cli", os.Getenv("KP_IT_DATA"), "it")
	if err != nil {
		t.Fatal(err)
	}
	approve := BrowserApprover("/usr/bin/chromium", Credentials{Username: user, Password: string(trim(pw)),
		SetPassword: func(np string) error { return os.WriteFile(pwFile, []byte(np), 0o600) }})
	l := h.StartLogin(context.Background(), startURL, "us-east-1", 5*time.Minute, approve)
	<-l.Done()
	st := l.Status()
	t.Logf("status: state=%s code=%s autoErr=%q err=%q", st.State, st.Code, st.AutoError, st.Error)
	if st.State != LoginSucceeded {
		t.Fatal("login failed")
	}
	id, err := h.WhoAmI(context.Background())
	t.Logf("whoami: %+v err=%v", id, err)
}

func trim(b []byte) []byte {
	for len(b) > 0 && (b[len(b)-1] == '\n' || b[len(b)-1] == '\r') {
		b = b[:len(b)-1]
	}
	return b
}
