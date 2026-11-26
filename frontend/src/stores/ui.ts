import { createEffect, createMemo, createRoot, createSignal, onCleanup } from 'solid-js';

/**
 * Sidebar store — the desktop rail's collapse state and the mobile drawer.
 *
 * Two independent pieces of UI state, kept in one store because they contradict each other
 * and something has to know it: `collapsed` is the 72px icon rail, a DESKTOP affordance,
 * and `mobileOpen` is the full-width drawer that replaces the rail below `lg`. `Sidebar`
 * renders `collapsed() && !mobileOpen()` for exactly that reason — an open drawer is always
 * full width, whatever the rail's state says.
 *
 * Nothing here persists. A rail someone collapsed in one session should not surprise them
 * with a different-shaped app on the next visit, and it is one click to get back.
 *
 * ── Two v1 defects the v2 shape removes ───────────────────────────────────────
 *
 * v1 collapsed the rail from a `resize` listener that only ever collapsed:
 *
 *     const checkScreenSize = () => { if (window.innerWidth < 1024) setCollapsed(true); };
 *     window.addEventListener('resize', checkScreenSize);
 *
 * 1. **It re-collapsed on every resize event, not on crossing the breakpoint.** On iOS
 *    Safari a `resize` fires when the URL bar collapses during a scroll — and this app is
 *    now a scrolling document, which is what makes that happen at all — so a rail the
 *    reader had expanded below 1024px folded itself again a moment later, with a scroll as
 *    the apparent cause. A `matchMedia` change listener fires only when the answer to the
 *    question CHANGES, which is the question actually being asked.
 * 2. **Wide again stayed collapsed.** Nothing expanded the rail on the way back up, so a
 *    window dragged narrow and wide again kept the icon rail with no way to tell why.
 *
 * Both are gone because the state is DERIVED rather than pushed:
 *
 *     collapsed = chosen ?? !wide
 *
 * `chosen` is null until the reader clicks the toggle, so "narrow means the icon rail" is
 * the default rather than an assignment, and it cannot fight an explicit choice. Same shape
 * as `stores/theme.ts`'s `chosen ?? (systemDark ? …)`, and for the same reason.
 */

/**
 * Below this the rail DEFAULTS to the icon strip; at or above it, to the labelled rail.
 *
 * ── It is `xl`, not `lg`, and the difference is the whole four-mode table ──────
 *
 * The nav has four modes and each belongs to a width (see `Sidebar`'s header for the table).
 * Two of them are the rail in the flow and two are a drawer over the page, and the two
 * boundaries are decided in different places:
 *
 *   · WHETHER the rail is in the flow at all is `lg` (1024), and it is decided in CSS — the
 *     `lg:sticky` / `fixed` pair in `Sidebar`. No JavaScript is involved and none should be;
 *   · WHICH rail you get above that line is this query, `xl` (1280), and it has to be JS
 *     because it is only a DEFAULT: the reader's own toggle overrides it, and CSS cannot hold
 *     a preference.
 *
 * It was `lg` here, which made this query and the `lg:` variants one decision — and that is
 * exactly what hid the collapsed rail: below 1024 the rail is a drawer, so "narrow means the
 * icon strip" only ever applied at widths where there was no rail to apply it to. The icon
 * rail was reachable by an explicit click and by nothing else. At `xl` the default finally
 * describes a width that renders it: 1024–1279 gets 72px of glyphs beside the content, which
 * is the range where 280px of labels leaves a card too little room.
 *
 * A media QUERY rather than a width, so the comparison lives in one place.
 */
const WIDE_QUERY = '(min-width: 1280px)';

function matchesWide(): boolean {
  // No `matchMedia` under the prerender pass. `true` there means the shell is generated
  // with the rail expanded, which is the desktop-first shape of the document.
  //
  // Moving this query from `lg` to `xl` does NOT introduce a first-paint flash at 1024–1279, and
  // the reason is worth recording because it is the first thing that looks wrong about it: the
  // prerendered `index.html` is 3 kB of boot markup with no `<nav>` in it (checked), so the shell
  // has never been in the static document. The first CLIENT paint reads `matchMedia`
  // synchronously, right here, and therefore already knows which rail to draw.
  return typeof window === 'undefined' || !window.matchMedia || window.matchMedia(WIDE_QUERY).matches;
}

