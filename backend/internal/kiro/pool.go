package kiro

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"
)

// Accounts is the subset of the account store the pool needs.
type Accounts interface {
	EnabledIDs() []string      // enabled account ids
	Enabled(id string) bool    // O(1) check for the sticky-hit fast path
	Username(id string) string // username for logging
	Password(id string) (string, error)
	SetPassword(id, plain string) error
	MarkLogin(id string) // record a successful login time
	AutoLogin(id string) bool
	Disable(id string) // eject an unhealthy account from the pool
	// Custom reports whether the account signs in via a human-approved device
	// flow against its own Identity Center (no managed password / headless
	// login / password reset). On auth failure such an account is marked for
	// manual re-login rather than headlessly re-logged-in or ejected.
	Custom(id string) bool
	// Endpoint returns a custom account's own Identity Center start URL and
	// region; empty strings mean "use the pool's configured default".
	Endpoint(id string) (startURL, region string)
}

// Health is a point-in-time view of one account's pool status.
type Health struct {
	LoggedIn    bool      `json:"loggedIn"`
	Email       string    `json:"email,omitempty"`
	LastCheckAt time.Time `json:"lastCheckAt,omitzero"`
	LastError   string    `json:"lastError,omitempty"`
	Fails       int       `json:"fails"`
	CreditsUsed float64   `json:"creditsUsed"`
	TurnCount   int       `json:"turnCount"`
	Active      bool      `json:"active"`      // has a live ACP process
	CoolingDown bool      `json:"coolingDown"` // temporarily out of rotation (profile not ready)
	InFlight    int       `json:"inFlight"`    // sessions currently running
	Pinned      int       `json:"pinned"`      // live client sessions pinned here
	// NeedsRelogin is set for a custom account whose session has expired: it
	// cannot be re-logged-in headlessly, so the UI prompts the user to sign in
	// again via the device flow. Never counts toward ejection.
	NeedsRelogin bool `json:"needsRelogin"`
}

// Resetter resets an account's password when the stored one is rejected
// (optional; nil disables auto-reset-on-login).
type Resetter interface {
	// EnsureUser makes sure the IdC user exists and is in the subscription
	// group, then resets the password to a one-time password and returns it.
	EnsureUser(ctx context.Context, username string) (otp string, err error)
}

// PoolConfig configures the account pool.
type PoolConfig struct {
	Bin                  string
	DataDir              string
	Engine               string // v2 (default)
	StartURL             string
	Region               string
	Browser              string
	LoginTimeout         time.Duration
	MaxWorkersPerAccount int
	HealthInterval       time.Duration
	ReloginAfter         time.Duration
	EjectAfterFailures   int
	// WorkerIdleTimeout closes an account's kiro-cli process after it has had no
	// in-flight sessions for this long; the next request restarts it. 0 disables.
	WorkerIdleTimeout time.Duration
	// WarmConcurrency bounds how many accounts log in at once during Warm, so a
	// restart with many accounts does not spawn dozens of kiro-cli / Chromium
	// processes simultaneously. <= 0 defaults to 4.
	WarmConcurrency int
	// AccountRateLimit is a soft per-account cap in requests/minute (0 disables).
	AccountRateLimit int
	Logger           *slog.Logger
}

// Ownership decides which accounts this replica may drive. In a multi-replica
// deployment each account's kiro-cli process (and its isolated HOME) is owned by
// exactly one replica; this replica serves only the accounts it owns. A nil
// Ownership (single-node) owns everything, so behaviour is unchanged.
type Ownership interface {
	OwnsAccount(id string) bool
	Multi() bool
}

// handoffGrace is how long a newly-owned account waits before this replica
// starts its process, giving the previous owner time to close it (ownership
// moves on a membership change). Avoids two replicas briefly driving one HOME.
const handoffGrace = 8 * time.Second

// Pool manages one warm kiro-cli acp worker per account plus login/rotation.
type Pool struct {
	cfg    PoolConfig
	accts  Accounts
	reset  Resetter
	bridge *Bridge
	log    *slog.Logger

	mu       sync.Mutex
	workers  map[string]*Worker
	rr       int
	affinity *Affinity

	own                Ownership            // nil => owns everything (single node)
	ownMu              sync.Mutex           // guards ownedSince / firstRebalanceDone
	ownedSince         map[string]time.Time // account id -> when ownership was GAINED via a membership change
	firstRebalanceDone bool

	// connectFn replaces Worker.ensure in tests.
	connectFn func(ctx context.Context, w *Worker) (*ACPConn, error)

	manualMu sync.Mutex
	manual   map[string]*ManualLogin
}

// NewPool builds a pool.
func NewPool(cfg PoolConfig, accts Accounts, reset Resetter, bridge *Bridge) *Pool {
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	if cfg.MaxWorkersPerAccount <= 0 {
		cfg.MaxWorkersPerAccount = 4
	}
	if cfg.WarmConcurrency <= 0 {
		cfg.WarmConcurrency = 4
	}
	return &Pool{cfg: cfg, accts: accts, reset: reset, bridge: bridge, log: cfg.Logger, workers: map[string]*Worker{}, manual: map[string]*ManualLogin{}, ownedSince: map[string]time.Time{}}
}

