// Package cluster tracks live replica membership and decides, via rendezvous
// (highest-random-weight) hashing over the live member set, which replica owns a
// given account or client session.
//
// It is the coordination layer for running the proxy with more than one pod.
// Each account's kiro-cli process keeps an isolated credential HOME that only
// one replica may drive at a time, so accounts are sharded: every account is
// owned by exactly one live replica (the HRW winner), which is the only one that
// logs it in and serves requests on it. Client sessions are likewise mapped to
// an owning replica so every turn of a conversation lands on the same warm
// process; a request that arrives on another replica is forwarded to the owner
// (see internal/server). Rendezvous hashing moves only ~1/N of keys when a
// replica joins or leaves, minimising churn.
//
// Membership lives in a Redis sorted set (score = last-heartbeat unix time);
// stale members expire. The live set is cached in an atomic snapshot and
// refreshed on the heartbeat tick, so the routing hot path never touches Redis.
//
// With no Redis configured — or a single live member — the cluster degrades to
// a single node that owns everything, so single-replica behaviour is identical
// to a non-clustered build.
package cluster

import (
	"context"
	"hash/fnv"
	"log/slog"
	"net"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/redis/rueidis/rueidiscompat"
)

const membersKey = "acp:members"

// Cluster is the replica-membership + ownership view.
type Cluster struct {
	self     string
	cmd      rueidiscompat.Cmdable // nil => single-node
	log      *slog.Logger
	ttl      time.Duration // a member older than this is considered dead
	interval time.Duration // heartbeat / refresh period

	members  atomicMembers
	onChange func([]string)

	attachOnce sync.Once
	attached   chan struct{} // closed when Redis is attached (membership is authoritative)
}

// NewSingle builds a single-node cluster that owns everything (no Redis).
func NewSingle(self string) *Cluster {
	if self == "" {
		self = "local"
	}
	c := &Cluster{self: self, log: slog.Default(), ttl: 15 * time.Second, interval: 5 * time.Second, attached: make(chan struct{})}
	c.members.store([]string{self})
	return c
}

// Attach upgrades a single-node cluster to a Redis-backed one and starts its
// membership loop. Used when Redis was unavailable at startup and connects
// later. Safe to call once.
func (c *Cluster) Attach(ctx context.Context, cmd rueidiscompat.Cmdable) {
	c.attachOnce.Do(func() {
		c.cmd = cmd
		c.log.Info("cluster: redis attached; enabling multi-replica membership", "self", c.self)
		c.beat(ctx) // read initial membership before signalling ready
		close(c.attached)
		go c.loop(ctx)
	})
}

// WaitAttached blocks until Redis is attached (membership is authoritative) or
// the deadline passes. Used to hold back account warm-up until each account is
// known to be owned by exactly one replica.
func (c *Cluster) WaitAttached(ctx context.Context, d time.Duration) {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-c.attached:
	case <-ctx.Done():
	case <-t.C:
		c.log.Warn("cluster: timed out waiting for redis; proceeding (may double-warm until membership settles)")
	}
}

// New builds a Redis-backed cluster. self is this replica's forward address
// (host:port reachable by peers, e.g. the pod IP and port).
func New(self string, cmd rueidiscompat.Cmdable, log *slog.Logger) *Cluster {
	if log == nil {
		log = slog.Default()
	}
	c := &Cluster{self: self, cmd: cmd, log: log, ttl: 15 * time.Second, interval: 5 * time.Second}
	c.members.store([]string{self})
	return c
}

// Self returns this replica's forward address (stable pod DNS name:port).
func (c *Cluster) Self() string { return c.self }

// SelfID returns this replica's short pod id (e.g. "acp-proxy-0") for display.
func (c *Cluster) SelfID() string { return PodID(c.self) }

// PodID extracts the short, stable pod id from a member address. The member
// address is a StatefulSet pod's DNS name (pod.headless.ns.svc...:port), whose
// first label is the pod name; that is stable across restarts, so account
// ownership keyed on it does not move when a pod is merely rescheduled.
func PodID(addr string) string {
	if h, _, err := net.SplitHostPort(addr); err == nil {
		addr = h
	}
	if i := strings.IndexByte(addr, '.'); i >= 0 {
		return addr[:i]
	}
	return addr
}

// Members returns the current live member addresses (sorted).
func (c *Cluster) Members() []string { return c.members.load() }

// Multi reports whether more than one replica is live.
func (c *Cluster) Multi() bool { return len(c.members.load()) > 1 }

