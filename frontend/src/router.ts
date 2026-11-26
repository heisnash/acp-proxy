import { pageRoutes } from 'virtual:file-routes';
import { createRouter, intentPreload } from '@solidjs/router';
import { fileRoutes } from '@solidjs/router/fs';

/**
 * The router, built from the FILESYSTEM rather than from a hand-written table.
 *
 * ── What this replaces, and why it is not just a translation ──────────────────
 *
 * v1 declared every route by hand in `App.tsx`. Two of those declarations were a
 * documented bug: `/workspace` and `/workspace/:tab` looked equivalent to one optional
 * segment and are not — the router treats them as two branches, so every bare↔tab
 * navigation REMOUNTED the page, reset its signals and re-fired its queries. The fix in v1
 * was to remember not to do it. Here `workspace/[[tab]].tsx` is one file that can only
 * produce one entry, so the shape that caused it is unreachable.
 *
 * ── `base` must have its trailing slash stripped ──────────────────────────────
 *
 * `import.meta.env.BASE_URL` always ends in `/` (it is `/` at the domain root and `/repo/`
 * for a sub-path build). The router wants a base with no trailing slash: pass it raw and
 * every path gains a double slash, which matches nothing and sends the whole app to the
 * catch-all. This is the one line that makes `VITE_BASE=/repo/` work.
 */
export const Router = createRouter({
  base: import.meta.env.BASE_URL.replace(/\/$/, ''),
  routes: fileRoutes(pageRoutes),
  /*
   * Warm a route's code on hover, focus or touchstart, so the click lands on a chunk that is
   * already loading. Every page here is a lazily imported chunk, and without this a nav click
   * paid the chunk fetch and THEN the page's first RPC, in series.
   */
  preloadLinks: intentPreload(),
});

/**
 * Typed path builders, derived from the generated `file-routes.d.ts` tuple.
 *
 * `paths.workspace(tab)` beats a template literal at exactly one thing, and it is the
 * thing that broke twice in v1: a nav entry whose `href` has no matching route. There it
 * was caught by a dev-only cross-check that warned in the console; here a wrong path does
 * not compile. `fileRoutes({ types: true })` regenerates the declaration as routes come
 * and go, so this stays honest without anyone maintaining it.
 */
export const { paths } = Router;

/** The base path without its trailing slash: '' at the domain root, '/acp-proxy' under a prefix. */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/**
 * An in-app path as a real `href`: prefixed with the base path the app is served under.
 *
 * `navigate()` and `paths.*()` take base-free route paths (the router adds the base), but a
 * plain `<a href>` is resolved by the BROWSER against the domain root — `/playground`
 * under a `/acp-proxy/` mount points out of the app (and the router does not intercept a
 * link outside its base, so the click is a full load of the wrong URL). Every anchor to an
 * app route goes through this; `href('/')` is the base itself.
 */
export const href = (path: string): string => `${BASE}${path}`;

/**
 * The inverse: a location pathname as a base-free route path (`/acp-proxy/logs` → `/logs`,
 * the base itself → `/`). `useLocation().pathname` INCLUDES the base under a sub-path mount,
 * so anything comparing it with route paths (the nav's active state) must strip it first —
 * at the domain root the two coincide, which is why the mismatch only shows under a prefix.
 */
export const routePath = (pathname: string): string =>
  BASE && (pathname === BASE || pathname.startsWith(BASE + '/')) ? pathname.slice(BASE.length) || '/' : pathname;