// Bridge returns the MCP bridge.
func (p *Pool) Bridge() *Bridge { return p.bridge }

// SetOwnership installs the account-ownership view for multi-replica mode.
func (p *Pool) SetOwnership(o Ownership) { p.own = o }

// owns reports whether this replica may drive an account. Single-node (nil
// ownership) owns everything.
func (p *Pool) owns(id string) bool { return p.own == nil || p.own.OwnsAccount(id) }

// multi reports whether the pool is part of a multi-replica cluster.
func (p *Pool) multi() bool { return p.own != nil && p.own.Multi() }

// endpoint returns the Identity Center start URL and region to log an account in
// with: the account's own (custom accounts) or the pool's configured default.
func (p *Pool) endpoint(id string) (startURL, region string) {
	if su, rg := p.accts.Endpoint(id); su != "" {
		return su, rg
	}
	return p.cfg.StartURL, p.cfg.Region
}

// ownedReady reports whether an owned account may have its process started now.
// It is false only during the handoff grace just after ownership was GAINED from
// another replica on a membership change (so the previous owner can close its
// process first). Accounts owned since startup, or not yet tracked, are ready.
func (p *Pool) ownedReady(id string) bool {
	if !p.multi() {
		return true
	}
	p.ownMu.Lock()
	since, ok := p.ownedSince[id]
	p.ownMu.Unlock()
	if !ok {
		return true // not a membership-change gain
	}
	return time.Since(since) >= handoffGrace
}

// StartRebalanceLoop periodically reconciles owned accounts with the cluster:
// it records when ownership of an account begins (for the handoff grace) and
// closes the process of any account this replica no longer owns, so the new
// owner can take it over. No-op for a single-node pool.
func (p *Pool) StartRebalanceLoop(ctx context.Context) {
	if p.own == nil {
		return
	}
	go func() {
		t := time.NewTicker(5 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				p.rebalance()
			}
		}
	}()
}

// Rebalance reconciles ownership immediately (also wired to cluster membership
// changes).
func (p *Pool) Rebalance() { p.rebalance() }

func (p *Pool) rebalance() {
	if p.own == nil {
		return
	}
	now := time.Now()
	p.ownMu.Lock()
	first := !p.firstRebalanceDone
	for _, id := range p.accts.EnabledIDs() {
		if p.own.OwnsAccount(id) {
			if _, ok := p.ownedSince[id]; !ok {
				if first {
					// Owned at startup: no previous live owner to hand off from.
					p.ownedSince[id] = time.Time{} // zero => immediately ready
				} else {
					// Gained on a membership change: hold back for the grace so
					// the previous owner closes its process first.
					p.ownedSince[id] = now
				}
			}
		} else {
			delete(p.ownedSince, id)
		}
	}
	p.firstRebalanceDone = true
	p.ownMu.Unlock()

	// Close processes for accounts we no longer own.
	p.mu.Lock()
	var disowned []*Worker
	for id, w := range p.workers {
		if !p.own.OwnsAccount(id) && w.conn != nil {
			disowned = append(disowned, w)
		}
	}
	p.mu.Unlock()
	for _, w := range disowned {
		p.log.Info("rebalance: releasing account to new owner", "account", p.accts.Username(w.id))
		w.close()
	}
}

func (p *Pool) worker(id string) *Worker {
	p.mu.Lock()
	defer p.mu.Unlock()
	w := p.workers[id]
	if w == nil {
		w = &Worker{id: id, pool: p, sem: make(chan struct{}, p.cfg.MaxWorkersPerAccount)}
		w.rl.configure(p.cfg.AccountRateLimit)
		p.workers[id] = w
	}
	return w
}

// Acquire reserves a session slot on the least-loaded ready account, with no
// session affinity. See AcquireFor.
func (p *Pool) Acquire(ctx context.Context) (*Lease, error) { return p.AcquireFor(ctx, "") }

