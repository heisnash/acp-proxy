package kiro

import (
	"testing"
	"time"
)

func TestRateLimiterSoftCap(t *testing.T) {
	var r rateLimiter
	if !r.peek() {
		t.Fatal("zero-value (disabled) limiter must always allow")
	}
	r.configure(60) // 60/min => 1 token/sec, burst 60
	if !r.enabled() || !r.peek() {
		t.Fatal("fresh bucket should allow")
	}
	for i := 0; i < 60; i++ {
		r.take()
	}
	if r.peek() {
		t.Fatal("drained bucket should report over-cap (peek false)")
	}
	r.take() // take on an empty bucket must not panic or go negative
	r.mu.Lock()
	if r.tokens < 0 {
		t.Fatalf("tokens went negative: %v", r.tokens)
	}
	// Simulate 10s elapsed → ~10 tokens refilled.
	r.last = time.Now().Add(-10 * time.Second)
	r.mu.Unlock()
	if !r.peek() {
		t.Fatal("bucket should refill over time")
	}
}

func TestRankPrefersUnderRateLimit(t *testing.T) {
	loads := []acctLoad{
		{ID: "hot", RateLimited: true, Capacity: 4},
		{ID: "cool", RateLimited: false, Capacity: 4},
	}
	got := rankAccounts(loads, "", 0)
	if len(got) != 2 || got[0] != "cool" {
		t.Fatalf("under-cap account should rank first, got %v", got)
	}
}