function createSidebarStore() {
  /** An explicit click on the rail's toggle. `null` means "let the viewport decide". */
  const [chosen, setChosen] = createSignal<boolean | null>(null);
  const [wide, setWide] = createSignal(matchesWide());
  const [mobileOpen, setMobileOpen] = createSignal(false);
  /**
   * True for the length of the drawer's close, and only then.
   *
   * ── Why a state for a 300ms window ────────────────────────────────────────────
   *
   * A drawer's exit needs a window, and two separate things here need it for the same 320ms.
   *
   * The PAGE's slide is animated by a `transition` that must NOT exist at rest: WebKit promotes an
   * element with a transform-like transition to its own compositing layer, and a `backdrop-filter`
   * inside a promoted layer samples that layer instead of the page — which cost the phone toolbar its
   * translucent status band on iOS once already, and every glass card on a page sits inside the box
   * that slides. So the transition is declared only while the drawer is open OR closing, and this flag
   * is the second half of that: without it the page would snap home while the panel slid out.
   *
   * The PANEL is `display: none` at rest, for the tab order and the accessibility tree. Applied on the
   * same tick as `mobileOpen()` goes false it would delete the box before it could travel, so it waits
   * on this flag too.
   *
   * `Sidebar` publishes it as `data-nav-hiding`; `Layout` and `Toolbar` read that. The retired push
   * read a `[data-nav-closing]` twin of this flag out of the shared `styles/index.css` and moved the
   * whole content column with it; that rule is gone from every app here, which is why these two names
   * are deliberately not those two (`docs/phone-nav-upgrade.md`).
   *
   * A timer, which is the one place in this store that has one. It is cleared before being re-armed,
   * so a reader who opens and closes twice quickly cannot leave a stale flag behind.
   */
  const [closing, setClosing] = createSignal(false);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia(WIDE_QUERY);
    const onChange = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener('change', onChange);
    onCleanup(() => mq.removeEventListener('change', onChange));
  }

  const collapsed = createMemo(() => chosen() ?? !wide());

  /**
   * Crossing to a wide viewport closes the drawer.
   *
   * v1 left it open: rotate a phone to landscape past 1024px with the drawer showing and
   * the desktop rail appeared beside a full-height scrim, with `[data-scroll-lock]` still
   * on the document — a page that could not be scrolled and a dimmed layer with no visible
   * owner. The drawer is `lg:hidden`, so CSS had already hidden the thing that would have
   * explained it.
   *
   * `defer: true` because the first run would otherwise write a signal that is already
   * `false`, and the effect exists for the TRANSITION rather than for the state.
   */
  createEffect(
    () => wide(),
    (isWide) => {
      if (isWide) setMobileOpen(false);
    },
    { defer: true },
  );

  /**
   * Toggle the rail. This is what makes `chosen` non-null — from here on the viewport no
   * longer decides, which is the intended reading of a deliberate click.
   *
   * The UPDATER form is not a style preference in v2. Writes are batched to the microtask
   * queue, so `setChosen(!collapsed())` would read the pre-flush value: two toggles
   * dispatched in one tick (a click plus a synthesised keydown, a test firing both) would
   * both compute the same "next" state and the second would be a no-op instead of undoing
   * the first. Reading `prev` inside the setter sees the queue's own value.
   */
  const toggle = (): void => {
    setChosen((prev) => !(prev ?? !wide()));
  };

  const expand = (): void => {
    setChosen(false);
  };

  const collapse = (): void => {
    setChosen(true);
  };

  /**
   * Hand the rail back to the viewport — forget the explicit choice.
   *
   * Not called by anything in the template, and deliberately kept: it is the only way to
   * undo a `toggle()`, and without it the reader's first click permanently opts them out of
   * the responsive default for the rest of the session. A settings row that resets the
   * layout wants this.
   */
  const followViewport = (): void => {
    setChosen(null);
  };

  const toggleMobile = (): void => {
    setMobileOpen((prev) => !prev);
  };

  const closeMobile = (): void => {
    /* Only mark a close that had something to close. Every nav row calls this on a desktop too,
       where the flag would be a 300ms transition on a column that never moved. */
    if (mobileOpen()) {
      clearTimeout(closeTimer);
      setClosing(true);
      /* 320ms against the 300ms transition: the flag has to outlive the animation, or the transition
         it authorises is removed mid-flight and the column jumps to its end position. */
      closeTimer = setTimeout(() => setClosing(false), 320);
    }
    setMobileOpen(false);
  };

  /**
   * Close the drawer AFTER the navigation it accompanies has landed.
   *
   * Every route renders `Layout` itself, so a navigation remounts the shell — and a fresh element
   * renders at its final state, which is why closing the drawer in the same tick as a nav row's click
   * produced no animation at all: the new `Sidebar` simply appeared closed. Deferring by a frame lets
   * the new shell mount with the drawer still open (this store is a singleton, so `mobileOpen`
   * survives the remount) and then animate it out over the page that just arrived — which is the
   * order a native app does it in.
   *
   * TWO nested `requestAnimationFrame`s, and the second one is not superstition. A rAF callback runs
   * BEFORE the frame it belongs to is painted, so a single one flips the state in the same paint as
   * the remount: both values land at once and there is nothing to transition from. Measured exactly
   * that way — `280px → none` with no frames in between. The inner rAF runs on the FOLLOWING frame,
   * by which time the pushed position has been painted and the browser has something to animate away
   * from.
   *
   * `setTimeout(0)` is the wrong tool for the same reason in reverse: it fires after the current
   * task, which may still be before the paint. Frames are what this is about, so frames are what it
   * counts. Guarded for the prerender, where there is no `window`.
   */
  const closeMobileAfterNavigation = (): void => {
    if (!mobileOpen()) return;
    if (typeof window === 'undefined' || !window.requestAnimationFrame) {
      closeMobile();
      return;
    }
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => closeMobile()));
  };

  return {
    collapsed,
    mobileOpen,
    closing,
    closeMobileAfterNavigation,
    toggle,
    expand,
    collapse,
    followViewport,
    toggleMobile,
    closeMobile,
  };
}

export const sidebarStore = createRoot(createSidebarStore);