// AcquireFor reserves a session slot for the client session identified by key
// and returns a lease; the caller must Release it when the request finishes.
//
// Routing (strong client-session affinity):
//  1. If key is pinned to an enabled account that is not cooling down and has a
//     free slot, that account is used (AffinityHit).
//  2. Otherwise the remaining accounts are tried least-loaded first: healthy
//     before recently-failing, then fewest in-flight sessions, then fewest
//     pinned client sessions, then a rotating tie-break. Cooling-down accounts
//     are skipped entirely. Each candidate is logged in on demand; one that
//     cannot start is skipped.
//  3. The key is (re)pinned to whichever account served it (AffinityNew /
//     AffinityRepin), so a failover — e.g. the pinned account was cooled down
//     because its Kiro profile isn't ready — moves the whole session.
//
// An empty key just picks the least-loaded account and pins nothing.
func (p *Pool) AcquireFor(ctx context.Context, key string) (*Lease, error) {
	pinned := ""
	if key != "" && p.affinity != nil {
		pinned, _ = p.affinity.Get(key)
	}
	// Sticky-hit fast path: a pinned, enabled, not-cooling account with a free
	// slot serves the session without ranking the whole pool. This is the common
	// case for an active conversation and avoids the O(n) snapshot + sort below.
	if pinned != "" {
		if lease := p.tryStickyHit(ctx, key, pinned); lease != nil {
			return lease, nil
		}
	}

	ids := p.accts.EnabledIDs()
	if len(ids) == 0 {
		return nil, errors.New("no enabled accounts configured")
	}
	p.mu.Lock()
	rr := p.rr
	p.rr++
	p.mu.Unlock()

	loads := make([]acctLoad, 0, len(ids))
	for _, id := range ids {
		// Multi-replica: only rank accounts this replica owns and that are past
		// their handoff grace. Requests for sessions whose owner is elsewhere are
		// forwarded before reaching here (see internal/server).
		if !p.owns(id) || !p.ownedReady(id) {
			continue
		}
		w := p.worker(id)
		w.mu.Lock()
		l := acctLoad{
			ID:        id,
			Cooling:   time.Now().Before(w.cooldownUntil),
			Unhealthy: w.health.Fails > 0 || (w.health.LastError != "" && !w.health.LoggedIn),
			InFlight:  len(w.sem),
			Capacity:  cap(w.sem),
			// Over the soft per-account rate cap → deprioritised for new sessions
			// (existing pinned sessions still hit via the sticky-hit fast path).
			RateLimited: !w.rl.peek(),
		}
		w.mu.Unlock()
		if p.affinity != nil {
			l.Pinned = p.affinity.Pinned(id)
		}
		loads = append(loads, l)
	}

	var lastErr error
	for _, id := range rankAccounts(loads, pinned, rr) {
		w := p.worker(id)
		select {
		case w.sem <- struct{}{}:
		default:
			continue // account at capacity; try next
		}
		conn, err := p.connect(ctx, w)
		if err != nil {
			<-w.sem
			lastErr = fmt.Errorf("account %s: %w", p.accts.Username(id), err)
			p.log.Warn("acquire: account not ready", "account", p.accts.Username(id), "err", err)
			// No Kiro seat: stop paying a device-flow login on every request.
			// Take the account out of rotation until the next health check.
			if IsNoSeatError(err) {
				w.mu.Lock()
				w.cooldownUntil = time.Now().Add(p.cfg.HealthInterval)
				w.health.LastError = NoSeatMessage
				w.mu.Unlock()
			}
			continue
		}
		outcome := AffinityNone
		if key != "" {
			switch {
			case pinned == id:
				outcome = AffinityHit
			case pinned == "":
				outcome = AffinityNew
			default:
				outcome = AffinityRepin
				p.log.Info("session re-pinned", "from", p.accts.Username(pinned), "to", p.accts.Username(id))
			}
			if p.affinity != nil {
				p.affinity.Pin(key, id)
			}
		}
		w.touch()
		w.rl.take()
		return &Lease{worker: w, conn: conn, pool: p, affinity: outcome, prevAccount: pinned}, nil
	}
	if lastErr == nil {
		lastErr = errors.New("all accounts at capacity or cooling down")
	}
	return nil, lastErr
}

// tryStickyHit attempts to serve a session on its pinned account without
// ranking the whole pool. It returns a lease on success, or nil when the pinned
// account cannot take the session (disabled, cooling down, at capacity, or not
// ready) so the caller falls back to full ranking and re-pins.
func (p *Pool) tryStickyHit(ctx context.Context, key, pinned string) *Lease {
	if !p.accts.Enabled(pinned) || !p.owns(pinned) || !p.ownedReady(pinned) {
		return nil
	}
	w := p.worker(pinned)
	w.mu.Lock()
	cooling := time.Now().Before(w.cooldownUntil)
	w.mu.Unlock()
	if cooling {
		return nil
	}
	select {
	case w.sem <- struct{}{}:
	default:
		return nil // at capacity; fall back to ranking
	}
	conn, err := p.connect(ctx, w)
	if err != nil {
		<-w.sem
		if IsNoSeatError(err) {
			w.mu.Lock()
			w.cooldownUntil = time.Now().Add(p.cfg.HealthInterval)
			w.health.LastError = NoSeatMessage
			w.mu.Unlock()
		}
		p.log.Warn("sticky hit: pinned account not ready, re-ranking", "account", p.accts.Username(pinned), "err", err)
		return nil
	}
	if p.affinity != nil {
		p.affinity.Pin(key, pinned) // refresh TTL
	}
	w.touch()
	w.rl.take() // count the load; the sticky session is never blocked by the cap
	return &Lease{worker: w, conn: conn, pool: p, affinity: AffinityHit, prevAccount: pinned}
}

