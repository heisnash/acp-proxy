import { createSignal, onSettled, type Accessor } from 'solid-js';

/**
 * createMediaQuery — a media query as a signal.
 *
 * ── Why a page ever needs this, when Tailwind has variants ────────────────────
 *
 * For appearance, it does not: `sm:` and `@container` are better than JavaScript, because
 * they cost no re-render and cannot disagree with the stylesheet.
 *
 * This is for the case where the two widths render DIFFERENT TREES rather than the same
 * tree styled differently — a settings page that is a grouped list on a phone and a rail
 * beside cards on a desktop, a toolbar whose search is an icon on one and a field on the
 * other. Doing that with `hidden sm:block` pairs keeps BOTH trees in the document: every
 * label twice for a screen reader, two elements per anchored `id`, and two of any dialog.
 *
 * The rule of thumb: **if the difference is size, use CSS; if it is structure, use this.**
 * And prefer a container query over either when the question is "how wide is my column",
 * not "how wide is the window".
 *
 * ── Two details that were bugs in the hand-written copies ─────────────────────
 *
 * · The first value is read SYNCHRONOUSLY, at setup. Reading it after mount renders one
 *   frame of the wrong shape and then swaps, which on a phone is a visible flash of the
 *   desktop layout.
 * · The listener is registered once and torn down on cleanup, so a component that mounts
 *   and unmounts repeatedly does not leak one listener per mount.
 *
 * ── The v2 shape: `onSettled`, and its return value IS the cleanup ────────────
 *
 * v1 wrote `onMount(() => { …; onCleanup(fn) })`. `onMount` is gone in v2 — deleted, not
 * aliased — and `onSettled`'s contract folds `onCleanup` in: whatever the callback RETURNS
 * is the teardown. So a `return` that looks like an early exit is a silent leak here, and
 * the two shapes are indistinguishable to `tsc` because both are `() => void | (() => void)`.
 * Every branch below therefore either returns the remover or nothing at all.
 *
 * `typeof window` is guarded because `vite build` prerenders the shell in an ssr
 * environment; with no window the query is reported as MATCHING, which makes the wide
 * layout the default and is the safer of the two guesses.
 */
export function createMediaQuery(query: string): Accessor<boolean> {
  const [matches, setMatches] = createSignal(
    typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(query).matches,
  );

  onSettled(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const sync = () => setMatches(mq.matches);
    // Re-read once here as well: the value taken at setup can be stale by the time the
    // graph settles if a transition or a rotation landed in between.
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  });

  return matches;
}

/**
 * The width at or above which the SHELL is in desktop mode: the top bar shows its wide clusters
 * (search field, notifications, avatar) rather than the phone shape (one control per edge, the rest
 * in a menu). 768px, Tailwind's `md`, which is where `/settings` swaps its whole layout.
 *
 * ── Why this one IS shared, when the note below says none should be ───────────
 *
 * Because it is not a page's opinion about its own content: it is one FACT about the shell, and
 * more than one file has to act on it. The shell's top bar decides which clusters it renders; a
 * page decides whether to draw its own toolbar search and primary action, because on a phone those
 * move INTO the bar. Those two answers must be the same answer — a page hiding its search at 640
 * while the shell takes over at 768 leaves 128px with no search anywhere, and nothing reports it.
 *
 * So: one constant, one hook, named for the shell rather than for a width. Everything below still
 * stands for a page's own questions ("is my column wide enough for two columns of cards"), and
 * those keep their own queries.
 */
export const SHELL_WIDE = '(min-width: 48rem)';

/** `true` while the shell's top bar is in its desktop shape; `false` while the phone shape is. */
export function createWideShell(): Accessor<boolean> {
  return createMediaQuery(SHELL_WIDE);
}

/**
 * The width at or above which the window can hold TWO PANES side by side: a list and its detail, an
 * article and its companion, a table and its inspector. 1024px, Tailwind's `lg`, which is where the
 * nav drawer becomes a rail and where every two-column page here already splits.
 *
 * ── Why this is a shared fact and not a page's own query ─────────────────────
 *
 * Because it decides a component's PRESENTATION, and two files have to agree about it. The rule it
 * exists for is Android's, and it is the one that stops a sheet breakpoint being invented per
 * caller: a secondary surface is a modal bottom sheet while the window holds ONE pane, and becomes a
 * real side pane as soon as it holds two (`Levitate.onlyIfSinglePane`). So the page that owns the
 * layout and the component that presents the detail both ask this, rather than one hard-coding
 * `(min-width: …)` and the other a `lg:` utility that has drifted from it.
 *
 * It is a different question from `SHELL_WIDE` and deliberately a different number. That one asks
 * "does the top bar have room for its desktop clusters" (768); this one asks "is there room for a
 * second column of content" (1024). Answering both with one constant would be wrong for one of them
 * silently — which is the mistake the note below this is about.
 *
 * Phrased as `min-width` and read positively, never as a `max-width` query: `createMediaQuery`
 * reports a MATCH when there is no `window`, so a `max-width` form would put the single-pane shape
 * into the prerendered HTML and every desktop first paint would start with a sheet and swap.
 *
 * `docs/design-language.md` §6.2 and §6.4 carry the pane-count table and the argument.
 */
export const PANES_TWO = '(min-width: 64rem)';

/** `true` while the window can hold two panes; `false` while a secondary surface must be a sheet. */
export function createTwoPanes(): Accessor<boolean> {
  return createMediaQuery(PANES_TWO);
}

/*
 * Beyond that one, there is deliberately NO shared `WIDE_QUERY` constant. The pages switch at different
 * widths on purpose — `/settings` swaps its whole shape at `md` (768), where a toolbar only
 * needs to collapse its search at `sm` (640) — and one constant covering both would be
 * wrong for one of them silently. Each caller names its query beside the `sm:`/`md:`
 * utilities it has to agree with.
 */
