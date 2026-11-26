package server

import (
	"net/http"
	"testing"
)

func TestHasStickyHeader(t *testing.T) {
	headers := []string{"X-Claude-Code-Session-Id", "X-Session-Id"}
	r, _ := http.NewRequest("POST", "/v1/messages", nil)
	if hasStickyHeader(r, headers) {
		t.Fatal("no header present should be false")
	}
	r.Header.Set("X-Session-Id", "abc")
	if !hasStickyHeader(r, headers) {
		t.Fatal("X-Session-Id present should be true")
	}
}

func TestIsForwarded(t *testing.T) {
	r, _ := http.NewRequest("POST", "/v1/messages", nil)
	if isForwarded(r) {
		t.Fatal("unforwarded request reported forwarded")
	}
	r.Header.Set(forwardedHeader, "1")
	if !isForwarded(r) {
		t.Fatal("forwarded request not detected")
	}
}
