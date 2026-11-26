import { createEffect, type Accessor } from 'solid-js';
import { useParams, useNavigate, useLocation } from '@solidjs/router';

export interface TabRouteOptions {
  /** Route prefix the tab is appended to, e.g. `/workspace`. No trailing slash. */
  base: string;
  /** Valid tab ids, in display order. The first is the default. */
  tabs: readonly string[];
  /**
   * Name of the route parameter carrying the tab, when it is not `:tab`.
   *
   * `settings/[[section]]/[[panel]].tsx` is the case this exists for. The param name
   * never appears in the URL, so it looks cosmetic — but this hook reads
   * `params[param]`, and reading `params.tab` on a route that declares `:section?`
   * yields `undefined` on every load. The symptom is not an error: the tab silently
   * falls back to the first one, so a pasted deep link opens the wrong section and a
   * refresh loses the reader's place. Match this to the FILE NAME's bracket.
   */
  param?: string;
  /**
   * Treat any unrecognised first segment as a DETAIL route and leave the URL alone.
   * Pass this on a section that also serves `/{base}/thing/:id`.
   *
   * Off by default because it changes what an unknown segment means: with it on, a typo
   * in a tab id lands on a detail view for a thing that does not exist rather than being
   * corrected to the first tab.
   */
  allowDetailRoutes?: boolean;
  /**
   * Treat `{base}` with NO segment as a place of its own: `tab()` returns `''` and the
   * URL is left exactly as it is.
   *
   * Off by default, because for a plain tabbed page a bare `{base}` is a URL with no tab
   * in it and the right move is to name the default one in the address bar.
   *
   * On for a page whose narrow layout has a ROOT SCREEN — a list of sections that each
   * open one of the tabs, which is what `/settings` is on a phone. The root needs a URL
   * so that back, refresh and a shared link all land on it, and the redirect would take
   * it away.
   *
   * `tab()` can therefore be `''`, which is not one of `tabs`. A consumer that passes it
   * straight to a lookup gets `undefined` rather than a default, so decide explicitly
   * what the empty case renders.
   */
  allowRoot?: boolean;
}

export interface TabRoute {
  /** The active tab id. Always one of `tabs` — or `''` under `allowRoot`. */
  tab: Accessor<string>;
  /**
   * Select a tab. Hand this to `onTabChange`.
   *
   * `selectTab('')` navigates to the bare `base`, which is the root screen under
   * `allowRoot` and a redirect straight back to the first tab without it.
   */
  selectTab: (id: string) => void;
  /** True when the path is a detail route rather than a tab (see the option). */
  isDetailRoute: Accessor<boolean>;
}

/**
 * useTabRoute — the tab selection IS the URL.
 *
 * A tab is a PLACE, so it belongs in the address bar: linkable, bookmarkable, survives a
 * refresh, and browser back/forward moves between tabs. This was hand-written in ten
 * components across the repo's consoles before it was extracted, and the copies had
 * drifted in ways that mattered.
 *
 * ── What changed from v1, and why it is a redesign rather than a port ──────────
 *
 * v1 held the tab in a `createSignal` and kept it in step with the URL. Two states for one
 * fact needs a synchronisation rule, and the rule was subtle enough to document at length:
 * exactly ONE direction could be reactive (URL → signal, in an effect), the comparison
 * inside that effect had to read the signal through `untrack`, and `selectTab` had to
 * write the signal *and* navigate. Get any of it wrong and the observed symptom was a tab
 * that switched visually while the address bar stayed behind — or, in the case actually
 * measured on `/records`, `catalog=false → true → false → true` inside 3ms, invisible on
 * screen because the revert never painted, but every consumer keyed to the tab torn down
 * and rebuilt and every data query gated on it fired TWICE per click.
 *
 * There is no signal here. `tab()` is DERIVED from `params`, so the URL is the only state
 * and the loop that bug lived in cannot be written:
 *
 *   URL → view    a derivation, recomputed when the param changes
 *   view → URL    `navigate()`, which changes the param, which recomputes the derivation
 *
 * That deletes the `untrack`, the write-then-navigate pair and the "one reactive
 * direction" rule together. What survives is the ONE effect that genuinely has a job of
 * its own: normalising a URL that names no tab, which is a navigation and not a
 * synchronisation.
 *
 * ── `replace: true`, always ──────────────────────────────────────────────────
 *
 * Tab switches must not stack history entries, or Back walks every tab the reader visited
 * instead of leaving the page. That is what someone pressing Back after clicking through
 * four tabs expects, and it is the behaviour all ten hand-written copies agreed on.
 *
 * ── Detail routes ────────────────────────────────────────────────────────────
 *
 * A section that renders `/lakehouse/table/:id` inside its own shell has no tab param on
 * that path. Without `allowDetailRoutes`, the normalising effect sees "no tab" and
 * redirects a shared link to a table straight back to the first tab — which reads as the
 * link being wrong rather than the router. That was a live bug in one console; the guard
 * below is its fix, kept opt-in because most tabbed pages have no detail route and are
 * better served by having a mistyped tab id corrected.
 */
