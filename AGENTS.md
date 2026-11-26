# acp-proxy

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

acp-proxy is an **Anthropic Messages API-compatible HTTP proxy** in front of a pool of
`kiro-cli acp` accounts (any standard ACP agent works). The Go backend embeds a SolidJS
admin console and ships as a single binary. Public repo `github.com/heisnash/acp-proxy`;
deploys to Kubernetes (EKS + Envoy Gateway) via the Helm chart in `charts/`.
Operator-specific notes (a live cluster, its values and credentials) belong in the
gitignored `CLAUDE.local.md` / `deploy/`, never in tracked files.

## Commands

All Go commands run from `backend/` (module `github.com/heisnash/acp-proxy`, Go 1.27).

```bash
# Build the single binary (SPA must be embedded first — see below)
./scripts/build-frontend.sh            # from repo root: builds SPA → backend/internal/web/dist
cd backend && go build ./cmd/server

# Test / vet (fast; no kiro-cli or network needed — the pool is faked)
cd backend && go test ./... && go vet ./...
go test ./internal/kiro/ -run TestAffinityStickyHit   # a single test
go test ./internal/kiro/ -bench . -run '^$'            # benchmarks (bench_test.go)
go test -race ./...

# Run locally (needs a kiro-cli on PATH and a logged-in account to serve real traffic)
cd backend && ACP_API_KEY=sk-x ACP_ADMIN_TOKEN=tok go run ./cmd/server -config configs/config.yaml

# Frontend dev / typecheck (from frontend/)
npm run dev        # Vite dev server
npx tsc --noEmit   # typecheck (the real gate; `npm test` = vitest, rarely used)
```

**The SPA is `go:embed`-ed into `internal/web/dist`.** A frontend change is NOT in the
binary until you re-run `build-frontend.sh` (it builds + copies into the embed dir), then
`go build`. The embed dir's built assets are committed.

## Release & deploy

CI (`.github/workflows/release.yml`) is the only publisher: on every PR/push it runs
`scripts/check-no-secrets.sh`, `go vet`/`go test`, `helm lint` and an arm64 image build
(native `ubuntu-24.04-arm` runner); pushes to `main` publish
`ghcr.io/heisnash/acp-proxy:main`/`:sha-<short>`, and a tag `vX.Y.Z` (must equal
`charts/Chart.yaml` version/appVersion) publishes `:X.Y.Z`, `:latest` and the chart
`oci://ghcr.io/heisnash/charts/acp-proxy`. kiro-cli is pinned in `backend/Dockerfile`
(`KIRO_VERSION` + `KIRO_SHA256` of the official `kirocli-aarch64-linux.tar.gz`; bump both
to the version you tested — it determines built-in tool behavior).

```bash
docker build -t acp-proxy:dev backend/            # local image build (arm64 host)
scripts/check-no-secrets.sh                       # before every push
helm upgrade --install acp-proxy charts/ -n acp-proxy -f <your-values.yaml>
```

**Never commit credentials** or environment values: secrets come from the release's
Secret/values at deploy time, `/deploy/` and `CLAUDE.local.md` are gitignored, and the
chart `values.yaml` / `backend/configs/config.yaml` hold only placeholders (CI fails
otherwise). Toggling `persistence` on a live release needs the orphan-delete + adopted-pod
replacement in `docs/STATUS.md` §10.1.

## Architecture (the parts that span files)

**Root path** (`server.rootPath`, chart `rootPath`, default `/acp-proxy` in the chart, `""`
serves at the domain root): the whole app — console, `/auth`, `/admin/api`, `/v1` — is mounted under the prefix.
`server.StripRoot` removes it before routing (prefixed and gateway-stripped paths both work,
so no URLRewrite is needed); the SPA is built with `VITE_BASE=/__acp_base__/` and
`internal/web` substitutes the placeholder with the root path at startup, so one binary
serves any prefix. Frontend URLs must derive from `import.meta.env.BASE_URL` (`api/acp.ts`
`BASE`), never a domain-absolute `/…`. Separate API host: chart `apiHost` → `server.apiURL`
(shown in the console).

**Single request path** (`internal/server/messages.go` → `anthropic`, `kiro`): a stateless
`/v1/messages` call is translated by `anthropic.Build` into ONE ACP prompt (system →
`<system_instructions>`, history → `<context>`, latest turn as the ask). `pool.AcquireFor`
leases an account by **session affinity**, a fresh ACP session is created, the model set,
and `agent_message_chunk` updates stream back as Anthropic SSE. One warm `kiro-cli acp`
process per account, each in a fully isolated `HOME` (`<dataDir>/accounts/<id>/home`).

