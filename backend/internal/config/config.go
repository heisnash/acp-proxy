// Package config loads the acp-proxy YAML configuration.
//
// Every string value may reference an environment variable as ${NAME}; the
// reference is expanded before parsing so secrets (API keys, passwords, the
// store encryption key) can be injected from Kubernetes Secrets.
package config

import (
	"fmt"
	"os"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// Config is the full server configuration.
type Config struct {
	Server         Server         `yaml:"server"`
	APIKeys        []APIKey       `yaml:"apiKeys"`
	Admin          Admin          `yaml:"admin"`
	DataDir        string         `yaml:"dataDir"`
	Kiro           Kiro           `yaml:"kiro"`
	IdentityCenter IdentityCenter `yaml:"identityCenter"`
	Login          Login          `yaml:"login"`
	Accounts       []Account      `yaml:"accounts"`
	// Dependencies maps a dependency name to its DSN (common-go convention).
	// Known keys:
	//   "db"    — Postgres for request logs + session affinity
	//             (postgres://user:pass@host:5432/acp-proxy?sslmode=disable).
	//   "redis" — Redis for replica membership + account-ownership sharding in a
	//             multi-replica deployment (redis://:pass@host:6379/0).
	//   "auth"  — OIDC provider for admin-console login, built by common-go's
	//             dependencies/oidc from an
	//             oidc://clientID:secret@issuer?scope=...&groups=labs%20admin DSN.
	// All are optional: when unset or unreachable the proxy still serves (logs
	// and affinity fall back to memory; the cluster falls back to single-node;
	// the admin console falls back to the admin bearer token only).
	Dependencies map[string]string `yaml:"dependencies"`
	// Logs configures the request log.
	Logs Logs `yaml:"logs"`
	// Cluster configures multi-replica routing.
	Cluster Cluster `yaml:"cluster"`
	// Autoscale sizes the StatefulSet to the account count (multi-replica only).
	Autoscale Autoscale `yaml:"autoscale"`
}

// Autoscale configures account-count-driven replica scaling. The leader replica
// keeps spec.replicas at clamp(ceil(enabledAccounts/AccountsPerPod), Min, Max).
// Needs dependencies.redis (so ownership shards across the replicas) and RBAC to
// patch the StatefulSet. Disabled by default.
type Autoscale struct {
	Enabled          bool          `yaml:"enabled"`
	AccountsPerPod   int           `yaml:"accountsPerPod"`         // max accounts per replica (default 20)
	MinReplicas      int           `yaml:"minReplicas"`            // floor (default 2)
	MaxReplicas      int           `yaml:"maxReplicas"`            // ceiling / safety cap (default 20)
	Interval         time.Duration `yaml:"interval"`               // evaluation period (default 30s)
	ScaleUpStable    time.Duration `yaml:"scaleUpStabilization"`   // over-capacity hold before scaling up (default 60s)
	ScaleDownEnabled bool          `yaml:"scaleDownEnabled"`       // allow shrinking (default false)
	ScaleDownStable  time.Duration `yaml:"scaleDownStabilization"` // under-capacity hold before scaling down (default 30m)
	// StatefulSetName is the StatefulSet to patch (default "acp-proxy").
	StatefulSetName string `yaml:"statefulSetName"`
}

// Cluster configures multi-replica (horizontal scaling) behaviour.
type Cluster struct {
	// StickyHeaders are the request headers the gateway consistent-hashes on
	// (layer 1). A request carrying one is already pinned to a stable replica by
	// the gateway and is served locally; only requests without any sticky header
	// are routed/forwarded by session key at the application layer (layer 2).
	// Default: ["X-Claude-Code-Session-Id"].
	StickyHeaders []string `yaml:"stickyHeaders"`
}

// Logs configures request logging.
type Logs struct {
	// Retention deletes request-log and session rows older than this (default 7d).
	Retention time.Duration `yaml:"retention"`
	// Enabled turns request-log storage on or off. nil (unset) means on; set it to
	// false to disable storing request logs entirely (the /logs views go empty and
	// nothing is written to Postgres or memory).
	Enabled *bool `yaml:"enabled"`
}

// LogsEnabled reports whether request-log storage is on (the default when unset).
func (c *Config) LogsEnabled() bool { return c.Logs.Enabled == nil || *c.Logs.Enabled }

// Dependency returns the DSN for a named dependency ("" if unset or an
// unexpanded ${VAR} placeholder).
func (c *Config) Dependency(name string) string {
	v := strings.TrimSpace(c.Dependencies[name])
	if strings.Contains(v, "${") {
		return ""
	}
	return v
}

// Server holds listener settings.
type Server struct {
	Addr string `yaml:"addr"`
	// PublicURL is the console's public origin (https://host), used to build the
	// OIDC redirect. RootPath is appended unless PublicURL already ends with it.
	PublicURL string `yaml:"publicURL"`
	// RootPath mounts the whole app (console, /auth, /admin/api and /v1) under a
	// path prefix, e.g. "/acp-proxy". Empty = the domain root. Requests may arrive
	// with the prefix (served directly) or with it stripped (a gateway URLRewrite);
	// both work. Normalised by Load to "" or "/x[/y]" without a trailing slash.
	RootPath string `yaml:"rootPath"`
	// APIURL is the public base URL API clients should use when the API has its
	// own host (e.g. Global Accelerator while the console is on CloudFront),
	// including the root path. Shown in the console; empty = the console's origin.
	APIURL string `yaml:"apiURL"`
}

// NormalizeRootPath returns p as "" (domain root) or "/seg[/seg]" with a single
// leading slash and no trailing slash.
func NormalizeRootPath(p string) string {
	p = strings.Trim(strings.TrimSpace(p), "/")
	if p == "" {
		return ""
	}
	return "/" + p
}

// PublicBase is PublicURL with RootPath appended (no trailing slash).
func (s Server) PublicBase() string {
	base := strings.TrimRight(s.PublicURL, "/")
	if s.RootPath != "" && !strings.HasSuffix(base, s.RootPath) {
		base += s.RootPath
	}
	return base
}

// APIKey is an Anthropic-compatible API key accepted by /v1/*.
type APIKey struct {
	Name string `yaml:"name"`
	Key  string `yaml:"key"`
}

// Admin protects the admin UI and /admin/api.
type Admin struct {
	// Token is the bearer token for the admin API. Empty disables the admin API.
	Token string `yaml:"token"`
}

// Kiro configures how kiro-cli is run.
type Kiro struct {
	Bin                  string            `yaml:"bin"`
	Engine               string            `yaml:"engine"` // v2 (default) | v3
	DefaultModel         string            `yaml:"defaultModel"`
	Models               []string          `yaml:"models"`
	ModelAliases         map[string]string `yaml:"modelAliases"`
	MaxWorkersPerAccount int               `yaml:"maxWorkersPerAccount"`
	WorkerIdleTimeout    time.Duration     `yaml:"workerIdleTimeout"`
	RequestTimeout       time.Duration     `yaml:"requestTimeout"`
	HealthInterval       time.Duration     `yaml:"healthInterval"`
	// ReloginBefore forces a fresh login when the last login is older than
	// this, before the IdC refresh token can expire (0 disables).
	ReloginAfter time.Duration `yaml:"reloginAfter"`
	// EjectAfterFailures disables an account after this many consecutive failed
	// health checks (login+whoami). 0 means never eject (default 3).
	EjectAfterFailures int `yaml:"ejectAfterFailures"`
	// SessionAffinityTTL is how long an idle client session stays pinned to
	// its kiro account (default 12h).
	SessionAffinityTTL time.Duration `yaml:"sessionAffinityTTL"`
	// RequestJitter, when > 0, adds a uniform random delay in [0, RequestJitter]
	// before each upstream prompt, so request timing is not perfectly regular
	// (an anti-fingerprinting measure). 0 disables (default).
	RequestJitter time.Duration `yaml:"requestJitter"`
	// AccountRateLimit is a soft per-account cap in requests/minute (token
	// bucket, burst = the same count). Accounts over the cap are deprioritised
	// when placing NEW sessions, spreading fresh load across the pool; existing
	// pinned sessions are never moved (affinity is preserved). 0 disables (default).
	AccountRateLimit int `yaml:"accountRateLimit"`
}

// IdentityCenter identifies the IAM Identity Center instance kiro accounts live in.
type IdentityCenter struct {
	StartURL        string `yaml:"startUrl"`
	Region          string `yaml:"region"`
	IdentityStoreID string `yaml:"identityStoreId"`
	InstanceArn     string `yaml:"instanceArn"`
	// Group whose members get the Kiro subscription (assigned to the Kiro apps).
	Group string `yaml:"group"`
	// EmailDomain is used when creating users from a bare name.
	EmailDomain string `yaml:"emailDomain"`
	// AutoSync periodically brings every member of Group into the account pool,
	// so accounts need not be listed in this file.
	AutoSync bool `yaml:"autoSync"`
	// SyncInterval is how often the group membership is synced (default 15m).
	SyncInterval time.Duration `yaml:"syncInterval"`
}

// Login configures automated device-flow approval.
type Login struct {
	// Browser is the chromium executable used for automatic approval. Empty
	// disables auto-approval; the UI then shows the URL for manual approval.
	Browser string        `yaml:"browser"`
	Timeout time.Duration `yaml:"timeout"`
}

// Account seeds an account from the config file.
type Account struct {
	Username string   `yaml:"username"`
	Password string   `yaml:"password"`
	Models   []string `yaml:"models"`
	Disabled bool     `yaml:"disabled"`
	// AutoLogin: run device-flow login at startup when not logged in.
	AutoLogin *bool `yaml:"autoLogin"`
}

// Load reads, env-expands and validates the configuration at path.
func Load(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	expanded := os.Expand(string(raw), func(k string) string {
		if v, ok := os.LookupEnv(k); ok {
			return v
		}
		return "${" + k + "}"
	})
	var c Config
	if err := yaml.Unmarshal([]byte(expanded), &c); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}
	c.applyDefaults()
	// Drop unexpanded ${VAR} placeholders for optional secrets.
	keys := c.APIKeys[:0]
	for _, k := range c.APIKeys {
		if k.Key != "" && !strings.HasPrefix(k.Key, "${") {
			keys = append(keys, k)
		}
	}
	c.APIKeys = keys
	if strings.HasPrefix(c.Admin.Token, "${") {
		c.Admin.Token = ""
	}
	for i := range c.Accounts {
		if strings.HasPrefix(c.Accounts[i].Password, "${") {
			c.Accounts[i].Password = ""
		}
	}
	return &c, nil
}

