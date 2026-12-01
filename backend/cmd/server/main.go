// Command server runs the acp-proxy: an Anthropic-compatible HTTP API backed
// by a pool of kiro-cli ACP accounts, plus an admin console.
package main

import (
	"context"
	"flag"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"
	"time"

	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	cgredis "github.com/ti/common-go/dependencies/redis"

	"github.com/heisnash/acp-proxy/internal/acctdb"
	"github.com/heisnash/acp-proxy/internal/auth"
	"github.com/heisnash/acp-proxy/internal/autoscale"
	"github.com/heisnash/acp-proxy/internal/cluster"
	"github.com/heisnash/acp-proxy/internal/config"
	"github.com/heisnash/acp-proxy/internal/idc"
	"github.com/heisnash/acp-proxy/internal/kiro"
	"github.com/heisnash/acp-proxy/internal/reqlog"
	"github.com/heisnash/acp-proxy/internal/server"
	"github.com/heisnash/acp-proxy/internal/store"
)

func main() {
	cfgPath := flag.String("config", envOr("ACP_CONFIG", "configs/config.yaml"), "path to config file")
	flag.Parse()

	log := slog.New(slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)

	setMemoryLimit(log) // GOMEMLIMIT from the container memory limit, so the GC runs before an OOM kill

	cfg, err := config.Load(*cfgPath)
	if err != nil {
		log.Error("load config", "err", err)
		os.Exit(1)
	}

	st, err := store.Open(cfg.DataDir)
	if err != nil {
		log.Error("open store", "err", err)
		os.Exit(1)
	}
	seedAccounts(st, cfg, log)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Identity Center client (optional; needs AWS creds).
	var idcClient *idc.Client
	if cfg.IdentityCenter.IdentityStoreID != "" && cfg.IdentityCenter.InstanceArn != "" {
		awsCfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(cfg.IdentityCenter.Region))
		if err != nil {
			log.Warn("aws config load failed; account management disabled", "err", err)
		} else {
			idcClient = idc.New(awsCfg, idc.Options{
				Region:          cfg.IdentityCenter.Region,
				InstanceArn:     cfg.IdentityCenter.InstanceArn,
				IdentityStoreID: cfg.IdentityCenter.IdentityStoreID,
				Group:           cfg.IdentityCenter.Group,
				EmailDomain:     cfg.IdentityCenter.EmailDomain,
			})
		}
	}

	bridge, err := kiro.StartBridge()
	if err != nil {
		log.Error("start mcp bridge", "err", err)
		os.Exit(1)
	}
	defer bridge.Close()

	pool := kiro.NewPool(kiro.PoolConfig{
		Bin:                  cfg.Kiro.Bin,
		DataDir:              cfg.DataDir,
		Engine:               cfg.Kiro.Engine,
		StartURL:             cfg.IdentityCenter.StartURL,
		Region:               cfg.IdentityCenter.Region,
		Browser:              cfg.Login.Browser,
		LoginTimeout:         cfg.Login.Timeout,
		MaxWorkersPerAccount: cfg.Kiro.MaxWorkersPerAccount,
		HealthInterval:       cfg.Kiro.HealthInterval,
		ReloginAfter:         cfg.Kiro.ReloginAfter,
		EjectAfterFailures:   cfg.Kiro.EjectAfterFailures,
		WorkerIdleTimeout:    cfg.Kiro.WorkerIdleTimeout,
		AccountRateLimit:     cfg.Kiro.AccountRateLimit,
		Logger:               log,
	}, st, server.NewResetter(idcClient), bridge)
	pool.StartHealthLoop(ctx)
	pool.StartIdleJanitor(ctx) // close kiro-cli processes idle beyond workerIdleTimeout
	defer pool.Close()

	// Client-session affinity: every turn of one client session goes to the
	// same kiro account. In memory with a sliding TTL; persisted via the
	// request log (Postgres) when available and restored on (re)connect.
	affinity := kiro.NewAffinity(cfg.Kiro.SessionAffinityTTL, 0)
	pool.SetAffinity(affinity)
	go func() {
		t := time.NewTicker(10 * time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				affinity.Sweep()
			}
		}
	}()

	// Cluster membership for multi-replica mode. Needs this pod's address
	// (POD_IP from the downward API) and dependencies.redis. Without either it is
	// a single-node cluster that owns every account (identical to a non-clustered
	// build). Account ownership is sharded across replicas by rendezvous hashing;
	// a membership change rebalances ownership.
	self := clusterSelf(cfg)
	clus := cluster.NewSingle(self)
	pool.SetOwnership(clus)
	clus.OnChange(func([]string) { pool.Rebalance() })
	pool.StartRebalanceLoop(ctx)
	redisConfigured := cfg.Dependency("redis") != "" && self != ""
	if redisConfigured {
		go connectRedisCluster(ctx, clus, cfg.Dependency("redis"), log)
	} else {
		log.Info("cluster: single-node mode", "self", self)
	}

	// Account-count autoscaler (optional): the leader keeps spec.replicas at
	// ceil(enabledAccounts/accountsPerPod), clamped to [min,max]. Needs Redis
	// (so ownership shards across the replicas it creates) and RBAC to patch the
	// StatefulSet; without either it stays off and the chart's fixed replica
	// count is used.
	if cfg.Autoscale.Enabled {
		startAutoscaler(ctx, cfg, clus, st, log)
	}

	// Request log (Postgres via dependencies.db; optional). Disabled entirely when
	// logs.enabled=false; otherwise rows older than logs.retention are pruned.
	rlog := reqlog.New(reqlog.Options{
		DSN:       cfg.Dependency("db"),
		Retention: cfg.Logs.Retention,
		Disabled:  !cfg.LogsEnabled(),
		Logger:    log,
	})

	// OAuth (OIDC) authenticator for the admin console (optional). Enabled when
	// the dependencies.auth DSN is set — like dependencies.db / dependencies.redis.
	var authn *auth.Authenticator
	if authDSN := cfg.Dependency("auth"); authDSN != "" {
		cookieKey := os.Getenv("KP_SECRET_KEY")
		if cookieKey == "" {
			cookieKey = cfg.Admin.Token // fallback secret for cookie signing
		}
		a, err := auth.New(ctx, auth.Config{
			DSN:         authDSN,
			RedirectURL: cfg.Server.PublicBase() + "/auth/oidc/callback",
			RootPath:    cfg.Server.RootPath,
			CookieKey:   cookieKey,
			Secure:      strings.HasPrefix(cfg.Server.PublicURL, "https://"),
		})
		if err != nil {
			log.Error("oidc init failed", "err", err)
			os.Exit(1)
		}
		authn = a
		if a.Mode() == auth.ModeBasic {
			log.Info("console auth: basic (http basic auth)")
		} else {
			oc := a.Config()
			log.Info("oauth login enabled", "issuer", oc.Issuer, "clientID", oc.ClientID, "scope", oc.Scope)
		}
	}

	srv := server.New(cfg, pool, st, idcClient, authn, rlog, log)
	srv.SetCluster(clus, cfg.Cluster.StickyHeaders)
	// Shared Postgres store for UI/custom accounts (same DSN as the request log),
	// so they survive restarts and are consistent across replicas. Optional: with
	// no db, custom accounts live only on the pod that created them.
	if dbDSN := cfg.Dependency("db"); dbDSN != "" {
		mstore := acctdb.New(dbDSN, log)
		defer mstore.Close()
		srv.SetManagedStore(ctx, mstore)
	}
	rlog.OnConnect(srv.RestoreAffinity)
	rlog.Start(ctx)
	defer rlog.Close()
	srv.Start(ctx)
	// Pre-login pooled accounts so first requests are fast. In multi-replica
	// mode, wait for cluster membership to settle first so each account is warmed
	// on exactly one pod (otherwise both pods would log in every account at cold
	// start — a cross-pod device-flow login storm).
	if redisConfigured {
		go func() {
			clus.WaitAttached(ctx, 30*time.Second)
			pool.Warm(ctx)
		}()
	} else {
		pool.Warm(ctx)
	}
	httpSrv := &http.Server{
		Addr:              cfg.Server.Addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 15 * time.Second,
	}

	go func() {
		log.Info("acp-proxy listening", "addr", cfg.Server.Addr, "publicURL", cfg.Server.PublicURL, "rootPath", cfg.Server.RootPath,
			"models", cfg.Kiro.Models, "accounts", len(st.List()), "apiKeys", len(cfg.APIKeys))
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Error("http server", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	log.Info("shutting down")
	// Drain in-flight requests for most of the pod's termination grace
	// (terminationGracePeriodSeconds=30s in the chart) so a rollout does not abort
	// active turns with a 502. Streaming turns that outlast this are cut at the
	// deadline, which is unavoidable on a pod restart.
	shutCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutCtx)
}

