# design — the frontend migration, as a work list

`frontend/` (SolidJS 1.9 + Kobalte + `index.html` + `src/pages/`) is being rebuilt here on the
Solid 2 start template. **The logic is re-derived, not copied**: every `.ts`/`.tsx` file is written
against the v2 primitives in [`docs/solidjs-v2-features.md`](docs/solidjs-v2-features.md). The
stylesheet is copied verbatim, and `public/` is already in place and byte-identical to
`frontend/public/`.

Four constraints this list is written under, all of them the user's:

1. **`package.json` is frozen.** No new dependency, no downgrade, and **no new npm script** — so
   the gates live in `scripts/*.mjs` and are invoked directly, not through `npm run`.
2. **No new HTML file.** `src/Document.tsx` is the document; there is no `index.html` and no mount
   file. (Verified: an inline `<script innerHTML>`, a `<style>`, a font `<link rel=preload>` and
   `<html lang class>` all survive into the prerendered `dist/client/index.html`.)
3. **The project's shape is the template's.** `src/routes/` is the router — `src/pages/` does not
   come across under that name.
4. **The router's URL table and `public/` must match `frontend/` exactly.**

Verification is `npx tsc --noEmit`, `npx vite build`, `node scripts/check-css.mjs`,
`node scripts/check-locales.mjs`, and a browser pass against the deployed site.

---

## Phase 1 — skeleton (nothing renders yet)