// acctLoad is the routing-relevant state of one account at acquire time.
type acctLoad struct {
	ID          string
	Cooling     bool // out of rotation (profile not ready)
	Unhealthy   bool // recent failures; tried after healthy accounts
	RateLimited bool // over the soft per-account rate cap; tried after under-cap accounts
	InFlight    int  // sessions currently running
	Capacity    int  // max concurrent sessions
	Pinned      int  // live client sessions pinned here
}

// rankAccounts returns the order in which accounts should be tried. The pinned
// account (if usable) comes first; the rest are least-loaded first. Cooling
// accounts are dropped; full accounts go last (they only succeed if a slot frees
// up between ranking and the slot attempt). rr rotates ties.
func rankAccounts(loads []acctLoad, pinned string, rr int) []string {
	n := len(loads)
	type ranked struct {
		acctLoad
		rot int
	}
	var head []string
	rest := make([]ranked, 0, n)
	for i, l := range loads {
		if l.Cooling {
			continue
		}
		if l.ID == pinned && l.InFlight < l.Capacity {
			head = append(head, l.ID)
			continue
		}
		rot := 0
		if n > 0 {
			rot = ((i-rr)%n + n) % n
		}
		rest = append(rest, ranked{l, rot})
	}
	sort.SliceStable(rest, func(a, b int) bool {
		x, y := rest[a], rest[b]
		xf, yf := x.InFlight >= x.Capacity, y.InFlight >= y.Capacity
		if xf != yf {
			return !xf
		}
		// Spread NEW sessions away from accounts over their soft rate cap, so no
		// single account looks unusually busy. This only orders fresh placement;
		// existing sticky sessions bypass ranking entirely (affinity preserved).
		if x.RateLimited != y.RateLimited {
			return !x.RateLimited
		}
		if x.Unhealthy != y.Unhealthy {
			return !x.Unhealthy
		}
		if x.InFlight != y.InFlight {
			return x.InFlight < y.InFlight
		}
		if x.Pinned != y.Pinned {
			return x.Pinned < y.Pinned
		}
		return x.rot < y.rot
	})
	out := head
	for _, r := range rest {
		out = append(out, r.ID)
	}
	return out
}

// connect returns a live ACP connection for w (overridable in tests).
func (p *Pool) connect(ctx context.Context, w *Worker) (*ACPConn, error) {
	if p.connectFn != nil {
		return p.connectFn(ctx, w)
	}
	return w.ensure(ctx)
}

// SetAffinity installs the session-affinity map used by AcquireFor.
func (p *Pool) SetAffinity(a *Affinity) { p.affinity = a }

// Affinity returns the session-affinity map (nil when not configured).
func (p *Pool) Affinity() *Affinity { return p.affinity }

// InFlight returns the number of sessions currently running on an account.
func (p *Pool) InFlight(id string) int { return len(p.worker(id).sem) }

// StartHealthLoop refreshes each account's token periodically (kiro-cli
// refreshes the access token on whoami) and re-logs-in accounts whose login is
// older than ReloginAfter. It returns immediately; the loop runs until ctx is
// cancelled.
func (p *Pool) StartHealthLoop(ctx context.Context) {
	if p.cfg.HealthInterval <= 0 {
		return
	}
	go func() {
		t := time.NewTicker(p.cfg.HealthInterval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				for _, id := range p.accts.EnabledIDs() {
					if !p.owns(id) {
						continue // only health-check accounts this replica owns
					}
					p.checkAccount(ctx, id)
				}
			}
		}
	}()
}

// StartIdleJanitor closes each account's warm kiro-cli process after it has had
// no in-flight sessions for WorkerIdleTimeout, reclaiming the process (and its
// ~hundreds of MB of model cache / memory). The next request restarts it. The
// account stays logged in, so the restart does not pay a device-flow login. It
// returns immediately; the loop runs until ctx is cancelled.
func (p *Pool) StartIdleJanitor(ctx context.Context) {
	idle := p.cfg.WorkerIdleTimeout
	if idle <= 0 {
		return
	}
	interval := idle / 2
	if interval < time.Minute {
		interval = time.Minute
	}
	go func() {
		t := time.NewTicker(interval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				p.reapIdle(idle)
			}
		}
	}()
}

// reapIdle closes workers whose process has been idle longer than idle.
func (p *Pool) reapIdle(idle time.Duration) {
	p.mu.Lock()
	workers := make([]*Worker, 0, len(p.workers))
	for _, w := range p.workers {
		workers = append(workers, w)
	}
	p.mu.Unlock()
	now := time.Now()
	for _, w := range workers {
		w.mu.Lock()
		idleFor := now.Sub(w.lastUsed)
		reap := w.conn != nil && len(w.sem) == 0 && !w.lastUsed.IsZero() && idleFor >= idle
		w.mu.Unlock()
		if reap {
			p.log.Info("idle janitor: closing idle kiro-cli process", "account", p.accts.Username(w.id), "idle", idleFor.Round(time.Second))
			w.close()
		}
	}
}

