# Solid 2.0.0-rc.20 → 2.0.1 (stable)

Done 2026-11-18, following the workspace record `foundation/design/docs/upgrades/solid-2.0.1.md`
(what changed between rc.20 and 2.0.1, the procedure, best practices). This file only lists what
was specific to this console.

## Versions

| package | before | after |
| --- | --- | --- |
| `solid-js` | `2.0.0-rc.20` | `2.0.1` |
| `@solidjs/web` | `2.0.0-rc.20` | `2.0.1` |
| `@solidjs/router` | `2.0.0-next.43` | `2.0.0` |
| `@solidjs/vite-plugin` | `3.0.0-next.55` | `3.0.1` (brings `@solidjs/compiler` 2.0.1; `@solidjs/babel-plugin` leaves the tree) |
| `@solidjs/testing-library` | `1.0.0-rc.2` | unchanged (npm `latest` is the Solid 1 line) |

All exact pins. `npm ls solid-js @solidjs/signals @solidjs/compiler` shows one version each.
`--legacy-peer-deps` is gone from `scripts/build-frontend.sh` and `frontend/Dockerfile`: a clean
`npm ci` of package.json + lock succeeds on 2.0.1.

## Code changes

Neither defect is new in 2.0.1. Both were already on rc.20 and on the live site, but the first
one hid the second from the dev crawl.

- **`createLoad` (`src/api/acp.ts`) aborted every page under `vite dev`.** Its first fetch called
  `setLoading(true)` synchronously in the calling component's body, which throws
  `REACTIVE_WRITE_IN_OWNED_SCOPE` in dev. Production strips the check, so only `vite dev` was
  broken. Now the first fetch skips that write (`loading` starts true) and runs under `untrack`:
  the arguments the fetch thunk reads (`props.id`, `range()`) are a one-time snapshot, and
  `reload()` reads them again later. `/logs` got the same treatment for its first load.
- **Every `/logs` filter applied the previous click.** Handlers did `setView(id); reload()`, and
  `reload()` read `view()`, `account()`, `status()`. Solid 2 batches writes until the microtask,
  so those reads returned the old value. The URL and the request were one click behind for the
  Requests/Sessions tab, the status filter, the account select and the credits range. Both
  `reload()`s now call `flush()` first.

The shared `components/ui/DeferredPanel.tsx` was identical to the template's version before
`42e9b10`, so it was synced to the template. No route here renders it.

## Verification

- `tsc --noEmit`, `vite build`, `check-locales`, `check-css`: identical to an rc.20 baseline
  worktree. There are no vitest files.
- Dev crawl of every route at 393 and 1440px, with the admin API stubbed from captured live
  responses: rc.20 baseline 30 × `REACTIVE_WRITE_IN_OWNED_SCOPE`. On 2.0.1 before the fixes,
  `REACTIVE_WRITE_IN_OWNED_SCOPE` plus 14 × `STRICT_READ_UNTRACKED`. After the fixes, 0
  diagnostics and 0 errors. The production preview crawl is clean.
- Interaction checks: tabs, status filter, account select, search, refresh, credits sheet and
  its range, accounts refresh, overview MFA. All 10 commit in dev and production. Before the
  `flush()` fix, 3 of them failed the same way on the rc.20 production build.