- [x] **`tsconfig.json`** — add `paths: { "@/*": ["./src/*"] }` (TS 7 has no `baseUrl`, and a
      `paths` entry must start with `./`), `strict` extras frontend relies on
      (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess` if frontend sets them),
      `types: ["vite/client"]` kept.
- [x] **`src/vite-env.d.ts`** — `__BUILD_ID__` / `__MOCK_ID__` declarations, `virtual:file-routes`
      reference. (`file-routes.d.ts` at the root is generated; do not hand-edit.)
- [x] **`vite.config.ts`** — keep the template's three plugins and `test` block; add
      `base: process.env.VITE_BASE ?? '/'`, the `@` alias, `define` for the two content stamps,
      `build.minify: 'oxc'`, `build.cssTarget: ['chrome111','safari16.4','firefox113']`
      (**older than `target`, or Lightning CSS deletes every `-webkit-backdrop-filter`**),
      `build.cssMinify: 'lightningcss'`, `assetsDir`, the `assets/[name]-[hash]` output names,
      and `rollupOptions.optimization.inlineConst: false` (msw's 64 kB trie ships 3× without it).
- [x] **`distFixups()` plugin** — hoist `mock/mockServiceWorker.js` to the client root, emit
      `404.html` + `.nojekyll`. **`closeBundle` fires once per environment** with that
      environment's `outDir` (`dist/client`, then `dist/server`): read `outDir` from
      `configResolved`, never append `/client`, and act only on the client environment. Getting
      this wrong produced a green build with no worker and no `404.html`.
- [x] **`src/Document.tsx`** — the boot document: `<html lang>` (locale-synced at runtime), the
      anti-FOUC theme script, the aurora/glass first-paint style, the icon-font preload, the
      boot loader with its four deliberate details (200ms reveal delay, negative margins rather
      than `translate`, the watchdog, dismissal outside `requestAnimationFrame`), the
      `<title>`/favicon. Prose lives in TSX comments, which the compiler drops — so
      `stripBootComments` is not needed and `transformIndexHtml` (which never fires in start
      client mode) is not relied on.
- [x] **`src/styles/index.css`** — copied verbatim from `frontend/src/styles/index.css`; imported
      from `src/App.tsx`. Delete the scaffold's `src/App.css`, `src/logo.svg`,
      `src/components/Counter*`.
- [x] **`src/router.ts`** — `createRouter({ base: BASE_URL.replace(/\/$/,''), routes: fileRoutes(pageRoutes) })`,
      re-exporting `paths`. The trailing slash MUST be stripped.
- [x] **`scripts/check-css.mjs`**, **`scripts/check-locales.mjs`** — ported from `frontend/scripts/`,
      reading `dist/client` instead of `dist`.

## Phase 2 — `src/lib/` (9 files, no rendering)

- [x] `translate.ts` — `tr()` + `registerCatalogue()` + `formatLocale()`. Unchanged in shape: this
      is what keeps `ui/` and `lib/` free of `@/stores/i18n`.
- [x] `utils.ts` — `cn()` with the `extendTailwindMerge` font-size list (**a new `--text-*` token
      must be added to that list in the same commit**), `formatRelativeTime` reading its plural
      units from the dictionary.
- [x] `useMediaQuery.ts` — `onMount` → `onSettled` with a returned cleanup. First value still read
      synchronously at setup.
- [x] `stream.ts` — the Connect contract, verbatim in shape (field numbers stay in the comments).
- [x] `streamClient.ts` — `RPC_BASE = ${BASE_URL}mock/`; `setStreamLanguage` stays a registered
      accessor.
- [x] `createStreamQuery.ts` — **the largest rewrite**: `createResource` → `createMemo` returning a
      Promise, `.loading` → `isPending(() => …)`, refetch → `refresh()`. One Request/one Response
      per list preserved; the request COUNT is the thing no gate can see.
- [x] `createSubmit.ts` — → `action(function* () { … yield …; refresh(…) })`, with
      `createOptimistic` where a form has something to show optimistically. The only generator in
      the codebase.
- [x] `useTabRoute.ts` — exactly one direction reactive (make both and the tab moves while the
      address bar lags). Now sits over `/:tab?` single-route paths, so the bare-path normalisation
      no longer risks a remount.
- [x] `notificationStyles.ts` — type→icon/tone map; imports a TYPE from `stores/notifications`.

## Phase 3 — dictionary and stores — **done**

- [x] `src/locales/en.ts` — the i18n contract; `MessageKey` derives from it. No `en.json`, ever.
      One of only two files carried over UNCHANGED (the other is `lib/stream.ts`), because its
      other half — `public/assets/locales/zh.json` and `scripts/check-locales.mjs` — is frozen.
- [x] ~~`src/lib/i18nFlatten.ts` (new, ~60 lines)~~ — **not written, and that is the finding.**
      Replacing `@solid-primitives/i18n` REMOVED code rather than adding it. The dictionary is
      exactly two levels (`section.key`), so `stores/i18n.ts` splits the key on its FIRST dot and
      indexes twice; there is no `flatten()`, no second flattened copy of the dictionary in memory,
      and v1's nested-vs-dotted shadowing trap is unrepresentable rather than commented around.
      `MessageKey` is a template-literal type over the two levels, which also makes `t('nav')` — a
      section, not a message — a compile error where `flatten` let it render `[object Object]`.
- [x] `stores/i18n.ts` — `createResource` → `createMemo` returning the fetch Promise, with the
      content-type guard, the `?v=__BUILD_ID__` stamp, the English short-circuit, the overlay-only
      catalogue registration and the `<html lang>` sync (now `createEffect(compute, effect)`, not a
      memo read for its side effect). **No `loadingValue`**: the first read of a non-English
      catalogue suspends to `App.tsx`'s `<Loading>`, which is what deletes v1's `localeReady()`
      promise/`createRoot`/dispose dance. A locale SWITCH does not suspend — v2 shows the stale
      value and reports `isPending`.
- [x] `lib/translate.ts` — `interpolate` is now exported, so `t()` and `tr()` share one `{{ }}`
      implementation. Two copies is how a translated string and its English default end up
      disagreeing in one locale only.
- [x] `stores/theme.ts` — four themes, ~19 CSS variables each, `html.dark` toggle. `applyTheme()`
      was called from three places in v1; it is now ONE `createEffect` over a derived theme, so
      `initTheme()` (an imperative call v2 has no mount file to make) is gone and the
      `app-theme-change` event cannot be forgotten. "An explicit choice beats the OS" is structural
      — `chosen ?? (systemDark ? 'dark' : 'blue')` — instead of a `localStorage` re-read inside the
      media-query handler.
- [x] `stores/settings.ts` — `localStorage`; the single source of `language`. v1's
      `persist(set)` wrapper read all six signals back and is **broken in v2** (batched writes:
      the first edit is lost, every later one persists a step behind). Persisting from an effect's
      COMPUTE phase makes the stale read unreachable rather than merely avoided.
- [x] `stores/ui.ts` — sidebar collapse + mobile drawer. Two v1 defects fixed by deriving from a
      `matchMedia` signal instead of a `resize` listener: the rail no longer re-collapses when iOS
      Safari's URL bar fires a resize mid-scroll, and it expands again on the way back up. Crossing
      to wide now closes the drawer, which v1 left open behind a `lg:hidden` scrim.
- [x] `stores/user.ts`, `stores/notifications.ts` — the `await Promise.resolve()` backend seams
      stay; `signOut()` still holds no routing opinion. Both are async memos now:
      `user` has **no** `loadingValue` (so the shell cannot paint a blank avatar — this is what
      replaces `index.tsx`'s `await userStore.refresh()`), and **neither has `notifications`**: it
      was written with `loadingValue: []` on the reasoning that the badge must not hold the boot
      overlay, and the docs' own rule contradicts that — an empty array is a LIE about a list that
      is still loading, it keeps `isPending` false for the whole first flight, and it made
      `Header`'s and `/notifications`' skeletons unreachable. Both now suspend into a LOCAL
      `Loading` boundary, which is what keeps the badge off the boot overlay without lying.
      Reading the notifications memo IS the load, so
      v1's measured double fetch is unrepresentable, and the read/dismissed state is LAYERED over
      the server's rows rather than written into them — v1's `refresh()` resurrected everything the
      reader had read.
- [x] Two read-after-write hazards found at real call sites and fixed at the source:
      `switchTenant()` now RETURNS the tenant it switched to (v1's `TenantMenu` toasted
      `activeTenant()?.name` on the next line, which in v2 names the tenant they just left), and
      every set-from-previous write uses the updater form.

## Phase 4 — `src/components/ui/` (40 files)

The four Kobalte-backed files are rewritten on the platform; the other 36 are already Kobalte-free
and are re-derived against v2 (`onSettled`, `omit`, `class={[…]}`, `<For keyed={false}>`).

- [x] **`Button.tsx`** — plain `<button>`. `loading` must NOT set `disabled` (a disabled element
      cannot hold focus, which dismissed the dialog around it mid-request).
- [x] **`Modal.tsx`**, **`ConfirmDialog.tsx`** — native `<dialog>`: focus trap, ESC, `::backdrop`.
      Scroll lock stays `html:has([data-scroll-lock])`. The scrim **dims, it does not blur**.
- [x] **`Dropdown.tsx`** (+ `Popover`) — `Portal` + a positioning ref factory (no floating-ui in the
      dependency list): the 8 `placement` values in use, `gutter`, flip on the cross axis, and a
      transform-origin variable of our own to replace `--kb-popper-content-transform-origin`.
      Roving focus, typeahead, close-on-select, disabled-skip are ours now.
- [x] Enter/exit animation contract — `transition-discrete` + `starting:` (already proven in
      `Select`/`ActionSheet`), replacing the 30 `data-[expanded]` + 30 `data-[closed]` utilities.
- [x] Everything portaled carries `data-portal-surface`; `Modal`/`Popover`/`Dropdown` check for it
      before dismissing on outside pointerdown.
- [x] The other 36, largest first: `DataTable` (902), `SegmentedTabs` (501 — radios need BOTH
      `checked` and `attr:checked`, and no `@supports` guard), `InsetList`, `SettingsShell`,
      `DeferredPanel`, `ActionSheet`, `ExpandingSearch` (`w-0 px-0` while collapsed), `Select`
      (`sheet` prop: first-level → sheet, nested → dropdown), `Skeleton`, `Gauge`, `TextField`
      (`transition-[height,opacity,color]!` — keep `color` in the list), `Icon` (glyph as a text
      child, `BRAND_ICONS` as CSS masks), `Avatar`, `Toast`, `MonoId`, `EntityCard`, `StatCard`,
      `TabPanel`, `ListCard`, `FilterTabs`, `MenuRow`, `DeferredContent`, `Input`, `FormActions`,
      `SearchInput`, `Badge`, `IconHolder`, `Toggle`, `EmptyState`, `Logo`, `Loading`, `IconButton`,
      `Card`, `Notice`, `PageHeading`, plus `index.ts`.
- [x] `index.ts` keeps the measured list of exports with **no call site on purpose** (`Loading`,
      `MenuLabel`, `AvatarWithStatus`, `CardHeader`, `PageTitle`, `ScopeList`, `SkeletonList`,
      `StatCard`) and the three ways that measurement has gone wrong. `Loading` is `Spinner` here —
      Solid 2 exports `Loading` itself (the boundary that replaced `Suspense`), so the primitive
      gave up the name and the file also exports `LoadingOverlay`.
- [ ] **Re-count that list after Phase 6.** It is v1's measurement, taken against v1's
      `src/pages/`; until `src/routes/` exists the honest count for every export is zero, and a
      stale "no call site anywhere" heading is the sentence a cleanup pass trusts. The barrel says
      so in place of the claim, and this box is what closes the loop.

## Phase 5 — `src/components/layout/` — **done**

- [x] `nav.ts` — the single source for the sidebar AND `/search`'s index. Labels are `MessageKey`s
      resolved at render, never at import. Every `href` comes from `paths`, and the file also owns
      `matchPath()`, the one converter between the two spellings of a destination (see the next
      box but one).
- [x] `Layout.tsx` — `headerTitle`/`headerSubtitle`/`headerBreadcrumb`/`headerBack`/`showHeader`/
      `showSearch`/`headerPanel`. The DOCUMENT is the scroll container at every width; the gutter is
      padding on the content column; everything sticky names the safe area. Every route renders it
      itself rather than sitting under a layout ROUTE — the chrome props are per-page, and a layout
      route inverts their direction (the file says what that costs and when to revisit it).
- [x] `Sidebar.tsx`, `SidebarNavItem.tsx`, `Header.tsx`, `HeaderSearch.tsx`, `TenantMenu.tsx`,
      `ProfileMenu.tsx`, `index.ts` — `ProfileMenu` resets `langOpen` in `onOpenChange`, not in the
      row handlers, and `TenantMenu` does the same for `switcherOpen`. Three things changed shape
      rather than being ported: the active state is `useLinkState` instead of a hand-written
      `startsWith` (and needs `end: true` for `/`, which the primitive does NOT special-case);
      `Header` lost both of v1's notification fetches, since reading the store's memo IS the load
      and the deliberate re-read moved from an effect into the popover's open handler; and the
      mobile scrim lost `backdrop-blur-sm` — a scrim dims, it does not blur.
- [x] The nav→route cross-check, dev-only — **deleted, not ported, and this is the phase's best
      result.** `paths` is typed from the generated `file-routes.d.ts`, so a nav entry naming a
      route that does not exist is a COMPILE error: `paths.nosuchroute()` was tried and gives
      `TS2339`. v1's `SERVED_PATHS` list, its `App.tsx` comparison and its `console.warn` are all
      gone — a dev-only warning nobody was looking at, replaced by a red build.

## Phase 6 — `src/routes/` (was `src/pages/`)

URL table identical to `frontend/`, expressed in the template's convention:

| URL | file | note |
| --- | --- | --- |
| `/` | `routes/index.tsx` | dashboard archetype (Home) |
| `/landing` | `routes/landing.tsx` | standalone, no shell |
| `/showcase` | `routes/showcase.tsx` | standalone |
| `/notifications` | `routes/notifications.tsx` | |
| `/search` | `routes/search.tsx` | reactive index — an English index under a Chinese UI matches nothing |
| `/settings/:section?/:panel?` | `routes/settings/[[section]]/[[panel]].tsx` | **one** entry, one component |
| `/workspace/:tab?` | `routes/workspace/[[tab]].tsx` | one entry (frontend needed two `<Route>`s) |
| `/records/:tab?` | `routes/records/[[tab]].tsx` | one entry |
| `/collection` | `routes/collection.tsx` | the list→detail archetype |
| `/inbox` `/labels` `/github` `/gitlab` `/extensions` | `routes/<name>.tsx` | `export { default } from './collection'` |
| `*` | `routes/[...404].tsx` | |

Per route, largest first (the line count is v1's, as a size hint — these are re-derived, not ported):

- [x] `records/[[tab]].tsx` (658) — the data-grid archetype. Four v1 defects fixed in place: the
      Catalog panel stacked its placeholder ABOVE an unconditional grid, Catalog and Quotas had no
      empty state at all, the table was never told the query FAILED (so its "No matches" printed
      under the error notice — that is what `DataTable`'s `failed` prop is for, and
      `routes/collection.tsx` was missing it too), and three panels asserted `error()!` on a
      condition they had just tested. The filter count and the chip row are now ONE list.
- [x] `workspace/[[tab]].tsx` (630) — the multi-tab archetype; see its header for the five deltas.
- [x] `collection.tsx` (556) + the five re-export routes (`inbox`, `labels`, `github`, `gitlab`,
      `extensions`).
- [x] `notifications.tsx` (223) — the one page with a local `Loading` boundary.
- [x] `[...404].tsx`.
- [x] `settings/[[section]]/[[panel]].tsx` (1517) — the largest file in the project, and the one
      whose two optional segments carry the phone/wide split.
- [x] `index.tsx` (355) — the dashboard archetype (Home).
- [x] `landing.tsx` (379) + `src/components/landing/` (5 files), copy isolated in `content.ts`.
      `HeroCarousel` is the one rewritten mechanism: the progress fill's `animationend` IS the
      autoplay clock, so v1's `setInterval` and its `matchMedia` copy of the reduced-motion policy
      are both gone, along with the hover desync and the hidden-tab jumping they caused.
- [x] `showcase.tsx` (266) + `src/components/showcase/content.ts`. Two findings, both recorded in
      those files: a same-origin `#anchor` is a ROUTER navigation in v2 (`explicitLinks` defaults
      to `false`), so all five in-page links go through one handler that owns the scroll, the URL
      and `scroll: false` — and five of v1's "measured" facts had rotted, including one whose
      measurement costs a Playwright run and is therefore deleted rather than carried.
