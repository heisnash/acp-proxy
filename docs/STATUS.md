# acp-proxy — current architecture and improvement backlog

Status as of 2026-11-26. Reference deployment: a Helm release `acp-proxy` on EKS
(Auto Mode) behind Envoy Gateway, image `ghcr.io/heisnash/acp-proxy`. Examples
below use placeholder hosts and IDs (`acp-proxy.example.com`, `d-1234567890`).

Revision 13 implemented the performance and resource-reclamation backlog
(§9.1 P1–P6, §9.2 G1/G2/G3/G5/G6); see the per-item notes below for what shipped.

---

## 1. What the system does

An HTTP service that accepts the Anthropic Messages API (`POST /v1/messages`,
streaming and non-streaming, tool use) and serves each request through a
`kiro-cli acp` process, using the standard Agent Client Protocol. A small admin
console (OAuth login) manages the kiro accounts, shows per-account usage, and
shows request routing logs.

```
client (Anthropic SDK, x-api-key)
   │  HTTPS  acp-proxy.example.com  (Envoy Gateway "eg", TLS, HTTPRoute timeout 0s)
   ▼
acp-proxy pod (one Go process, :8080)
   ├─ /v1/messages ── session key → account pick ── ACP session on that
   │                                               account's kiro-cli process
   ├─ /admin/api/*  (OIDC session cookie or admin token)
   ├─ /auth/*       (OIDC provider, PKCE, server-side)
   └─ /             (embedded SolidJS SPA)
   │
   ├─ per-account kiro-cli acp processes (isolated HOME each)
   ├─ /data per-pod gp3 EBS PVC (account store + per-account HOMEs)
   └─ Postgres (request log + session affinity), optional
```

## 2. Request path

1. **Auth.** `x-api-key` (or `Authorization: Bearer`) checked against the
   configured key list (`server/server.go`).
2. **Model.** Requested model mapped to a configured kiro model (exact match,
   alias table, then family `opus`/`sonnet`/`haiku`; default `claude-opus-5.5`).
3. **Session key** (`server/sessionkey.go`), first match wins:
   `X-Claude-Code-Session-Id` → `X-Session-Id` → session id inside
   `metadata.user_id` → `metadata.user_id` → `fp:` + sha256(API key name, system
   prompt, first user message). Used only for routing and logging.
4. **Account pick** (`kiro/pool.go` `AcquireFor`, `kiro/affinity.go`): the
   pinned account if it is enabled, not cooling down and has a free slot;
   otherwise the least-loaded healthy account, and the session is re-pinned.
5. **Turn** (`server/messages.go`): new ACP session (`session/new`), set model,
   `session/prompt`, stream `agent_message_chunk` updates out as SSE, delete the
   session. The whole conversation is replayed into one prompt
   (`anthropic/translate.go`: `<system_instructions>`, `<context>`, latest turn).
   Caller tools are exposed through a per-request MCP bridge
   (`kiro/mcpbridge.go`); a tool call ends the turn as `tool_use`.
6. **Failover.** If the account has no Kiro profile (`profileArn is required`)
   before anything has streamed, the account is cooled down and the turn retries
   on another account (up to 4 attempts).
7. **Record.** Credits from `_kiro.dev/metadata` are added to the account; one
   request-log record is queued (`reqlog`).

## 3. Accounts, login and health

- **Isolation.** Each account has its own HOME at
  `/data/accounts/<id>/home`; kiro-cli keeps its credential DB, settings,
  sessions and cache there. The process environment is fixed (`TZ=UTC`,
  `LC_ALL=C.UTF-8`, PATH/TLS/proxy only) — see §6.
- **Engine.** `kiro-cli acp --agent acp-proxy --trust-all-tools --agent-engine v2`
  with a custom agent file that exposes only the caller's tools.
- **Login.** IAM Identity Center device flow (`kiro-cli login
  --identity-provider https://d-1234567890.awsapps.com/start --region us-east-1
  --use-device-flow`), approved by headless Chromium (`kiro/browser.go`), or by a
  person through the "Login" panel on `/accounts` (`kiro/manual.go`), which
  shows the verification URL, code and one-time password. Logins are serialized
  per account and detached from request contexts. After login a short
  `kiro-cli acp` initialize persists the account's Kiro profile.
