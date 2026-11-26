# acp-proxy

An **Anthropic-compatible HTTP API** served from a pool of standard
[ACP](https://docs.kiro.dev/acp) endpoints. The first (and default) backend is
`kiro-cli`, but any ACP agent can be added — the proxy only speaks the standard
ACP JSON-RPC protocol and never patches or inspects the agent binary.

```
Anthropic client ──► /v1/messages ──► acp-proxy ──► kiro-cli acp (JSON-RPC/stdio) ──► Claude models
   (x-api-key)          (SSE/JSON)      │  account pool, token isolation
                                        └─ MCP bridge (per request) exposes the caller's tools
```

The public endpoint is wire-compatible with the official Anthropic Messages API
(`POST /v1/messages`, streaming and non-streaming, tool use). The official
`anthropic` Python SDK works against it unchanged — just point `base_url` at the
proxy and use any configured `x-api-key`.

## What works (verified end-to-end)

- `POST /v1/messages` non-streaming → text completion
- `POST /v1/messages` streaming → Anthropic SSE event sequence
  (`message_start` → `content_block_delta` → `message_delta` → `message_stop`)
- Tool use: model emits `tool_use` (`stop_reason: tool_use`), caller returns a
  `tool_result`, model completes the turn — the full Anthropic turn-based loop
- Multi-turn conversations (stateless API; history replayed into one ACP session)
- Multiple `x-api-key` values; model routing (`opus`/`sonnet`/`haiku` + aliases)
- Concurrent requests multiplexed over one warm `kiro-cli` process per account
- Client-session affinity: every turn of a conversation lands on the same account
- The official `anthropic` Python SDK works unchanged against it
- **Admin console** (SolidJS on the `design/` system, phone-first liquid glass),
  served by the same binary:
  - **Overview** — accounts / logged-in / models / API-key stats, the public
    endpoint, instance MFA toggle
  - **Accounts** — live per-account health (active / logged-in / unhealthy /
    ejected), kiro **credit usage and turn counts**, login / health-check /
    password-reset / delete, add-account, and "Sync group"
  - **Playground** — pick a model and API key, stream a completion in the browser
- **Identity Center group auto-sync** — every member of the subscription group is
  brought into the pool automatically; accounts need not be listed in config.
  New members are provisioned on first login; removed members are disabled.
- **Per-account health loop** — periodic `whoami` refreshes each account's token,
  re-logs-in logged-out accounts, and **ejects** an account after N consecutive
  failures.
- Account provisioning through AWS: create Identity Center user, add to the
  subscription group, reset to a one-time password, headless-browser device-flow
  login.

## Session affinity and request logs

Every turn of one client conversation goes to the **same kiro account**. That
means the same warm `kiro-cli` process, and per-account usage stays coherent.

**Session key**: first match wins. The key is used only for routing and
logging. It never goes into a prompt or the kiro-cli environment.

1. `X-Claude-Code-Session-Id` header (Claude Code sends it on every request)
2. `X-Session-Id` header (generic opt-in)
3. the session id inside `metadata.user_id`. Claude Code ≥2.1 sends a JSON
   string `{"device_id","account_uuid","session_id"}`; older versions send
   `user_…_account_…_session_<uuid>`
4. `metadata.user_id` itself
5. `fp:` + sha256(API key name, system prompt, first user message). Stateless
   clients replay history, so every turn of a conversation hashes the same.

**Routing** (`kiro.Pool.AcquireFor`): if the session is pinned to an enabled
account that isn't cooling down and has a free slot, that account serves it.
Otherwise the request goes to the least-loaded account: healthy first, then
fewest in-flight sessions, then fewest pinned sessions, then a rotating
tie-break. The session is re-pinned to that account. A profileArn
cooldown/failover therefore moves the whole session. Pins slide with a TTL
(`kiro.sessionAffinityTTL`, default 12h). They are kept in memory, persisted in
Postgres, and restored at startup.

**Request log**: every `/v1/messages` request is recorded with its API key name,
session key and how it was derived, kiro account, ACP session id, model, stream
flag, stop reason, tokens, credits, latency, attempts/failovers and error. The
`dependencies.db` Postgres DSN is optional. Without it, or while it's
unreachable, logs live in a bounded in-memory ring and affinity lives only in
memory. Migrations run at startup, and rows older than `logs.retention`
(default 720h) are pruned hourly. The console's **Logs** page (`/logs`) shows
requests and sessions → accounts. Tap a kiro user to see its credits detail.

Admin API: `GET /admin/api/logs?session=&account=&status=ok|error&from=&to=&before=&limit=`,
`GET /admin/api/sessions?account=&q=&limit=&offset=`, `GET /admin/api/routing`,
`GET /admin/api/accounts/{id}/credits?range=24h|7d|30d`.

## Layout

```text
backend/   Go server (module github.com/heisnash/acp-proxy)
  cmd/server          entrypoint + config/account seeding
  internal/config     YAML config (env-expanded)
  internal/store      AES-GCM sealed account store (accounts.json)
  internal/idc        Identity Center: create user, group, list members, reset pw, MFA
  internal/kiro       ACP client, session, MCP bridge, account pool, health, device login
  internal/anthropic  Anthropic Messages types + ACP translation
  internal/server     HTTP API, API-key auth, session keys, admin API, group sync, embedded SPA
  internal/reqlog     request log + session-affinity persistence (Postgres via common-go, memory fallback)
  internal/web        embeds the built SPA (frontend/dist/client) with SPA fallback
frontend/  SolidJS admin console on the design/ system (Vite 8, Tailwind v4)
  src/api/acp.ts      admin + /v1 client
  src/routes/         index (overview), accounts, logs, playground
  src/components/app/ TokenGate
charts/    Helm chart (StatefulSet + optional per-pod EBS PVC, Service, HTTPRoute, Secret/ConfigMap)
scripts/   build-frontend.sh (SPA → embed dir), check-no-secrets.sh, IRSA policy
.github/   CI: secret scan, tests, arm64 image + chart publishing
```

## Build (single binary with embedded UI)

```bash
./scripts/build-frontend.sh          # builds the SPA into backend/internal/web/dist
cd backend && go build ./cmd/server  # embeds the SPA into the binary
```

## Run locally

```bash
cd backend
export ACP_API_KEY=sk-your-key
export ACP_ADMIN_TOKEN=your-admin-token
go run ./cmd/server -config configs/config.yaml
```

Example request:

```bash
curl -s localhost:8080/v1/messages \
  -H "x-api-key: $ACP_API_KEY" -H "content-type: application/json" \
  -d '{"model":"claude-opus-5.5","max_tokens":256,
       "messages":[{"role":"user","content":"Hello"}]}'
```

Official SDK:

```python
import anthropic
c = anthropic.Anthropic(api_key="sk-your-key", base_url="http://localhost:8080")
print(c.messages.create(model="claude-opus-5.5", max_tokens=64,
      messages=[{"role":"user","content":"hi"}]).content[0].text)
```

## How kiro is used (standard ACP only)

- One `kiro-cli acp --agent-engine v2 --agent acp-proxy --trust-all-tools`
  process per account, each under a fully isolated `HOME`
  (`<dataDir>/accounts/<id>/home`) so credential stores, settings, logs and
  sessions never cross accounts.
- A custom agent (`acp-proxy`) with `tools: ["@kp"]` makes the model a pure LLM
  passthrough: it sees only the tools the caller sent this request, surfaced
  through the per-request MCP bridge, and none of kiro's built-in tools.
- Each request creates a fresh ACP session, sets the resolved model, sends the
  prompt, streams `agent_message_chunk` updates, and deletes the session.
- Token rotation: a health loop runs `kiro-cli whoami` per account (which
  refreshes the access token from the refresh token); logged-out accounts are
  re-logged-in via the device flow with headless-Chromium approval.

## Adding a non-kiro ACP endpoint

The ACP client (`internal/kiro/acp.go`, `session.go`) speaks the standard ACP
JSON-RPC protocol over stdio. Any agent that implements `initialize`,
`session/new`, `session/prompt` and `session/update` notifications can be driven
by it; swap the process `bin`/`args` in the pool config. Kiro-specific pieces
(device-flow login, Identity Center provisioning) are isolated in
`login.go`/`browser.go`/`internal/idc` and are not required for a generic ACP
backend.

## Deploy

Published artifacts (built by `.github/workflows/release.yml` from this repo):

- Image `ghcr.io/heisnash/acp-proxy:<version>` (linux/arm64): the Go server,
  headless Chromium and `kiro-cli` (pinned + sha256-verified in
  `backend/Dockerfile`). It carries **no credentials**; everything secret comes
  from the release's Secret / values.
- Chart `oci://ghcr.io/heisnash/charts/acp-proxy --version <version>`.

The chart targets Kubernetes with Gateway API (Envoy Gateway). Identity Center
provisioning needs an IRSA role with `scripts/irsa-policy.json`.

```bash
helm upgrade --install acp-proxy oci://ghcr.io/heisnash/charts/acp-proxy \
  --version 0.3.0 -n acp-proxy --create-namespace \
  --set host=acp-proxy.example.com \
  --set irsaRoleArn=arn:aws:iam::123456789012:role/acp-proxy \
  --set secrets.adminToken=$(openssl rand -hex 32) \
  --set secrets.storeKey=$(openssl rand -hex 32) \
  --set 'secrets.apiKeys={sk-key-1}'
```

Keep the account logins across pod restarts with a per-pod EBS volume
(`--set persistence.enabled=true --set persistence.createStorageClass.enabled=true`,
plus `zoneSpread=true` for multi-replica). Postgres, Redis and OIDC are optional
DSNs under `dependencies.*` (pass passwords through `secrets.dbDSN` or your own
Secret, never a committed values file). `helm show values` lists every option.

### Releasing

Bump `version`/`appVersion` in `charts/Chart.yaml`, merge to `main`, then push a
tag `vX.Y.Z` matching it. CI scans the tree for credentials, runs the tests,
builds the arm64 image on a GitHub arm runner and pushes the image and chart to
GHCR. Pushes to `main` publish `:main` and `:sha-<short>` images.

## Security

No credentials live in this repository, the image, or the chart defaults:
API keys, the admin token, the store key and the DB/Redis/OIDC DSNs are supplied
at deploy time. `scripts/check-no-secrets.sh` (run in CI) fails the build if a
DSN with an inline password or a cloud/private key appears in a tracked file.
Keep environment-specific values files out of git (`/deploy/` is ignored).

## Status and backlog

Current architecture, data storage and the improvement backlog: [`docs/STATUS.md`](docs/STATUS.md).