- [x] `search.tsx` (252) — the index must be REACTIVE (an English index under a Chinese UI matches
      nothing).
- [ ] Per-route `route.preload` where a page has a query worth starting early. Argued against so far
      for `collection`, `notifications`, `workspace` and `records`, each in its own header: a request
      derived from filter signals cannot exist before the component does, and a non-`query` source
      read from a preload either suspends outside a boundary or fetches twice.
- [ ] Re-measure `records`' `SkeletonTable rows={14}` against this build. The arithmetic is carried
      over from v1 (toolbar 71 + headings 45 + 10 × 61 + pager 67 = 794px, and 14 × 52 + 36 = 794),
      so it is a claim about THIS page's chrome that has not been checked here yet.

## Phase 7 — `src/mocks/`

- [ ] `browser.ts` (registers `${BASE_URL}mockServiceWorker.js`), `handlers.ts`, `engine.ts`,
      `pageToken.ts`.
- [ ] **Start the worker BEFORE the first render.** With no mount file, this is
      `createMemo(() => startMockServer())` gated by the outer `<Loading>`; a race here fails cold
      and passes on reload, which is the worst shape a bug can have.

## Phase 8 — gates, then deploy

- [ ] `npx tsc --noEmit` clean; `npx vite build` clean.
- [ ] `node scripts/check-css.mjs` — every class in the shipped HTML resolves; prefixed properties
      survive; the served font is byte-identical to the package's.
