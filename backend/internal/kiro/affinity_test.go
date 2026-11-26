package kiro

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"reflect"
	"strings"
	"testing"
	"time"
)

type fakeAccts struct {
	ids       []string
	custom    map[string]bool
	endpoints map[string][2]string // id -> {startURL, region}
}

func (f *fakeAccts) EnabledIDs() []string { return f.ids }
func (f *fakeAccts) Enabled(id string) bool {
	for _, x := range f.ids {
		if x == id {
			return true
		}
	}
	return false
}
func (f *fakeAccts) Username(id string) string        { return id }
func (f *fakeAccts) Password(string) (string, error)  { return "", nil }
func (f *fakeAccts) SetPassword(string, string) error { return nil }
func (f *fakeAccts) MarkLogin(string)                 {}
func (f *fakeAccts) AutoLogin(string) bool            { return true }
func (f *fakeAccts) Disable(string)                   {}
func (f *fakeAccts) Custom(id string) bool            { return f.custom[id] }
func (f *fakeAccts) Endpoint(id string) (string, string) {
	e := f.endpoints[id]
	return e[0], e[1]
}

// testPool builds a pool whose accounts "connect" instantly (no kiro-cli).
func testPool(t *testing.T, slots int, ids ...string) *Pool {
	t.Helper()
	p := NewPool(PoolConfig{MaxWorkersPerAccount: slots, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}, &fakeAccts{ids: ids}, nil, nil)
	p.SetAffinity(NewAffinity(time.Hour, 0))
	p.connectFn = func(context.Context, *Worker) (*ACPConn, error) { return nil, nil }
	return p
}

func mustAcquire(t *testing.T, p *Pool, key string) *Lease {
	t.Helper()
	l, err := p.AcquireFor(context.Background(), key)
	if err != nil {
		t.Fatalf("acquire %q: %v", key, err)
	}
	return l
}

func TestCustomAccountLoginIsDeviceFlowOnly(t *testing.T) {
	p := NewPool(PoolConfig{Logger: slog.New(slog.NewTextHandler(io.Discard, nil))},
		&fakeAccts{ids: []string{"c"}, custom: map[string]bool{"c": true}}, nil, nil)
	// Headless force-login must refuse a custom account (no managed password).
	err := p.Login(context.Background(), "c")
	if err == nil || !strings.Contains(err.Error(), "device-flow") {
		t.Fatalf("Login(custom) err = %v, want a device-flow directive error", err)
	}
}