// seedAccounts upserts accounts declared in the config file (idempotent).
func seedAccounts(st *store.Store, cfg *config.Config, log *slog.Logger) {
	for _, a := range cfg.Accounts {
		id := store.IDFor(a.Username)
		existing, err := st.Get(id)
		autoLogin := true
		if a.AutoLogin != nil {
			autoLogin = *a.AutoLogin
		}
		acct := store.Account{
			ID: id, Username: a.Username, Models: a.Models,
			Disabled: a.Disabled, AutoLogin: autoLogin, Source: "config",
		}
		if err == nil {
			// Preserve a password already stored/rotated at runtime.
			acct.Password = existing.Password
			acct.LastLoginAt = existing.LastLoginAt
			acct.CreatedAt = existing.CreatedAt
		}
		if a.Password != "" {
			acct.Password = st.Seal(a.Password)
		}
		if err := st.Upsert(acct); err != nil {
			log.Warn("seed account", "username", a.Username, "err", err)
		}
	}
}

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

// clusterSelf returns this replica's stable, peer-reachable address used both as
// its membership identity and as the forward target. For a StatefulSet pod it is
// the per-pod DNS name "<pod>.<subdomain>.<ns>.svc.cluster.local:<port>", whose
// first label (the pod name, e.g. acp-proxy-0) is stable across restarts so
// account ownership does not move when a pod is merely rescheduled. Returns ""
// (single-node) when the pod identity is not available.
// startAutoscaler wires the account-count autoscaler. It needs Redis (so the
// replicas it creates shard ownership instead of every pod owning everything)
// and an in-cluster Kubernetes API (to patch the StatefulSet); if either is
// missing it logs why and leaves the replica count as the chart set it.
func startAutoscaler(ctx context.Context, cfg *config.Config, clus *cluster.Cluster, st *store.Store, log *slog.Logger) {
	if cfg.Dependency("redis") == "" {
		log.Warn("autoscale: disabled — needs dependencies.redis (without it every replica owns every account)")
		return
	}
	client, err := autoscale.InCluster(cfg.Autoscale.StatefulSetName)
	if err != nil {
		log.Warn("autoscale: disabled — not running in a cluster", "err", err)
		return
	}
	as := autoscale.New(autoscale.Options{
		Count:            func() int { return len(st.EnabledIDs()) },
		Leader:           clus.IsLeader,
		AccountsPerPod:   cfg.Autoscale.AccountsPerPod,
		MinReplicas:      cfg.Autoscale.MinReplicas,
		MaxReplicas:      cfg.Autoscale.MaxReplicas,
		Interval:         cfg.Autoscale.Interval,
		ScaleUpStable:    cfg.Autoscale.ScaleUpStable,
		ScaleDownEnabled: cfg.Autoscale.ScaleDownEnabled,
		ScaleDownStable:  cfg.Autoscale.ScaleDownStable,
	}, client, log)
	go as.Run(ctx)
}