export function useTabRoute(options: TabRouteOptions): TabRoute {
  const params = useParams<Record<string, string | undefined>>();
  const location = useLocation();
  const navigate = useNavigate();

  const segment = () => params[options.param ?? 'tab'];
  const first = () => options.tabs[0]!;
  const known = (id: string | undefined): boolean =>
    id !== undefined && options.tabs.includes(id);

  const isDetailRoute = (): boolean => {
    if (!options.allowDetailRoutes) return false;
    const rest = location.pathname.slice(options.base.length).replace(/^\//, '');
    if (!rest) return false;
    return !known(rest.split('/')[0]!);
  };

  /**
   * The active tab, derived.
   *
   * An UNKNOWN segment reports the default tab rather than being rewritten in the address
   * bar: correcting a URL from under a reader mid-navigation is more confusing than showing
   * the default tab at a slightly wrong address, and the next click fixes it.
   *
   * `!segment()` rather than `=== undefined`: a bare `base` yields `undefined` and `base`
   * with a trailing slash yields `''`. Both are the root, and only one of them is the shape
   * a hand-typed URL arrives in.
   */
  const tab = (): string => {
    const current = segment();
    if (known(current)) return current!;
    return options.allowRoot && !current ? '' : first();
  };

  /**
   * The one effect: put a default tab in the address bar when the URL names none.
   *
   * This is not state synchronisation — `tab()` above already reports the right value —
   * it is a redirect, so that a bookmark of `/workspace` becomes `/workspace/overview`.
   * Nothing it reads is written by anything here, so it cannot re-enter: it depends on the
   * URL and on nothing else, and it navigates only when the URL has no tab at all.
   *
   * **Two arguments, and there is no choice about it.** `createEffect(compute)` with a
   * single argument is typed `never` in Solid 2 — it is not a shorthand that still works,
   * it fails to compile, and `design/docs/solidjs-v2-features.md` §8 is wrong to say
   * otherwise (recorded as an erratum in `01-migration-from-v1.md`). The split is not
   * ceremony either: the COMPUTE phase is tracked and the EFFECT phase is not, so deciding
   * the destination above and navigating below means `navigate()` cannot subscribe this
   * effect to whatever the router happens to read on the way out. v1 needed an `untrack`
   * around that call for the same reason; here the phase boundary is the untrack.
   */
  createEffect(
    () => {
      if (options.allowRoot || isDetailRoute()) return undefined;
      return segment() ? undefined : `${options.base}/${first()}`;
    },
    (target) => {
      if (target) navigate(target, { replace: true });
    },
  );

  const selectTab = (id: string): void => {
    navigate(id ? `${options.base}/${id}` : options.base, { replace: true });
  };

  return { tab, selectTab, isDetailRoute };
}