- **Health loop** (every `kiro.healthInterval`, default 10m): `whoami` refreshes
  the access token; a logged-out account is re-logged in; repeated real
  failures eject (disable) it after `kiro.ejectAfterFailures` (default 3).
- **Kiro seat.** An account that signs in but has no Kiro seat resolves no
  profile (`whoami` prints no `arn:aws:codewhisperer:` profile). Such accounts
  are taken out of rotation, never ejected, and shown as **NEEDS KIRO SEAT** on
  `/accounts` with a link to the console. The seat is added manually by an admin
  in the Amazon Q Developer console: Kiro → Users → *Seats added to Kiro* → Add
  user. Group membership alone is not reliable. Pressing **Check** returns the
  account to the pool.
- **Provisioning** (`idc/idc.go`, `server/resetter.go`): create the Identity
  Center user, add it to group `pro`, assign it to the Kiro applications, reset
  to a one-time password. The seat step above is still manual.
- **Group sync** (`server/sync.go`, every 15m when `identityCenter.autoSync`):
  members of `pro` are added to the pool; members removed from the group are
  disabled. No accounts need to be listed in the config file.

## 4. Data storage

| Data | Where | Notes |
|---|---|---|
| Account store | PVC `/data/accounts.json` | metadata; passwords sealed with AES-256-GCM (`enc:` prefix) |
| Store key | env `KP_SECRET_KEY` (Secret) or `/data/.secret` | also signs the session cookie |
| kiro state | PVC `/data/accounts/<id>/home` | per-account credential DB, settings, sessions, cache |
| Admin session | cookie `acp_session` | HMAC-signed `{sub,email,name,exp}`, 12h; no tokens stored |
| Request log | Postgres `request_logs` | one row per request; 30-day retention, pruned hourly |
| Session affinity | Postgres `session_affinity` + in-memory map | sliding TTL 12h; restored at startup |
| Runtime secrets | Secret `acp-proxy` | API keys, admin token, store key |
| Live usage | process memory | per-account credits/turns since restart; persistent totals come from Postgres |

Postgres is configured as `dependencies.db` in `backend/configs/config.yaml`
(`postgres://…@<host>:5432/acp-proxy`). It is optional: if
unset or unreachable the proxy keeps serving with a 2,000-record in-memory log
and in-memory affinity, and keeps retrying the connection.

## 5. Admin console

SolidJS 2 on the `design/` system, embedded in the Go binary (`internal/web`).
Sign-in through the configured OIDC provider (`dependencies.auth`), HTTP Basic, or the admin token. Pages:

- **Overview** — account, model and API-key counts, public endpoint, MFA mode.
- **Accounts** — pool list with status (logged in / needs Kiro seat / unhealthy /
  ejected), 30-day credits, requests and tokens, Login (device-flow panel),
  Check, password reset, delete, add account, group sync.
- **Logs** — requests (client session → kiro account → ACP session, model,
  tokens, credits, latency, status, failovers) and sessions; clicking an account
  opens its credits detail (totals, hourly/daily chart, by model, top sessions).
- **Playground** — streams a completion through `/v1/messages` with an API key.

## 6. Security and privacy

- Prompts contain only message content (text and images). The client's IP,
  HTTP headers, timezone, locale and Anthropic `metadata` never reach kiro-cli —
  neither in the prompt nor in the process environment.
- Admin API requires the OIDC session cookie or the admin bearer token.
- Pod runs with IRSA role `acp-proxy` (Identity Center user, group, password and
  MFA management).
- MFA is currently disabled instance-wide so headless device-flow approval works.
  This is a deliberate trade-off and worth revisiting (see backlog).

## 7. Code map

