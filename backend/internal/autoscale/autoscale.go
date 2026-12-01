// Package autoscale sizes the StatefulSet to the number of kiro accounts.
//
// The desired replica count is purely a function of how many enabled accounts
// the pool holds:
//
//	desired = clamp(ceil(accounts / AccountsPerPod), MinReplicas, MaxReplicas)
//
// so each replica owns at most ~AccountsPerPod accounts (default 20) and there
// are never fewer than MinReplicas (default 2). Accounts are spread across the
// replicas by the cluster's rendezvous (HRW) hashing, which already balances
// ownership — adding a replica moves only ~1/N of the accounts to it.
//
// Exactly one replica acts (the cluster leader), and it writes spec.replicas on
// the StatefulSet through the in-cluster Kubernetes API (see k8s.go). Scale-up
// is applied after a short stabilization window; scale-down is opt-in and uses a
// much longer window, because removing a replica reshards accounts (every custom
// / device-flow account that changes owner needs a human re-login) and orphans
// that pod's EBS volume. Nothing request-derived is involved; this only reads the
// account count and writes one integer.
package autoscale

import (
	"context"
	"log/slog"
	"time"
)

// Scaler holds a StatefulSet's replica count in step with the account count.
// Build it with New and drive it with Run (production) or Tick (tests).
type Scaler struct {
	opt    Options
	client StatefulSetScaler
	log    *slog.Logger

	// pending is the scale decision currently waiting out its stabilization
	// window; zero value means "no change pending".
	pending decision
	now     func() time.Time // injectable clock for tests
}

type decision struct {
	target int       // desired replica count being debounced (0 = none)
	since  time.Time // when this target was first observed
}

// Options configures a Scaler. Count and Leader are required; the time windows
// and bounds fall back to the documented defaults when zero.
type Options struct {
	// Count returns the number of enabled accounts the fleet serves. It is read
	// on the leader, whose store holds every account (config, idc-sync and the
	// shared managed store all reconcile onto each pod).
	Count func() int
	// Leader reports whether this replica is the one that may change the replica
	// count. Only the leader patches, so N replicas do not fight.
	Leader func() bool

	AccountsPerPod int // max accounts per replica (default 20)
	MinReplicas    int // never scale below this (default 2)
	MaxReplicas    int // never scale above this (default 20; a hard safety cap)

	Interval         time.Duration // how often to evaluate (default 30s)
	ScaleUpStable    time.Duration // over-capacity must persist this long before scaling up (default 60s)
	ScaleDownEnabled bool          // allow shrinking (default false: scaling down reshards + re-logins)
	ScaleDownStable  time.Duration // under-capacity must persist this long before scaling down (default 30m)
}

func (o *Options) applyDefaults() {
	if o.AccountsPerPod <= 0 {
		o.AccountsPerPod = 20
	}
	if o.MinReplicas <= 0 {
		o.MinReplicas = 2
	}
	if o.MaxReplicas <= 0 {
		o.MaxReplicas = 20
	}
	if o.MaxReplicas < o.MinReplicas {
		o.MaxReplicas = o.MinReplicas
	}
	if o.Interval <= 0 {
		o.Interval = 30 * time.Second
	}
	if o.ScaleUpStable < 0 {
		o.ScaleUpStable = 0
	}
	if o.ScaleUpStable == 0 {
		o.ScaleUpStable = 60 * time.Second
	}
	if o.ScaleDownStable <= 0 {
		o.ScaleDownStable = 30 * time.Minute
	}
}

// StatefulSetScaler reads and writes a StatefulSet's replica count.
type StatefulSetScaler interface {
	Replicas(ctx context.Context) (int, error)
	SetReplicas(ctx context.Context, n int) error
}

// New builds a Scaler. It panics if Count or Leader is nil (a programming error).
func New(opt Options, client StatefulSetScaler, log *slog.Logger) *Scaler {
	if opt.Count == nil || opt.Leader == nil {
		panic("autoscale: Count and Leader are required")
	}
	opt.applyDefaults()
	if log == nil {
		log = slog.Default()
	}
	return &Scaler{opt: opt, client: client, log: log, now: time.Now}
}

// Desired is the replica count for a given account count:
// clamp(ceil(accounts/perPod), min, max).
func Desired(accounts, perPod, min, max int) int {
	if perPod < 1 {
		perPod = 1
	}
	if max > 0 && max < min { // misconfiguration: min is the hard floor
		max = min
	}
	n := (accounts + perPod - 1) / perPod // ceil division (accounts >= 0)
	if n < min {
		n = min
	}
	if max > 0 && n > max {
		n = max
	}
	return n
}

// Run evaluates on Options.Interval until ctx is cancelled. It returns at once;
// the loop runs in the caller's goroutine, so call it with `go`.
func (s *Scaler) Run(ctx context.Context) {
	s.log.Info("autoscale: enabled",
		"accountsPerPod", s.opt.AccountsPerPod, "minReplicas", s.opt.MinReplicas,
		"maxReplicas", s.opt.MaxReplicas, "scaleDown", s.opt.ScaleDownEnabled)
	t := time.NewTicker(s.opt.Interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Tick(ctx)
		}
	}
}

// Tick performs one evaluation. Exported for tests; Run calls it on a timer.
func (s *Scaler) Tick(ctx context.Context) {
	if !s.opt.Leader() {
		// Not the leader (or lost leadership): drop any pending decision so a
		// new leader starts its stabilization window fresh.
		s.pending = decision{}
		return
	}
	cur, err := s.client.Replicas(ctx)
	if err != nil {
		s.log.Warn("autoscale: read replicas failed", "err", err)
		return
	}
	accounts := s.opt.Count()
	target := Desired(accounts, s.opt.AccountsPerPod, s.opt.MinReplicas, s.opt.MaxReplicas)

	if target == cur {
		s.pending = decision{}
		return
	}

	up := target > cur
	if !up && !s.opt.ScaleDownEnabled {
		// Would shrink, but scale-down is off. Log once per distinct target.
		if s.pending.target != target {
			s.log.Info("autoscale: scale-down suppressed (scaleDown disabled)",
				"accounts", accounts, "current", cur, "target", target)
			s.pending = decision{target: target, since: s.now()}
		}
		return
	}

	window := s.opt.ScaleUpStable
	if !up {
		window = s.opt.ScaleDownStable
	}
	now := s.now()
	// Restart the window whenever the target moves (demand is still changing).
	if s.pending.target != target {
		s.pending = decision{target: target, since: now}
		s.log.Info("autoscale: change pending",
			"accounts", accounts, "current", cur, "target", target,
			"direction", direction(up), "stabilizeFor", window.String())
		return
	}
	if now.Sub(s.pending.since) < window {
		return
	}
	if err := s.client.SetReplicas(ctx, target); err != nil {
		s.log.Error("autoscale: set replicas failed", "target", target, "err", err)
		return // keep pending; retry next tick
	}
	s.log.Info("autoscale: scaled",
		"accounts", accounts, "from", cur, "to", target, "direction", direction(up))
	s.pending = decision{}
}

func direction(up bool) string {
	if up {
		return "up"
	}
	return "down"
}