// OnChange registers a callback invoked (with the new member list) whenever the
// live membership set changes. Used to rebalance account ownership.
func (c *Cluster) OnChange(fn func([]string)) { c.onChange = fn }

// Start begins the heartbeat + membership-refresh loop until ctx is done. It is
// a no-op for a single-node cluster.
func (c *Cluster) Start(ctx context.Context) {
	if c.cmd == nil {
		return
	}
	go c.loop(ctx)
}

func (c *Cluster) loop(ctx context.Context) {
	t := time.NewTicker(c.interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			dctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			_ = c.cmd.ZRem(dctx, membersKey, c.self).Err() // best-effort deregister
			cancel()
			return
		case <-t.C:
			c.beat(ctx)
		}
	}
}

// beat registers this replica, prunes dead ones, and refreshes the snapshot.
// On a Redis error it keeps the last-known membership (fail-safe: a transient
// Redis blip must not reshuffle ownership).
func (c *Cluster) beat(ctx context.Context) {
	now := time.Now().Unix()
	bctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if err := c.cmd.ZAdd(bctx, membersKey, rueidiscompat.Z{Member: c.self, Score: float64(now)}).Err(); err != nil {
		c.log.Warn("cluster: heartbeat failed; keeping last membership", "err", err)
		return
	}
	cutoff := now - int64(c.ttl/time.Second)
	_ = c.cmd.ZRemRangeByScore(bctx, membersKey, "-inf", "("+strconv.FormatInt(cutoff, 10)).Err()
	addrs, err := c.cmd.ZRangeByScore(bctx, membersKey, rueidiscompat.ZRangeBy{
		Min: strconv.FormatInt(cutoff, 10), Max: "+inf",
	}).Result()
	if err != nil {
		c.log.Warn("cluster: member read failed; keeping last membership", "err", err)
		return
	}
	if len(addrs) == 0 {
		addrs = []string{c.self}
	}
	sort.Strings(addrs)
	c.setMembers(addrs)
}

func (c *Cluster) setMembers(addrs []string) {
	prev := c.members.load()
	if reflect.DeepEqual(prev, addrs) {
		return
	}
	c.members.store(addrs)
	c.log.Info("cluster: membership changed", "members", addrs)
	if c.onChange != nil {
		c.onChange(addrs)
	}
}

// ownerOf returns the HRW-winning member for a routing key.
func (c *Cluster) ownerOf(key string) string {
	members := c.members.load()
	if len(members) == 1 {
		return members[0]
	}
	best, bestH := "", uint64(0)
	for _, m := range members {
		h := weight(m, key)
		if best == "" || h > bestH || (h == bestH && m < best) {
			best, bestH = m, h
		}
	}
	return best
}

// OwnerOfAccount returns the address of the replica that owns an account.
func (c *Cluster) OwnerOfAccount(id string) string { return c.ownerOf("acct\x00" + id) }

// OwnsAccount reports whether this replica owns an account.
func (c *Cluster) OwnsAccount(id string) bool { return c.OwnerOfAccount(id) == c.self }

// IsLeader reports whether this replica is the single cluster leader (the HRW
// owner of a fixed sentinel key). Membership-driven and self-healing: when the
// leader leaves, the next-best member becomes leader. A single-node cluster owns
// everything, so it is always the leader.
func (c *Cluster) IsLeader() bool { return c.ownerOf("\x00leader") == c.self }

// OwnerOfSession returns the address of the replica that owns a client session.
func (c *Cluster) OwnerOfSession(key string) string { return c.ownerOf("sess\x00" + key) }

// OwnsSession reports whether this replica owns a client session.
func (c *Cluster) OwnsSession(key string) bool { return c.OwnerOfSession(key) == c.self }

// weight is the rendezvous hash of (member, key): a stable, well-distributed
// 64-bit score. The per-key and per-member FNV hashes are combined and run
// through a splitmix64 finalizer so the result is uniform even for short,
// similar member strings (plain FNV of member+key clusters badly).
func weight(member, key string) uint64 {
	return mix64(hash64(key)*0x9E3779B97F4A7C15 ^ hash64(member))
}

func hash64(s string) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(s))
	return h.Sum64()
}

func mix64(x uint64) uint64 {
	x ^= x >> 30
	x *= 0xbf58476d1ce4e5b9
	x ^= x >> 27
	x *= 0x94d049bb133111eb
	x ^= x >> 31
	return x
}
