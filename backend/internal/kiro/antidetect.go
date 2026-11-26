package kiro

import (
	"sync"
	"time"
)

// Per-account machine/fingerprint distinctness note: kiro-cli already generates
// a distinct telemetry client id per isolated HOME (stored in its per-account
// state db), so each pooled account presents a distinct "machine" identity
// upstream with no action here. (A `settings telemetryClientId` override exists
// but is a separate legacy field that does NOT replace that state id, so it is
// not used.) What this file adds is the request-pacing controls below.

// rateLimiter is a per-account token bucket for the soft request-rate cap. A
// zero value is disabled. It is a SOFT limit: peek() reports whether a token is
// available (used to deprioritise an account when placing new sessions), while
// take() always succeeds but drains a token — callers never hard-fail on an
// empty bucket, they just prefer accounts that still have tokens.
type rateLimiter struct {
	mu     sync.Mutex
	rate   float64 // tokens added per second
	burst  float64 // bucket capacity
	tokens float64
	last   time.Time
}

// configure sets the bucket to perMin requests/minute with a one-minute burst.
func (r *rateLimiter) configure(perMin int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if perMin <= 0 {
		r.rate = 0
		return
	}
	r.rate = float64(perMin) / 60.0
	r.burst = float64(perMin)
	r.tokens = r.burst
	r.last = time.Now()
}

func (r *rateLimiter) enabled() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.rate > 0
}

// refillLocked adds tokens for elapsed time; caller holds r.mu.
func (r *rateLimiter) refillLocked(now time.Time) {
	if r.last.IsZero() {
		r.last = now
		return
	}
	r.tokens += now.Sub(r.last).Seconds() * r.rate
	if r.tokens > r.burst {
		r.tokens = r.burst
	}
	r.last = now
}

// peek reports whether at least one token is available (true when disabled).
func (r *rateLimiter) peek() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.rate == 0 {
		return true
	}
	r.refillLocked(time.Now())
	return r.tokens >= 1
}

// take drains one token (floored at zero); a no-op when disabled.
func (r *rateLimiter) take() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.rate == 0 {
		return
	}
	r.refillLocked(time.Now())
	if r.tokens >= 1 {
		r.tokens--
	} else {
		r.tokens = 0
	}
}