func clusterSelf(cfg *config.Config) string {
	_, port, err := net.SplitHostPort(cfg.Server.Addr)
	if err != nil || port == "" {
		port = "8080"
	}
	pod := os.Getenv("POD_NAME")
	sub := os.Getenv("CLUSTER_SUBDOMAIN") // headless service name
	ns := os.Getenv("POD_NAMESPACE")
	if pod != "" && sub != "" && ns != "" {
		return net.JoinHostPort(pod+"."+sub+"."+ns+".svc.cluster.local", port)
	}
	// Fallback: pod IP (routable but not stable across restarts).
	if ip := os.Getenv("POD_IP"); ip != "" {
		return net.JoinHostPort(ip, port)
	}
	return ""
}

// connectRedisCluster connects to Redis (retrying) and, once connected, upgrades
// the cluster from single-node to Redis-backed membership. Mirrors the request
// log's optional-dependency pattern: the proxy keeps serving while Redis is
// unavailable.
func connectRedisCluster(ctx context.Context, clus *cluster.Cluster, dsn string, log *slog.Logger) {
	backoff := 3 * time.Second
	for {
		cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		r, err := cgredis.New(cctx, dsn)
		cancel()
		if err == nil {
			clus.Attach(ctx, r.Cmdable())
			go func() { <-ctx.Done(); _ = r.Close(context.Background()) }()
			return
		}
		log.Warn("cluster: redis unavailable; running single-node, retrying", "err", err, "retryIn", backoff)
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		if backoff < time.Minute {
			backoff *= 2
		}
	}
}

// setMemoryLimit sets Go's soft memory limit to 90% of the container's memory
// limit so the garbage collector reclaims memory before the kernel OOM-kills the
// pod (the per-account kiro-cli processes and their model caches make memory the
// scarce resource). A GOMEMLIMIT already set in the environment wins and this is
// a no-op; so is an unconstrained cgroup (no limit set).
func setMemoryLimit(log *slog.Logger) {
	if os.Getenv("GOMEMLIMIT") != "" {
		return // operator-specified; honour it
	}
	limit := cgroupMemoryLimit()
	if limit <= 0 {
		return
	}
	soft := int64(float64(limit) * 0.9)
	debug.SetMemoryLimit(soft)
	log.Info("GOMEMLIMIT set from cgroup", "containerLimitBytes", limit, "softLimitBytes", soft)
}

// cgroupMemoryLimit reads the container memory limit from the cgroup (v2 then
// v1), returning 0 when there is no finite limit.
func cgroupMemoryLimit() int64 {
	if b, err := os.ReadFile("/sys/fs/cgroup/memory.max"); err == nil { // cgroup v2
		s := strings.TrimSpace(string(b))
		if s == "max" {
			return 0
		}
		if v, err := strconv.ParseInt(s, 10, 64); err == nil {
			return v
		}
	}
	if b, err := os.ReadFile("/sys/fs/cgroup/memory/memory.limit_in_bytes"); err == nil { // cgroup v1
		if v, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64); err == nil {
			// v1 reports a huge sentinel (~9.2e18) when unconstrained.
			if v > 0 && v < (int64(1)<<62) {
				return v
			}
		}
	}
	return 0
}
