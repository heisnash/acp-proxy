import { createEffect, createMemo } from 'solid-js';

/**
 * popper — the ~90 lines that replace Kobalte's floating engine for this project.
 *
 * v1 got positioning from `@kobalte/core`'s popper (Floating UI underneath): twelve placements, a
 * gutter, flipping near a viewport edge, and a transform-origin variable so a panel scales out of the
 * control that opened it. v2 has no Kobalte, and this is the honest replacement — deliberately not a
 * general floating library.
 *
 * ── What it does NOT do, and why that is affordable here ──────────────────────
 *
 * No `overflow`-ancestor detection (the viewport is the only boundary), no arrow element, no
 * auto-update loop driven by `ResizeObserver`/`IntersectionObserver`, no virtual anchors. Floating UI
 * carries those because it must serve tooltips inside arbitrary scroll containers. Every floating
 * surface in this project is one of two things — a menu hanging off a toolbar button, or a panel
 * hanging off a header control — and both live in the DOCUMENT scroller (see the "the document is the
 * scroll container" note in CLAUDE.md), which is exactly the case a `scroll`+`resize` listener pair
 * covers.
 *
 * If a panel ever has to anchor to something inside a nested scroller, this is the file that needs the
 * observer, and adding it here is a smaller job than keeping a dependency for it.
 *
 * ── The one thing it does BETTER ──────────────────────────────────────────────
 *
 * `--kb-popper-content-transform-origin` gets a pixel pair — the anchor's real centre expressed in
 * the panel's own box — rather than Kobalte's keyword corner. After a viewport clamp has slid a panel
 * sideways, a keyword origin points at the corner the panel WOULD have had, so a menu near the screen
 * edge grows out of thin air a few dozen pixels from its button. The pixel form cannot drift.
 *
 * The VARIABLE NAME is Kobalte's and is kept on purpose: `styles/index.css` is shared byte-for-byte
 * with the three v1 consoles (`.origin-trigger` consumes it), so renaming it would fork the
 * stylesheet for a cosmetic gain. Same reasoning as the `data-expanded`/`data-closed` attributes in
 * `lib/topLayer.ts`.
 */

/** The placements a floating surface may ask for. Kobalte's vocabulary, minus the ones nothing used. */
export type Placement =
  | 'bottom'
  | 'bottom-start'
  | 'bottom-end'
  | 'top'
  | 'top-start'
  | 'top-end'
  | 'right'
  | 'right-start'
  | 'right-end'
  | 'left'
  | 'left-start'
  | 'left-end';

/** Distance between the anchor and the panel, in px. v1 passed `gutter={8}` at every call site. */
const GUTTER = 8;

/** Minimum distance from a viewport edge, in px. Matches the shell's own gutter. */
const EDGE = 8;

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/**
 * Place `floating` next to `anchor`, once.
 *
 * `floating` must already be `position: fixed` — the class list on the panel sets that, and `fixed`
 * is what makes the numbers here viewport coordinates, which is also what lets a panel mounted INSIDE
 * an open `<dialog>` (see `topLayerMount`) position identically to one mounted in `<body>`.
 */