// Login forces a (re)login for one account, replacing any live connection.
func (p *Pool) Login(ctx context.Context, id string) error {
	if p.accts.Custom(id) {
		return errors.New("custom account: use device-flow sign-in (manual login), not headless login")
	}
	w := p.worker(id)
	w.close()
	err := w.login(ctx)
	if err == nil {
		w.setHealth(func(s *Health) { s.LoggedIn, s.Fails, s.LastError, s.LastCheckAt = true, 0, "", time.Now().UTC() })
	}
	return err
}

// CheckNow runs a health check for one account immediately.
func (p *Pool) CheckNow(ctx context.Context, id string) bool { return p.checkAccount(ctx, id) }

// Warm logs in every enabled auto-login account that is not already logged in,
// in the background, so the first real request does not pay a cold device-flow
// login (which is slower than one HTTP timeout). Safe to call repeatedly.
func (p *Pool) Warm(ctx context.Context) {
	// Dispatch in the background so this returns immediately (the caller starts
	// the HTTP server right after). The semaphore bounds concurrent logins so a
	// restart with many accounts does not start dozens of kiro-cli / Chromium
	// processes at once.
	go func() {
		sem := make(chan struct{}, p.cfg.WarmConcurrency)
		for _, id := range p.accts.EnabledIDs() {
			if !p.accts.AutoLogin(id) {
				continue
			}
			id := id
			select {
			case sem <- struct{}{}:
			case <-ctx.Done():
				return
			}
			go func() {
				defer func() { <-sem }()
				p.warmOne(ctx, id)
			}()
		}
	}()
}

// warmLogin logs an account in, retrying once on failure (a kiro-cli login can
// fail transiently — portal hiccup, slow device-flow approval). A "no Kiro seat"
// outcome is not retried (it is an expected waiting state, not a failure).
func (p *Pool) warmLogin(ctx context.Context, w *Worker, id string) error {
	var err error
	for attempt := 0; attempt < 2; attempt++ {
		lc, cancel := context.WithTimeout(context.WithoutCancel(ctx), p.cfg.LoginTimeout+2*time.Minute)
		err = w.login(lc)
		cancel()
		if err == nil {
			return nil
		}
		if IsNoSeatError(err) {
			return err
		}
		if attempt == 0 {
			p.log.Warn("warm login failed; retrying once", "account", p.accts.Username(id), "err", err)
		}
	}
	p.log.Warn("warm login failed after retry", "account", p.accts.Username(id), "err", err)
	return err
}

// warmOne logs in one account if it is not already logged in.
func (p *Pool) warmOne(ctx context.Context, id string) {
	if !p.owns(id) {
		return // another replica owns and warms this account
	}
	w := p.worker(id)
	h, err := w.home()
	if err != nil {
		return
	}
	if wi, err := h.WhoAmI(ctx); err == nil && wi.LoggedIn {
		if !wi.HasProfile() {
			w.markNoSeat(p.cfg.HealthInterval)
			p.log.Warn("warm: account has no Kiro seat", "account", p.accts.Username(id))
			return
		}
		w.setHealth(func(s *Health) { s.LoggedIn, s.Email = true, wi.Email })
		return
	}
	if err := p.warmLogin(ctx, w, id); err != nil {
		return
	}
	if !w.seated(ctx) {
		w.markNoSeat(p.cfg.HealthInterval)
		p.log.Warn("warm: account has no Kiro seat", "account", p.accts.Username(id))
		return
	}
	w.setHealth(func(s *Health) { s.LoggedIn, s.Fails, s.LastError = true, 0, "" })
	p.log.Info("warm login ok", "account", p.accts.Username(id))
}

// Forget drops the in-memory worker for an account and closes its connection.
func (p *Pool) Forget(id string) {
	p.mu.Lock()
	w := p.workers[id]
	delete(p.workers, id)
	p.mu.Unlock()
	if w != nil {
		w.close()
	}
}

// Close shuts down all workers.
func (p *Pool) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, w := range p.workers {
		w.close()
	}
}

// Lease is a reserved session slot on a worker.
type Lease struct {
	worker      *Worker
	conn        *ACPConn
	pool        *Pool
	done        bool
	affinity    string
	prevAccount string
}

// Affinity reports how session affinity routed this lease (AffinityHit, New,
// Repin, or None when the request carried no session key).
func (l *Lease) Affinity() string { return l.affinity }

// PreviousAccount is the account the session was pinned to before this lease
// ("" if it was not pinned).
func (l *Lease) PreviousAccount() string { return l.prevAccount }

// Conn returns the ACP connection to use.
func (l *Lease) Conn() *ACPConn { return l.conn }

// Account returns the account id backing the lease.
func (l *Lease) Account() string { return l.worker.id }