| Path | Responsibility |
|---|---|
| `backend/cmd/server/main.go` | wiring: config, store, IdC client, MCP bridge, pool, OIDC, request log, HTTP server |
| `backend/internal/config` | YAML config with `${ENV}` expansion and defaults |
| `backend/internal/store` | sealed JSON account store |
| `backend/internal/idc` | Identity Center user, group, app assignment, password reset, MFA |
| `backend/internal/auth` | OIDC BFF: `/auth/login`, `/auth/oidc/callback`, `/auth/me`, `/auth/logout` |
| `backend/internal/kiro/acp.go`, `session.go` | ACP JSON-RPC client over stdio |
| `backend/internal/kiro/pool.go`, `affinity.go` | account pool, health, cooldown, failover, session pins |
| `backend/internal/kiro/login.go`, `browser.go`, `manual.go` | device-flow login (headless and human-approved) |
| `backend/internal/kiro/mcpbridge.go`, `agentfile.go`, `env.go` | caller tools over MCP, passthrough agent, isolated env |
| `backend/internal/anthropic` | Messages API types and translation to an ACP prompt |
| `backend/internal/reqlog` | async batched request log + affinity persistence (Postgres or memory) |
| `backend/internal/server` | HTTP handlers, session key, streaming, admin API, group sync |
| `backend/internal/web` | embedded SPA with SPA fallback |
| `frontend/src` | admin console (`routes/`, `components/app/AppShell.tsx`, `api/acp.ts`) |
| `charts/` | Deployment, PVC, Service, HTTPRoute (+ http→https), Secret, ConfigMap |

## 8. Build and deploy

```bash
./scripts/build-frontend.sh                      # SPA → backend/internal/web/dist
docker build -t <registry>/acp-proxy:<tag> backend/   # kiro-cli pinned in the Dockerfile
docker push <registry>/acp-proxy:<tag>
helm upgrade acp-proxy charts/ -n acp-proxy --set image.tag=backend-<ts> \
  --set image.pullPolicy=Always ...secrets (see README)
```

Gates: `go build ./... && go vet ./... && go test ./...`;
`npx tsc --noEmit && npx vite build && node scripts/check-css.mjs && node scripts/check-locales.mjs`.

---

## 9. Improvement backlog

Ordered roughly by impact. Status reflects revision 13.

### 9.1 Performance — request path

| # | Item | Status | Change shipped (rev 13) |
|---|---|---|---|
| P1 | Request-log batch insert | **Done** | `reqlog/pg.go` writes one multi-row `INSERT` per batch and one merged upsert per distinct session (`mergeAffinity`); `reqlog.go` hands full/timed-out batches to a dedicated flusher goroutine (double buffer) so the reader keeps draining, with one bounded retry before dropping. |
| P2 | Affinity map at capacity | **Done** | `kiro/affinity.go` is now an O(1) LRU over `container/list` ordered by last-seen; cap eviction drops the single oldest entry (keep-newest even for a bulk restore in any order), and `Sweep` reclaims expired entries from the oldest end on the timer, never on the request path. |
| P3 | Account selection | **Partial** | Sticky-hit fast path added (`Pool.tryStickyHit` + `Accounts.Enabled` O(1) check): a pinned, enabled, ready account with a free slot serves without ranking the pool (verified live: `new`→`hit`→`hit`). The cached snapshot / rendezvous-hashing for *new* sessions is not done — new sessions still rank the enabled list. |
| P4 | ACP session teardown on the critical path | **Done** | `server/messages.go` runs `session/delete` in a background goroutine (its own context) after the response, off the latency path. |
| P5 | Streamed text accumulation | **Done** | `server/messages.go` accumulates the reply in a `strings.Builder`. |
| P6 | Benchmarks | **Done** | `kiro/bench_test.go`: `BenchmarkAcquireStickyHit` (~513 ns/op, 1 alloc, flat in pool size), `BenchmarkAcquireNewAtCap`, `BenchmarkAffinityPinNewAtCap`; plus unit tests for the LRU cap ordering, idle janitor and `mergeAffinity`. |

### 9.2 Resource reclamation ("GC")

| # | Item | Status | Change shipped (rev 13) |
|---|---|---|---|
| G1 | Idle kiro-cli processes | **Done** | `Pool.StartIdleJanitor` closes an account's process after `kiro.workerIdleTimeout` (default 15m, chart value) with no in-flight sessions; the account stays logged in so the next request restarts without a device-flow login. Workers track `lastUsed`. |
| G2 | Expired affinity pins | **Done** | Timer-driven `Sweep` walks only the expired (oldest) end of the LRU list; nothing sweeps on insert (see P2). |
| G3 | Finished manual logins | **Done** | `Pool.forgetManualLater` drops a finished device-flow login from `Pool.manual` 10 minutes after it completes (unless replaced by a newer one). |
| G4 | Account HOME growth | **Not done** | kiro-cli writes sessions, logs and caches under each HOME; prune old files on a schedule and alert on PVC usage. |
| G5 | Go memory | **Done** | `setMemoryLimit` in `cmd/server/main.go` sets `GOMEMLIMIT` to 90% of the cgroup memory limit (v2 then v1) unless the env var is already set. Verified live: 4 GiB limit → 3.865 GiB soft limit. |
| G6 | Login storms | **Done** | `Pool.Warm` dispatches logins through a `WarmConcurrency` semaphore (default 4) in the background; the health loop was already sequential. |

