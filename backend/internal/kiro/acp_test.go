package kiro

import (
	"encoding/json"
	"errors"
	"fmt"
	"testing"
)

func TestIsProfileArnError(t *testing.T) {
	// The real failure surfaces as a JSON-RPC -32603 with the message embedded
	// in the error Data, matching what kiro-cli returns on the live playground.
	rpc := &RPCError{
		Code:    -32603,
		Message: "Internal error",
		Data:    json.RawMessage(`"Encountered an error in the response stream: profileArn is required for this request. (request_id: abc-123)"`),
	}
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"nil", nil, false},
		{"rpc -32603 profileArn", rpc, true},
		{"wrapped rpc", fmt.Errorf("new session: %w", rpc), true},
		{"plain string", errors.New("profileArn is required for this request"), true},
		{"case insensitive", errors.New("PROFILEARN IS REQUIRED"), true},
		{"unrelated rpc", &RPCError{Code: -32000, Message: "model not found"}, false},
		{"unrelated error", errors.New("request timed out"), false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := IsProfileArnError(c.err); got != c.want {
				t.Fatalf("IsProfileArnError(%v) = %v, want %v", c.err, got, c.want)
			}
		})
	}
}

func TestIsNoSeatError(t *testing.T) {
	if !IsNoSeatError(errors.New("kiro-cli login: exit status 1: ...\nerror: No profiles available. Your administrator has not granted you access to Kiro.")) {
		t.Fatal("expected no-seat error to match")
	}
	if IsNoSeatError(errors.New("identity center rejected the stored password")) || IsNoSeatError(nil) {
		t.Fatal("unexpected match")
	}
}

func TestIdentityHasProfile(t *testing.T) {
	seated := Identity{LoggedIn: true, Raw: "{\"accountType\":\"IamIdentityCenter\"}\n\nProfile:\nKiroProfile-us-east-1\narn:aws:codewhisperer:us-east-1:123456789012:profile/KCA4XP9PAVHW\n"}
	if !seated.HasProfile() {
		t.Fatal("seated account should have a profile")
	}
	if (Identity{LoggedIn: true, Raw: "Logged in with IAM Identity Center (https://d-1234567890.awsapps.com/start)\n"}).HasProfile() {
		t.Fatal("seatless account must not report a profile")
	}
}