export const place = (anchor: HTMLElement, floating: HTMLElement, placement: Placement): void => {
  const a = anchor.getBoundingClientRect();
  // Width/height only. Its left/top are wherever the last run put it, which is why nothing below
  // reads them.
  const box = floating.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const [requested, align] = placement.split('-') as ['bottom' | 'top' | 'left' | 'right', 'start' | 'end' | undefined];
  const vertical = requested === 'bottom' || requested === 'top';

  /*
   * Flip only when the requested side genuinely cannot hold the panel AND the opposite side is
   * roomier. Both halves matter: without the first, a menu flips while it still fits and jumps
   * between openings; without the second, a panel taller than the viewport flips into an even worse
   * position and then gets clamped anyway.
   */
  let side = requested;
  if (vertical) {
    const below = vh - a.bottom - GUTTER - EDGE;
    const above = a.top - GUTTER - EDGE;
    if (requested === 'bottom' && box.height > below && above > below) side = 'top';
    if (requested === 'top' && box.height > above && below > above) side = 'bottom';
  } else {
    const right = vw - a.right - GUTTER - EDGE;
    const left = a.left - GUTTER - EDGE;
    if (requested === 'right' && box.width > right && left > right) side = 'left';
    if (requested === 'left' && box.width > left && right > left) side = 'right';
  }

  let left = side === 'right' ? a.right + GUTTER : side === 'left' ? a.left - box.width - GUTTER : 0;

  /*
   * ── ONE pinned vertical edge, and the browser owns the rest ───────────────────
   *
   * This used to write `top` in every case, computed from `box.height` — the height the panel
   * happened to have at the instant it was placed. Nothing re-ran on a size change (see the
   * "no auto-update loop" note above), so a panel whose content grew after opening kept its top
   * and **grew downward, off the bottom of the screen**. Measured on the sidebar's tenant menu
   * (`right-end`): expanding "Switch tenant" pushed the tenant rows past the viewport, where
   * they were unreachable — the panel is `position: fixed`, so the document cannot scroll to
   * them.
   *
   * The fix is not to re-measure. It is to pin the edge the placement actually names and let CSS
   * decide where the other edge lands:
   *
   *   | placement           | anchored panel edge | pin      | growth |
   *   | `bottom-*`          | its top             | `top`    | down   |
   *   | `top-*`             | its bottom          | `bottom` | UP     |
   *   | `right-end`/`left-end`   | its bottom     | `bottom` | UP     |
   *   | `right-start`/`left-start` | its top      | `top`    | down   |
   *
   * So a panel that opens upward keeps growing upward, and one anchored by its bottom edge stays
   * put while its content pushes the top edge up. No observer, no second placement pass, and the
   * growth direction can no longer disagree with the placement name.
   *
   * `height` is never set: the panel is `height: auto` and `max-height` is derived in CSS from
   * the pin (below), so a resize needs no JavaScript either.
   *
   * The unused offset MUST be cleared to `auto`. A `position: fixed` box with both `top` and
   * `bottom` set is over-constrained: the browser drops one of them, and which one it drops is
   * not the one you want. `place()` runs repeatedly on the same element, so a stale `top` from a
   * previous placement would survive into a bottom-pinned one.
   */
  const pinBottom = side === 'top' || (!vertical && align === 'end');
  let pin: number;
  if (vertical) {
    pin = side === 'bottom' ? a.bottom + GUTTER : vh - a.top + GUTTER;
  } else if (align === 'end') {
    pin = vh - a.bottom;
  } else if (align === 'start') {
    pin = a.top;
  } else {
    pin = a.top + (a.height - box.height) / 2;
  }
  // The pin only ever needs a floor: it is a distance from the viewport edge it is measured from,
  // and the OPPOSITE overflow is what `max-height` absorbs. Clamping both ends here is what used
  // to move a panel rather than shorten it.
  pin = Math.max(pin, EDGE);

  // Cross axis: the alignment, then clamped into the viewport. Clamping is the "shift" middleware —
  // it is what keeps a right-aligned menu on a phone from hanging off the screen and adding
  // horizontal scroll, which is the defect the phone pass in CLAUDE.md keeps finding.
  if (vertical) {
    const raw =
      align === 'start' ? a.left : align === 'end' ? a.right - box.width : a.left + (a.width - box.width) / 2;
    left = clamp(raw, EDGE, Math.max(EDGE, vw - box.width - EDGE));
  }

  floating.style.left = `${Math.round(left)}px`;
  floating.style.top = pinBottom ? 'auto' : `${Math.round(pin)}px`;
  floating.style.bottom = pinBottom ? `${Math.round(pin)}px` : 'auto';

  /*
   * The height cap, as a NUMBER the stylesheet turns into a length.
   *
   * The panel's class list derives its `max-height` from this variable (see `Dropdown.tsx`, and do
   * not restate the class here — the scanner reads comments), so the cap is
   * recomputed by the browser on every viewport change — including the one JavaScript cannot see
   * coming, an iOS URL bar collapsing, which is why it is `dvh` rather than `vh`. JS contributes
   * the one number it alone knows (how far the pinned edge sits from its viewport edge) and
   * nothing else.
   */
  floating.style.setProperty('--popper-pin', `${Math.round(pin)}px`);

  // The origin: the panel edge facing the anchor on the main axis, the anchor's centre on the cross
  // axis. Clamped to the panel's own box so a heavily-shifted panel scales from its nearest corner
  // rather than from a point outside itself. `resolvedTop` is where the pin puts the panel's top
  // edge — read from the pin rather than from the box, which has not been re-laid-out yet.
  const resolvedTop = pinBottom ? vh - pin - box.height : pin;
  const originX = vertical ? clamp(a.left + a.width / 2 - left, 0, box.width) : side === 'right' ? 0 : box.width;
  const originY = vertical
    ? side === 'bottom'
      ? 0
      : box.height
    : clamp(a.top + a.height / 2 - resolvedTop, 0, box.height);
  floating.style.setProperty(
    '--kb-popper-content-transform-origin',
    `${Math.round(originX)}px ${Math.round(originY)}px`,
  );
};

/**
 * Keep a panel placed for as long as it is open.
 *
 * A two-phase effect keyed on "is it open": the compute is the boolean, the body installs the
 * listeners and returns their removal as its cleanup. There is no `onCleanup` inside a v2 effect, and
 * nothing else here can retrigger it — a re-render of the panel's contents does not tear down and
 * re-register two document listeners, which the single-argument v1 shape had to be careful about.
 *
 * `scroll` is captured, because the document is not the only thing that can scroll under a panel and
 * a bubbling listener misses a nested scroller entirely. `passive` because this never calls
 * `preventDefault`.
 *
 * No `requestAnimationFrame` anywhere: rAF is throttled in a hidden tab, and this repo verifies
 * through a CDP tab that reports `visibilityState: "hidden"` — a rAF-driven reposition would leave
 * every panel at 0,0 in exactly the environment where the checks run.
 */
export const createPlacement = (opts: {
  open: () => boolean;
  anchor: () => HTMLElement | undefined;
  floating: () => HTMLElement | undefined;
  placement: () => Placement;
}): void => {
  /* Through a memo: Solid 2 effects never compare, so the boolean's `===` has to come from here. */
  createEffect(createMemo(() => opts.open()), (isOpen) => {
    if (!isOpen) return;
    const run = () => {
      const anchor = opts.anchor();
      const floating = opts.floating();
      if (anchor && floating) place(anchor, floating, opts.placement());
    };
    run();
    window.addEventListener('scroll', run, { capture: true, passive: true });
    window.addEventListener('resize', run, { passive: true });
    return () => {
      window.removeEventListener('scroll', run, { capture: true });
      window.removeEventListener('resize', run);
    };
  });
};