### 9.3 Reliability and operations

| # | Item | Notes |
|---|---|---|
| R1 | Kiro seats are manual | New users stay "needs Kiro seat" until an admin adds them in the console. Keep the detection; consider an alert/notification when a new account is waiting. |
| R2 | Single replica | **Done (rev 15).** Now a StatefulSet with multiple replicas and account sharding — see §10. Account-count autoscaling added (§10.7, `internal/autoscale`, opt-in). |
| R3 | MFA disabled | Required for headless approval today. Options: keep MFA on and use the human-approved login panel, or scope MFA per user if Identity Center allows it. |
| R4 | Live usage resets on restart | The per-account "since restart" counters are in memory; persistent numbers already come from Postgres — consider dropping the in-memory counters from the UI. |
| R5 | Token estimates | `usage.input_tokens/output_tokens` are estimated from character counts (≈4 chars/token); kiro reports credits, not tokens. Document this for API consumers. |
| R6 | ACP session reuse | Each turn replays the full history into a fresh ACP session. Reusing one session per client session would cut latency and credits, but needs per-session tool binding and a way to feed `tool_result` back after a cancelled tool call. Not safe yet. |
| R7 | Observability | Add Prometheus metrics (requests, latency, failovers, queue depth, dropped log records, per-account in-flight) and a Grafana dashboard, following the scaffold chart's observability setup. |
| R8 | Tests | No end-to-end test runs in CI; the browser tests were run by hand with playwright-cli. Add a smoke test against a staging deployment. |

### 9.4 Known open item

- New-user end-to-end check: create an Identity Center test user, add its Kiro
  seat, and once **Check** passes verify in `/logs` that requests pinned to it are
  served by its own kiro account.

---

## 10. Multi-replica (horizontal scaling) — rev 15

The service now runs as a **StatefulSet** (`charts/templates/statefulset.yaml`),
`replicas: 2` by default, behind the same Envoy Gateway. Each account's `kiro-cli`
process keeps an isolated credential HOME that only one process may drive, so
**accounts are sharded**: each account is owned, logged in and served by exactly one
replica. Single-replica behaviour is unchanged when Redis/pod identity is absent.

### 10.1 Storage (phase 2, 2026-11-24)

Live: `persistence.enabled` — each pod gets its own gp3 EBS PVC `data-acp-proxy-N` from
the chart-created StorageClass `acp-proxy-ebs` (Auto Mode driver
`ebs.csi.eks.amazonaws.com`, `reclaimPolicy: Retain`, encrypted, WaitForFirstConsumer).
accounts.json and every kiro HOME survive pod restarts/reschedules, so accounts stay
logged in (custom device-flow accounts need no human re-approval). EBS is zonal: the PV
node affinity (`topology.kubernetes.io/zone` + `eks.amazonaws.com/compute-type: auto`)
pins `acp-proxy-N` back to its AZ; `zoneSpread` puts the two replicas in different AZs
(e.g. 0 → zone c, 1 → zone b), and `nodeSelector` keeps pods off the static-cpu
nodegroup (no Auto Mode EBS driver there). An AZ outage leaves that pod Pending until
the AZ returns (the other pod takes over its accounts via HRW ownership).