// Release returns the slot to the pool.
func (l *Lease) Release() {
	if l.done {
		return
	}
	l.done = true
	<-l.worker.sem
	l.worker.touch()
}

// Worker is one account's warm kiro-cli acp process.
type Worker struct {
	id   string
	pool *Pool
	sem  chan struct{}

	rl rateLimiter // soft per-account request-rate cap (disabled when unset)

	mu            sync.Mutex
	loginMu       sync.Mutex
	h             *Home
	conn          *ACPConn
	health        Health
	cooldownUntil time.Time
	lastUsed      time.Time
}

// touch records that the worker was just used, so the idle janitor does not
// close its process out from under an active conversation.
func (w *Worker) touch() {
	w.mu.Lock()
	w.lastUsed = time.Now()
	w.mu.Unlock()
}

// Cooldown takes an account out of rotation for d and recycles its process. Used
// when a turn fails because the account's Kiro profile is not ready yet (a
// freshly-provisioned user whose entitlement has not propagated), so requests
// fail over to a healthy account instead of hammering the not-ready one.
func (p *Pool) Cooldown(id string, d time.Duration) {
	w := p.worker(id)
	w.mu.Lock()
	w.cooldownUntil = time.Now().Add(d)
	w.health.LastError = "kiro profile not ready yet (provisioning propagating)"
	w.mu.Unlock()
	w.close()
	p.log.Warn("account cooled down (profile not ready)", "account", p.accts.Username(id), "for", d)
}

// Health returns a snapshot of one account's pool health.
func (p *Pool) Health(id string) Health {
	w := p.worker(id)
	w.mu.Lock()
	defer w.mu.Unlock()
	h := w.health
	h.Active = w.conn != nil
	h.CoolingDown = time.Now().Before(w.cooldownUntil)
	h.InFlight = len(w.sem)
	if p.affinity != nil {
		h.Pinned = p.affinity.Pinned(id)
	}
	return h
}

// AddUsage records credits consumed by one completed turn on an account.
func (p *Pool) AddUsage(id string, credits float64) {
	w := p.worker(id)
	w.mu.Lock()
	w.health.CreditsUsed += credits
	w.health.TurnCount++
	w.mu.Unlock()
}

// checkAccount runs one account's health check: whoami (which refreshes the
// token), re-login on logout, and ejection after too many failures. Returns
// true if the account is healthy afterwards.
func (p *Pool) checkAccount(ctx context.Context, id string) bool {
	w := p.worker(id)
	h, err := w.home()
	if err != nil {
		w.setHealth(func(s *Health) { s.LastCheckAt = time.Now().UTC(); s.LastError = err.Error() })
		return false
	}
	wi, err := h.WhoAmI(ctx)
	if err == nil && wi.LoggedIn {
		if !wi.HasProfile() {
			w.markNoSeat(p.cfg.HealthInterval)
			return false
		}
		w.setHealth(func(s *Health) {
			s.LoggedIn, s.Email, s.Fails, s.LastError, s.LastCheckAt = true, wi.Email, 0, "", time.Now().UTC()
			s.NeedsRelogin = false
		})
		w.clearCooldown()
		return true
	}
	// A custom account cannot be re-logged-in headlessly: mark it for manual
	// re-login (the console prompts the user) and never eject it.
	if p.accts.Custom(id) {
		w.close()
		w.setHealth(func(s *Health) {
			s.LoggedIn, s.NeedsRelogin, s.Fails, s.LastError, s.LastCheckAt = false, true, 0, ReloginMessage, time.Now().UTC()
		})
		p.log.Info("health: custom account signed out, awaiting re-login", "account", p.accts.Username(id))
		return false
	}
	// Logged out: try to recover. Close any stale warm process first: a logout
	// clears the persisted profile, so a process that survives the re-login
	// could keep serving tokens with no profileArn after its next token
	// refresh. The next Acquire starts a fresh process that re-persists it.
	p.log.Info("health: account logged out, re-login", "account", p.accts.Username(id))
	w.close()
	loginErr := w.login(ctx)
	if loginErr == nil {
		if !w.seated(ctx) {
			w.markNoSeat(p.cfg.HealthInterval)
			return false
		}
		w.setHealth(func(s *Health) { s.LoggedIn, s.Fails, s.LastError, s.LastCheckAt = true, 0, "", time.Now().UTC() })
		w.clearCooldown()
		return true
	}
	// No Kiro seat yet ("No profiles available"): the account is waiting for an
	// admin to add an individual seat, not broken. Keep it out of rotation but
	// never count it toward ejection, so adding the seat later is enough.
	if IsNoSeatError(loginErr) {
		w.setHealth(func(s *Health) {
			s.LoggedIn, s.Fails, s.LastCheckAt = false, 0, time.Now().UTC()
			s.LastError = NoSeatMessage
		})
		w.mu.Lock()
		w.cooldownUntil = time.Now().Add(p.cfg.HealthInterval)
		w.mu.Unlock()
		return false
	}
	fails := 0
	w.setHealth(func(s *Health) {
		s.LoggedIn = false
		s.Fails++
		s.LastError = loginErr.Error()
		s.LastCheckAt = time.Now().UTC()
		fails = s.Fails
	})
	p.log.Warn("health: re-login failed", "account", p.accts.Username(id), "fails", fails, "err", loginErr)
	if n := p.cfg.EjectAfterFailures; n > 0 && fails >= n {
		p.log.Warn("health: ejecting unhealthy account from pool", "account", p.accts.Username(id), "fails", fails)
		p.accts.Disable(id)
		w.close()
	}
	return false
}