func (c *Config) applyDefaults() {
	if c.Server.Addr == "" {
		c.Server.Addr = ":8080"
	}
	c.Server.RootPath = NormalizeRootPath(c.Server.RootPath)
	c.Server.APIURL = strings.TrimRight(c.Server.APIURL, "/")
	if c.DataDir == "" {
		c.DataDir = "./data"
	}
	k := &c.Kiro
	if k.Bin == "" {
		k.Bin = "kiro-cli"
	}
	if k.Engine == "" {
		k.Engine = "v2"
	}
	if len(k.Models) == 0 {
		k.Models = []string{"claude-opus-5.5", "claude-sonnet-5.5"}
	}
	if k.DefaultModel == "" {
		k.DefaultModel = k.Models[0]
	}
	if k.MaxWorkersPerAccount <= 0 {
		k.MaxWorkersPerAccount = 4
	}
	if k.WorkerIdleTimeout <= 0 {
		k.WorkerIdleTimeout = 15 * time.Minute
	}
	if k.RequestTimeout <= 0 {
		k.RequestTimeout = 15 * time.Minute
	}
	if k.HealthInterval <= 0 {
		k.HealthInterval = 10 * time.Minute
	}
	if k.ReloginAfter == 0 {
		k.ReloginAfter = 6 * 24 * time.Hour
	}
	if k.EjectAfterFailures == 0 {
		k.EjectAfterFailures = 3
	}
	if k.SessionAffinityTTL <= 0 {
		k.SessionAffinityTTL = 12 * time.Hour
	}
	if c.Logs.Retention <= 0 {
		c.Logs.Retention = 7 * 24 * time.Hour
	}
	if len(c.Cluster.StickyHeaders) == 0 {
		c.Cluster.StickyHeaders = []string{"X-Claude-Code-Session-Id"}
	}
	ic := &c.IdentityCenter
	if ic.Region == "" {
		ic.Region = "us-east-1"
	}
	if ic.SyncInterval <= 0 {
		ic.SyncInterval = 15 * time.Minute
	}
	if c.Login.Timeout <= 0 {
		c.Login.Timeout = 10 * time.Minute
	}
	as := &c.Autoscale
	if as.AccountsPerPod <= 0 {
		as.AccountsPerPod = 20
	}
	if as.MinReplicas <= 0 {
		as.MinReplicas = 2
	}
	if as.MaxReplicas <= 0 {
		as.MaxReplicas = 20
	}
	if as.Interval <= 0 {
		as.Interval = 30 * time.Second
	}
	if as.ScaleUpStable <= 0 {
		as.ScaleUpStable = 60 * time.Second
	}
	if as.ScaleDownStable <= 0 {
		as.ScaleDownStable = 30 * time.Minute
	}
}