**The agent is a deterministic passthrough** (`internal/kiro/agentfile.go`): it exposes only
the caller's tools via a per-request MCP bridge (`@kp`, `mcpbridge.go`) — client tool calls
are surfaced back as Anthropic `tool_use` (the bridge blocks the ACP `tools/call` until the
turn ends, then the session is cancelled). It ALSO allows kiro's built-in `web_search` /
`web_fetch`, but **gated by the agent prompt**: they are used only when the prompt carries
the line `"Web search is enabled for this request."`. That directive is injected by
`anthropic.Build(req, webSearch)` when a request opts in via the native Anthropic
`web_search`/`web_fetch` server tool (detected + stripped from the `@kp` list) or the
`X-Acp-Web-Search` header. kiro runs those tools server-side and folds results into the
stream — no extra API surface.

**Account pool** (`internal/kiro/pool.go`): per-account `Worker` holds the live ACP conn,
health, cooldown. Logins are detached from the request context (a client/gateway timeout
must not abort a device-flow login) and serialized per worker (`loginMu`). A `profileArn
is required` error cools the account down and **fails over** to a healthy one (only before
any output streamed). An idle janitor closes idle processes (they stay logged in). Sticky
affinity (`affinity.go`, O(1) LRU) pins each client session to one account.

**Multi-replica** (`internal/cluster/`, `internal/server/forward.go`, `admin_cluster.go`):
StatefulSet (N replicas), each pod optionally with its own gp3 EBS PVC `data-acp-proxy-N`
(`persistence.enabled`; chart default `emptyDir`; zone pinning + migration notes in
`docs/STATUS.md` §10.1). Account **ownership** is
sharded by rendezvous (HRW) hashing over live **Redis** membership (`acp:members` ZSET) —
each account logs in on exactly one pod. **Two-layer session routing**: L1 = Envoy
`BackendTrafficPolicy` consistent-hash on a session header (served locally); L2 = app-level
reverse-proxy forward to the owning pod for header-less sessions. Account-scoped admin
actions are `ownerForward`-wrapped to the owner; the accounts list fans out `fleetHealth`
to peers. Member identity is the stable pod DNS name (built in `main.go clusterSelf`).

**Account sources & persistence**: `store.Account.Source` ∈ `config | ui | idc-sync |
custom`. The account store (`internal/store`) is a **per-pod** AES-GCM-sealed `accounts.json`
on the per-pod volume (an `emptyDir` when persistence is off). Because of that:
- `idc-sync` accounts are rebuilt on every pod from Identity Center (`internal/idc`, sync
  loop in `server/sync.go`) — no shared storage needed.
- `custom`/`ui` accounts have no such source, so they are persisted in **shared Postgres**
  (`internal/acctdb`, `server/managed.go`): write-through on create/delete + a 30s reconcile
  loop per pod, so they survive restarts and stay consistent across replicas. `KP_SECRET_KEY`
  is shared across pods, so a sealed password persisted by one unseals on another.

**Custom accounts** = the operator's own Identity Center (own `StartURL`/`Region`, no managed
password/provisioning). Signed in by a human-approved **device flow** (`StartManualLogin`
branches on `Custom`: skips reset/OTP, uses the account's own endpoint). On auth failure they
are **marked `NeedsRelogin`** (`kiro.ReloginMessage`) rather than headlessly re-logged-in or
ejected — `Pool.Login` refuses them.

**Optional dependencies** are configured as DSNs under `dependencies.{db,redis,auth}` in
config (common-go convention; `cfg.Dependency(name)`). `db` = Postgres (request log +
affinity + managed accounts), `redis` = cluster membership, `auth` = admin-console login:
either an OIDC URI (`oidc://client:secret@issuer?...&groups=...`, server-side PKCE BFF in
`internal/auth`) or a schemeless `user:pass` for HTTP Basic (`auth.IsBasicDSN`). All three
optional: no db → in-memory + per-pod accounts; no redis → single-node owns everything; no
auth → admin-token-only. The static `ACP_ADMIN_TOKEN` is always a fallback (`adminAuth`).

## Conventions & gotchas

- **Nothing request-derived reaches kiro** (`internal/kiro/env.go` pins neutral env; the
  session key is routing/logging only). Keep it that way.
- **Serving-path timeouts are at the ~10-min level and must stay there**: Envoy HTTPRoute
  `request/backendRequest: 0s` (disabled — REQUIRED, else long turns die at the edge),
  backend `RequestTimeout` 15m governs the ACP prompt, and the HTTP server has **no
  `WriteTimeout`** (one would cap streaming). Don't add short timeouts on the request path.
- **Session key order** (routing only): `X-Claude-Code-Session-Id` → `X-Session-Id` →
  `metadata.user_id` session id → `metadata.user_id` → fingerprint (`server/sessionkey.go`).
- Frontend is SolidJS 2 (`solid-js` 2.0.1 stable, exact pins; upgrade notes in `frontend/docs/solid-2.0.1-upgrade.md`) on the `design/` system (nx-design skill): no `A`/`onMount`, `class`
  not `classList`, icon-only `Button` needs `icon=`. Phone-first, 393px, liquid glass.
- `reference/` is gitignored protocol/research material (not built).
- `docs/STATUS.md` tracks the backlog; the project-memory file records per-iteration history.