- [ ] `node scripts/check-locales.mjs` — reads `dist/client`; no key without an English counterpart;
      fails if an `en.json` appears.
- [ ] Request counts in the network panel after touching `createStreamQuery` / `useTabRoute` /
      `TabPanel` skeletons.
- [ ] `Dockerfile` — copy `dist/client`; `/assets/**` immutable with `/assets/icons/**`,
      `/assets/fonts/**`, `/assets/locales/**` and `/mock/**` carved back out to
      `must-revalidate`; `healthz`; SPA fallback.
- [ ] `charts/values/values.design.yaml`, a `deploy.sh` case (**Helm's fullname template appends the
      chart name only when the release does not already contain it, so this release's Deployment is
      the bare `design` while a console's is `<release>-design`**), a `deploy-all.sh` entry that runs
      the two gate scripts directly since `npm run` has none.
- [ ] Deploy to **https://design.nx.run**, then verify the live bundle hash against local.

## Phase 9 — the deliverable document

- [ ] `docs/01-migration-from-v1.md` — the transferable part: the v1→v2 mapping with the census
      numbers, the three errata in `solidjs-v2-features.md` found against rc.1
      (`solid-js/store` is not an export path; `pick` did not land; `onMount` is deleted, not
      aliased), the four measured build facts (per-environment `closeBundle`; `transformIndexHtml`
      never fires; `--base` does not rebase hand-written URLs in `Document.tsx`; `cssTarget` must
      stay older than `target`), what replaced Kobalte and what that cost, and the frozen-lockfile
      discipline (every caret in the scaffold already drifts).