func TestEndpointFallsBackToPoolDefault(t *testing.T) {
	cfg := PoolConfig{StartURL: "https://default.awsapps.com/start", Region: "us-east-1", Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
	p := NewPool(cfg, &fakeAccts{
		ids:       []string{"managed", "c"},
		custom:    map[string]bool{"c": true},
		endpoints: map[string][2]string{"c": {"https://acme.awsapps.com/start", "eu-west-1"}},
	}, nil, nil)

	if su, rg := p.endpoint("managed"); su != cfg.StartURL || rg != cfg.Region {
		t.Fatalf("managed endpoint = %q/%q, want pool default", su, rg)
	}
	if su, rg := p.endpoint("c"); su != "https://acme.awsapps.com/start" || rg != "eu-west-1" {
		t.Fatalf("custom endpoint = %q/%q, want account's own", su, rg)
	}
}

func TestAffinityStickyHit(t *testing.T) {
	p := testPool(t, 4, "a", "b", "c")
	first := mustAcquire(t, p, "sess-1")
	if first.Affinity() != AffinityNew {
		t.Fatalf("first outcome = %q, want new", first.Affinity())
	}
	acct := first.Account()
	first.Release()
	// Make other accounts look idle and the pinned one busier: affinity must
	// still win while the pinned account has a free slot.
	busy := mustAcquire(t, p, "") // occupies some account
	_ = busy
	for i := 0; i < 5; i++ {
		l := mustAcquire(t, p, "sess-1")
		if l.Account() != acct || l.Affinity() != AffinityHit {
			t.Fatalf("turn %d: got %s/%s, want %s/hit", i, l.Account(), l.Affinity(), acct)
		}
		l.Release()
	}
}

func TestAffinityRepinWhenPinnedCoolingDown(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	l := mustAcquire(t, p, "sess-1")
	pinned := l.Account()
	l.Release()

	p.worker(pinned).mu.Lock()
	p.worker(pinned).cooldownUntil = time.Now().Add(time.Minute)
	p.worker(pinned).mu.Unlock()

	l2 := mustAcquire(t, p, "sess-1")
	if l2.Account() == pinned {
		t.Fatalf("served by cooling account %s", pinned)
	}
	if l2.Affinity() != AffinityRepin || l2.PreviousAccount() != pinned {
		t.Fatalf("outcome = %s prev=%s, want repin prev=%s", l2.Affinity(), l2.PreviousAccount(), pinned)
	}
	l2.Release()
	// The session now sticks to the new account even after the cooldown ends.
	p.worker(pinned).mu.Lock()
	p.worker(pinned).cooldownUntil = time.Time{}
	p.worker(pinned).mu.Unlock()
	l3 := mustAcquire(t, p, "sess-1")
	if l3.Account() != l2.Account() || l3.Affinity() != AffinityHit {
		t.Fatalf("after re-pin got %s/%s, want %s/hit", l3.Account(), l3.Affinity(), l2.Account())
	}
}

func TestAffinityRepinWhenPinnedFull(t *testing.T) {
	p := testPool(t, 1, "a", "b")
	l := mustAcquire(t, p, "sess-1") // holds the only slot on its account
	l2 := mustAcquire(t, p, "sess-1")
	if l2.Account() == l.Account() || l2.Affinity() != AffinityRepin {
		t.Fatalf("got %s/%s while %s full", l2.Account(), l2.Affinity(), l.Account())
	}
}

func TestAffinityRepinWhenPinnedNotReady(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	l := mustAcquire(t, p, "sess-1")
	bad := l.Account()
	l.Release()
	p.connectFn = func(_ context.Context, w *Worker) (*ACPConn, error) {
		if w.id == bad {
			return nil, errors.New("login failed")
		}
		return nil, nil
	}
	l2 := mustAcquire(t, p, "sess-1")
	if l2.Account() == bad || l2.Affinity() != AffinityRepin {
		t.Fatalf("got %s/%s, want other account re-pinned", l2.Account(), l2.Affinity())
	}
	if p.InFlight(bad) != 0 {
		t.Fatalf("failed account kept its slot")
	}
}

func TestAffinityRepinWhenPinnedDisabled(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	p.affinity.Pin("sess-1", "gone")
	l := mustAcquire(t, p, "sess-1")
	if l.Affinity() != AffinityRepin || l.PreviousAccount() != "gone" {
		t.Fatalf("got %s prev=%s", l.Affinity(), l.PreviousAccount())
	}
}

func TestLeastLoadedChoice(t *testing.T) {
	p := testPool(t, 4, "a", "b", "c")
	// Load a with 2 sessions and b with 1 (no affinity).
	for _, id := range []string{"a", "a", "b"} {
		p.worker(id).sem <- struct{}{}
	}
	for i := 0; i < 3; i++ { // rotation must not override load
		l := mustAcquire(t, p, "")
		if l.Account() != "c" {
			t.Fatalf("round %d: picked %s, want least-loaded c", i, l.Account())
		}
		l.Release()
	}
	// A new session lands on the least-loaded account too.
	l := mustAcquire(t, p, "new-sess")
	if l.Account() != "c" || l.Affinity() != AffinityNew {
		t.Fatalf("new session -> %s/%s, want c/new", l.Account(), l.Affinity())
	}
}

func TestNewSessionsSpreadByPinCount(t *testing.T) {
	p := testPool(t, 4, "a", "b", "c")
	seen := map[string]int{}
	for _, k := range []string{"s1", "s2", "s3", "s4", "s5", "s6"} {
		l := mustAcquire(t, p, k)
		seen[l.Account()]++
		l.Release()
	}
	for _, id := range []string{"a", "b", "c"} {
		if seen[id] != 2 {
			t.Fatalf("pins per account = %v, want 2 each", seen)
		}
	}
}

func TestAllCoolingDownFails(t *testing.T) {
	p := testPool(t, 4, "a")
	p.worker("a").cooldownUntil = time.Now().Add(time.Minute)
	if _, err := p.AcquireFor(context.Background(), "x"); err == nil {
		t.Fatal("expected error when every account is cooling down")
	}
}

func TestRankAccounts(t *testing.T) {
	loads := []acctLoad{
		{ID: "a", InFlight: 1, Capacity: 4},
		{ID: "b", InFlight: 0, Capacity: 4, Unhealthy: true},
		{ID: "c", InFlight: 4, Capacity: 4},
		{ID: "d", InFlight: 0, Capacity: 4, Cooling: true},
		{ID: "e", InFlight: 1, Capacity: 4, Pinned: 3},
		{ID: "f", InFlight: 3, Capacity: 4},
	}
	got := rankAccounts(loads, "f", 0)
	want := []string{"f", "a", "e", "b", "c"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("rank = %v, want %v", got, want)
	}
	// A cooling pinned account is not preferred (and not listed).
	got = rankAccounts(loads, "d", 0)
	if got[0] == "d" || len(got) != 5 {
		t.Fatalf("cooling pinned account ranked: %v", got)
	}
}

func TestAffinityTTL(t *testing.T) {
	a := NewAffinity(time.Minute, 0)
	now := time.Now()
	a.now = func() time.Time { return now }
	a.Pin("k", "a")
	if a.Pinned("a") != 1 {
		t.Fatal("pin count")
	}
	now = now.Add(2 * time.Minute)
	if _, ok := a.Get("k"); ok {
		t.Fatal("expired pin returned")
	}
	if a.Pinned("a") != 0 {
		t.Fatal("expired pin still counted")
	}
	a.Restore("old", "a", now.Add(-time.Hour)) // already expired: ignored
	if a.Len() != 0 {
		t.Fatal("expired restore kept")
	}
	a.Pin("k", "a")
	a.Pin("k", "b") // move
	if a.Pinned("a") != 0 || a.Pinned("b") != 1 {
		t.Fatalf("counts after move: a=%d b=%d", a.Pinned("a"), a.Pinned("b"))
	}
}

type fakeOwn struct {
	owned map[string]bool
	multi bool
}

func (f fakeOwn) OwnsAccount(id string) bool { return f.owned[id] }
func (f fakeOwn) Multi() bool                { return f.multi }

func TestAcquireOnlyUsesOwnedAccounts(t *testing.T) {
	p := testPool(t, 4, "a", "b", "c")
	p.SetOwnership(fakeOwn{owned: map[string]bool{"b": true}, multi: true})
	for i := 0; i < 8; i++ {
		l := mustAcquire(t, p, "")
		if l.Account() != "b" {
			t.Fatalf("served by %s, want owned account b", l.Account())
		}
		l.Release()
	}
	// A session also lands only on the owned account.
	l := mustAcquire(t, p, "sess-x")
	if l.Account() != "b" {
		t.Fatalf("session served by %s, want b", l.Account())
	}
	l.Release()
}

func TestAcquireFailsWhenOwnsNoAccounts(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	p.SetOwnership(fakeOwn{owned: map[string]bool{}, multi: true})
	if _, err := p.AcquireFor(context.Background(), "s"); err == nil {
		t.Fatal("expected error when replica owns no accounts")
	}
}

func TestHandoffGraceBlocksNewlyGained(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	own := fakeOwn{owned: map[string]bool{"a": true}, multi: true}
	p.SetOwnership(own)
	p.rebalance() // first pass: "a" owned since startup -> ready
	if !p.ownedReady("a") {
		t.Fatal("startup-owned account should be ready")
	}
	// Simulate gaining "b" on a later membership change.
	own.owned["b"] = true
	p.rebalance()
	if p.ownedReady("b") {
		t.Fatal("account gained on membership change should be within handoff grace")
	}
}

func TestReapIdleClosesIdleWorkers(t *testing.T) {
	p := testPool(t, 4, "a", "b")
	// "a" has been idle for a while with a (fake) live connection and no
	// in-flight sessions; "b" is in-flight so must be kept.
	wa := p.worker("a")
	wa.mu.Lock()
	wa.conn = &ACPConn{done: make(chan struct{}), closed: true}
	wa.lastUsed = time.Now().Add(-time.Hour)
	wa.mu.Unlock()

	wb := p.worker("b")
	wb.sem <- struct{}{} // one in-flight
	wb.mu.Lock()
	wb.conn = &ACPConn{done: make(chan struct{}), closed: true}
	wb.lastUsed = time.Now().Add(-time.Hour)
	wb.mu.Unlock()

	p.reapIdle(30 * time.Minute)

	wa.mu.Lock()
	aConn := wa.conn
	wa.mu.Unlock()
	if aConn != nil {
		t.Fatal("idle worker a was not reaped")
	}
	wb.mu.Lock()
	bConn := wb.conn
	wb.mu.Unlock()
	if bConn == nil {
		t.Fatal("in-flight worker b was reaped")
	}
}

func TestReapIdleKeepsRecentlyUsed(t *testing.T) {
	p := testPool(t, 4, "a")
	wa := p.worker("a")
	wa.mu.Lock()
	wa.conn = &ACPConn{done: make(chan struct{}), closed: true}
	wa.lastUsed = time.Now() // just used
	wa.mu.Unlock()
	p.reapIdle(time.Minute)
	wa.mu.Lock()
	defer wa.mu.Unlock()
	if wa.conn == nil {
		t.Fatal("recently-used worker was reaped")
	}
}

func TestAffinityCap(t *testing.T) {
	a := NewAffinity(time.Hour, 2)
	base := time.Now()
	a.Restore("k1", "a", base.Add(-3*time.Minute))
	a.Restore("k2", "a", base.Add(-2*time.Minute))
	a.Restore("k3", "b", base.Add(-1*time.Minute))
	if a.Len() != 2 {
		t.Fatalf("len = %d, want 2", a.Len())
	}
	if _, ok := a.Get("k1"); ok {
		t.Fatal("oldest pin not evicted")
	}
}

// TestAffinityCapDescRestore mirrors the real startup path: persisted pins are
// restored newest-first (pgLivePins ORDER BY last_seen DESC). Cap eviction must
// still drop the oldest pin.
func TestAffinityCapDescRestore(t *testing.T) {
	a := NewAffinity(time.Hour, 2)
	base := time.Now()
	a.Restore("k3", "b", base.Add(-1*time.Minute)) // newest first
	a.Restore("k2", "a", base.Add(-2*time.Minute))
	a.Restore("k1", "a", base.Add(-3*time.Minute)) // oldest last
	if a.Len() != 2 {
		t.Fatalf("len = %d, want 2", a.Len())
	}
	if _, ok := a.Get("k1"); ok {
		t.Fatal("oldest pin (k1) not evicted")
	}
	if _, ok := a.Get("k3"); !ok {
		t.Fatal("newest pin (k3) was wrongly evicted")
	}
}