Toggling persistence on a live release: `kubectl delete sts acp-proxy --cascade=orphan`,
`helm upgrade`, then **delete the adopted pods** — the new StatefulSet cannot update a
pod's volumes in place and stalls (`FailedUpdate ... Forbidden: pod updates may not
change fields`) without recreating them.

Phase 1 (until 0.2.2 live) was an `emptyDir`: still the chart default.

### 10.2 Ownership & membership (`internal/cluster`)

- Replicas register in a Redis sorted set (`dependencies.redis`, heartbeat 5s, TTL 15s).
  The live set is cached in an atomic snapshot — the routing hot path never calls Redis.
- Ownership is by **rendezvous (HRW) hashing** keyed on the **stable StatefulSet pod
  name** (`acp-proxy-N`, from `POD_NAME`), so an account keeps the same owner across pod
  restarts (minimising "one user logging in on multiple pods"). Adding/removing a replica
  moves only ~1/N of accounts.
- A newly *gained* account waits a short **handoff grace** (8s) before its process starts,
  so the previous owner closes first. Warm-up is held until Redis membership settles to
  avoid a cold-start double-login storm.
- No Redis / no pod identity → single node that owns everything (dev + fallback).

### 10.3 Two-layer session routing

1. **Gateway (layer 1):** an Envoy `BackendTrafficPolicy` consistent-hashes on the
   session headers (`cluster.stickyHeaders` = `X-Claude-Code-Session-Id`, `X-Session-Id`)
   so a header-bearing session sticks to one replica and is served locally — **no
   application forwarding** (the common Claude Code path).
2. **Application (layer 2):** a request *without* any sticky header is routed by
   `HRW(sessionKey)` to the owning replica; if that is not this pod, the request is
   reverse-proxied (streaming, SSE-safe) to the owner's pod DNS name. Forwarded requests
   carry `X-Acp-Forwarded` (loop guard) and are served locally.

### 10.4 Admin console across replicas

- The accounts list fans out to peers (`/admin/api/accounts-health`, authenticated with
  the shared admin token) so it shows fleet-wide health, and each account shows its owning
  **pod id** (`replica` field).
- Account actions (login / check / reset / manual-login / delete) are proxied to the
  account's owning replica.

### 10.5 Verified live (rev 15)

3 accounts sharded across `acp-proxy-0`/`acp-proxy-1`, each logged in on its one owner;
non-streaming + streaming OK; layer-2 forwarded header-less sessions both directions
(200); layer-1 sticky-header requests did zero forwarding; a sticky session stayed
coherent on one account (1 `new` + 5 `hit`); Envoy policy `Accepted`; no errors/panics.

### 10.6 Residual notes

- Ephemeral storage ⇒ full re-login of owned accounts on every pod restart.
- A pod down longer than the membership TTL (15s) briefly reshards its accounts to a
  peer (a temporary extra login) until it rejoins.
- Failed warm logins are retried once (non-seat failures only).

### 10.7 Account-count autoscaling (`internal/autoscale`)

Opt-in (`autoscale.enabled`, default off). The **leader** replica (HRW owner of a
sentinel key, `cluster.IsLeader`) keeps the StatefulSet's `spec.replicas` at
`clamp(ceil(enabledAccounts / accountsPerPod), minReplicas, maxReplicas)` — defaults
20 / 2 / 20, i.e. 2 pods up to 40 accounts, +1 pod per 20 after that. It patches
`spec.replicas` through the in-cluster API as the pod ServiceAccount (raw REST, no
client-go; `k8s.go`), scoped by a Role to `get`/`patch` on the one StatefulSet.

- **Needs Redis.** Without `dependencies.redis` every pod owns every account, so
  adding replicas is harmful; `main.go` refuses to start the autoscaler then.
- **Hysteresis.** Scale-up after `scaleUpStabilization` (60s); the window restarts if
  the target moves. Scale-down is **off by default** (`scaleDownEnabled`) and, when on,
  waits `scaleDownStabilization` (30m) — shrinking reshards ~1/N accounts (each moved
  custom/device-flow account needs a human re-login) and orphans a PVC.
- **Spread is approximate.** HRW balances ownership but not exactly; with the count at
  a boundary a pod can hold a few more than `accountsPerPod`. Lower `accountsPerPod`
  (e.g. 18) for headroom if a strict per-pod cap matters.
- **Helm upgrades preserve the live count.** When `autoscale.enabled`, the StatefulSet
  template reads the current `spec.replicas` via `lookup` (falling back to `minReplicas`
  on first install / dry-run), so an upgrade does not reset what the autoscaler set.
- Pure replica math + the hysteresis state machine are unit-tested (`autoscale_test.go`)
  with a fake clock and client; the k8s REST client is not exercised in CI.