func (w *Worker) setHealth(fn func(*Health)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	fn(&w.health)
}

func (w *Worker) home() (*Home, error) {
	w.mu.Lock()
	if w.h == nil {
		h, err := NewHome(w.pool.cfg.Bin, w.pool.cfg.DataDir, w.id)
		if err != nil {
			w.mu.Unlock()
			return nil, err
		}
		if err := h.WriteAgentFile(); err != nil {
			w.mu.Unlock()
			return nil, err
		}
		w.h = h
	}
	h := w.h
	w.mu.Unlock()
	return h, nil
}

// ensure guarantees the worker is logged in and has a live ACP connection.
func (w *Worker) ensure(ctx context.Context) (*ACPConn, error) {
	h, err := w.home()
	if err != nil {
		return nil, err
	}
	// Fast path: live connection.
	w.mu.Lock()
	conn := w.conn
	w.mu.Unlock()
	if conn != nil {
		select {
		case <-conn.Done():
			w.mu.Lock()
			if w.conn == conn {
				w.conn = nil
			}
			w.mu.Unlock()
		default:
			return conn, nil
		}
	}

	// Ensure logged in.
	wi, err := h.WhoAmI(ctx)
	if err != nil || !wi.LoggedIn {
		// A custom account cannot be re-logged-in headlessly (no managed
		// password, approval happens in the user's own portal). Flag it for
		// manual re-login so the console prompts the user, and fail this request.
		if w.pool.accts.Custom(w.id) {
			w.setHealth(func(s *Health) { s.LoggedIn, s.NeedsRelogin, s.LastError = false, true, ReloginMessage })
			return nil, errors.New(ReloginMessage)
		}
		if !w.pool.accts.AutoLogin(w.id) {
			return nil, errors.New("not logged in and auto-login disabled")
		}
		// Detach the device-flow login from the request context: a client (or
		// gateway) disconnect must not abort a login that takes longer than one
		// HTTP timeout. The login has its own LoginTimeout.
		loginCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), w.pool.cfg.LoginTimeout+2*time.Minute)
		defer cancel()
		if err := w.login(loginCtx); err != nil {
			return nil, err
		}
	}

	// Start a fresh ACP process under a background context so it outlives the
	// acquiring request; the pool owns its lifetime.
	c, err := h.StartACP(context.Background(), w.acpArgs()...)
	if err != nil {
		return nil, err
	}
	w.mu.Lock()
	w.conn = c
	w.health.LoggedIn = true
	w.mu.Unlock()
	return c, nil
}

// login runs the device flow with headless-browser approval, resetting the
// password through the Resetter if the stored one is missing or rejected.
// It is serialized per worker: a concurrent caller (e.g. Warm vs. a request)
// waits, then returns early if the first login already logged the account in,
// so two device flows never clobber one HOME.
func (w *Worker) login(ctx context.Context) (err error) {
	h, err := w.home()
	if err != nil {
		return err
	}
	w.loginMu.Lock()
	// On any successful login, persist the CodeWhisperer profile so every later
	// ACP session carries a profileArn. Runs after loginMu is released (defers
	// are LIFO) so it never blocks a concurrent login.
	defer func() {
		if err == nil {
			w.persistProfile(ctx)
		}
	}()
	defer w.loginMu.Unlock()
	if wi, err := h.WhoAmI(ctx); err == nil && wi.LoggedIn {
		return nil
	}
	username := w.pool.accts.Username(w.id)
	run := func() error {
		pw, _ := w.pool.accts.Password(w.id)
		creds := Credentials{
			Username:    username,
			Password:    pw,
			SetPassword: func(np string) error { return w.pool.accts.SetPassword(w.id, np) },
		}
		var approver Approver
		if w.pool.cfg.Browser != "" {
			approver = BrowserApprover(w.pool.cfg.Browser, creds)
		}
		l := h.StartLogin(ctx, w.pool.cfg.StartURL, w.pool.cfg.Region, w.pool.cfg.LoginTimeout, approver)
		<-l.Done()
		st := l.Status()
		if st.State != LoginSucceeded {
			if st.AutoError != "" {
				return fmt.Errorf("login %s: %s (auto-approve: %s)", username, st.Error, st.AutoError)
			}
			return fmt.Errorf("login %s: %s", username, st.Error)
		}
		w.pool.accts.MarkLogin(w.id)
		return nil
	}

	pw, _ := w.pool.accts.Password(w.id)
	if pw == "" {
		if w.pool.reset == nil {
			return errors.New("no stored password and no resetter configured")
		}
		otp, err := w.pool.reset.EnsureUser(ctx, username)
		if err != nil {
			return fmt.Errorf("provision %s: %w", username, err)
		}
		if err := w.pool.accts.SetPassword(w.id, otp); err != nil {
			return err
		}
	}
	err = run()
	// Only reset-and-retry when the stored password was actually REJECTED.
	// Retrying on any other failure (portal throttling, a stuck approval, MFA)
	// resets the password needlessly and, under load, hammers the IdC portal
	// into "try again later" — a self-inflicted outage.
	if err != nil && w.pool.reset != nil && isPasswordRejected(err) {
		w.pool.log.Info("stored password rejected, resetting and retrying once", "account", username)
		otp, rerr := w.pool.reset.EnsureUser(ctx, username)
		if rerr != nil {
			return fmt.Errorf("%v; reset also failed: %w", err, rerr)
		}
		if serr := w.pool.accts.SetPassword(w.id, otp); serr != nil {
			return serr
		}
		return run()
	}
	return err
}

// isPasswordRejected reports whether a login error means the stored password was
// wrong (the only case worth a reset), as opposed to throttling or an approval
// that got stuck on an error page.
func isPasswordRejected(err error) bool {
	s := strings.ToLower(err.Error())
	return strings.Contains(s, "rejected the stored password") ||
		strings.Contains(s, "incorrect username or password") ||
		strings.Contains(s, "invalid username or password")
}

// acpArgs builds the kiro-cli acp arguments shared by the warm process and the
// post-login profile warmup, so both run under the same agent and engine.
func (w *Worker) acpArgs() []string {
	args := []string{"--agent", AgentName, "--trust-all-tools"}
	if eng := w.pool.cfg.Engine; eng != "" {
		args = append(args, "--agent-engine", eng)
	}
	return args
}

// persistProfile forces kiro-cli to select and persist the account's
// CodeWhisperer profile using only the standard ACP interface: it runs one
// short-lived `kiro-cli acp` initialize handshake and closes it. kiro-cli
// resolves the single available profile while answering KAS's first token
// request during initialize and writes it to the account's
// `api.codewhisperer.profile` state, so every later session (on this or a fresh
// process) carries a profileArn. `kiro-cli whoami` does NOT persist the profile
// and `kiro-cli logout` clears it, so this must run after every (re)login.
// Best-effort: a failure is logged and left for the serving-path retry to heal.
func (w *Worker) persistProfile(ctx context.Context) {
	h, err := w.home()
	if err != nil {
		return
	}
	pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 90*time.Second)
	defer cancel()
	c, err := h.StartACP(pctx, w.acpArgs()...)
	if err != nil {
		w.pool.log.Warn("persist profile: acp initialize failed", "account", w.pool.accts.Username(w.id), "err", err)
		return
	}
	_ = c.Close()
}

// Recycle closes an account's live ACP process so the next Acquire starts a
// fresh one. The serving path calls this after a "profileArn is required" error
// so the replacement process re-selects and persists the profile on startup.
func (p *Pool) Recycle(id string) {
	p.worker(id).close()
}

func (w *Worker) close() {
	w.mu.Lock()
	c := w.conn
	w.conn = nil
	w.mu.Unlock()
	if c != nil {
		_ = c.Close()
	}
}

// clearCooldown puts an account back in rotation (e.g. once its seat is added).
func (w *Worker) clearCooldown() {
	w.mu.Lock()
	w.cooldownUntil = time.Time{}
	w.mu.Unlock()
}

// markNoSeat records that the account is signed in but has no Kiro seat, and
// takes it out of rotation for d without counting toward ejection.
func (w *Worker) markNoSeat(d time.Duration) {
	w.mu.Lock()
	w.cooldownUntil = time.Now().Add(d)
	w.health.LoggedIn = true
	w.health.Fails = 0
	w.health.LastError = NoSeatMessage
	w.health.LastCheckAt = time.Now().UTC()
	w.mu.Unlock()
}

// NoSeatMessage is the health error shown for an account without a Kiro seat.
const NoSeatMessage = "No profiles available: add an individual Kiro seat for this user"

// ReloginMessage is the health error shown for a custom account whose device-flow
// session has expired and must be signed in again by the user.
const ReloginMessage = "sign-in expired: re-login required"

// seated reports whether kiro-cli resolves a Kiro profile for this account
// (i.e. it has a seat). An inconclusive whoami counts as seated so a transient
// failure never takes a working account out of rotation.
func (w *Worker) seated(ctx context.Context) bool {
	h, err := w.home()
	if err != nil {
		return true
	}
	wi, err := h.WhoAmI(ctx)
	if err != nil || !wi.LoggedIn {
		return true
	}
	return wi.HasProfile()
}
