import type { Component } from 'solid-js';
import { For, Show, createUniqueId, onSettled } from 'solid-js';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

export type SegmentedTabsSize = 'xs' | 'sm' | 'md' | 'lg';

/** Track surface. See the component note for when each is right. */
export type SegmentedTabsVariant = 'glass' | 'subtle' | 'immersive' | 'plain';

export interface SegmentedTab {
  id: string;
  /** Noun or noun phrase, title-case (Apple HIG for segmented controls). */
  label: string;
  /** Leading glyph. Use icons on ALL segments or none — never a mix. */
  icon?: string;
  /** Count shown after the label. */
  count?: number;
  /** Native tooltip, for a segment whose label cannot carry the whole meaning. */
  title?: string;
}

export interface SegmentedTabsProps {
  tabs: SegmentedTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  size?: SegmentedTabsSize;
  /**
   * Stretch the track to its container instead of hugging its labels.
   *
   * Not deprecated, despite having been marked so: the density picker inside a popover genuinely
   * wants a full-width control. It no longer has anything to do with SEGMENT widths — those come from
   * the variant.
   */
  fill?: boolean;
  /**
   * Adaptive: content-width segments that give up their labels when the row cannot hold them.
   *
   * Two things are always true of the mode, and then the value picks what collapsing means:
   *
   * · the pill sizes itself to the selected segment rather than to an equal share, which is what
   *   `glass` and `immersive` already do — so this implies the measured path whatever the variant;
   * · the fit is decided ONCE per layout, not per click (see `measure()`), so selecting a segment
   *   stays a radio check and one style recalc.
   *
   * `'label'` — unselected segments collapse to their glyph and the selected one keeps its text.
   * Clicking a glyph slides the pill onto it, the outgoing label goes and the incoming one appears.
   * The row is then as wide as four glyphs plus one name, so a long label still costs its width;
   * `/inbox` is the page that shows where that budget runs out.
   *
   * `'icons'` — EVERY segment collapses to its glyph, selected included. The row becomes as narrow
   * as it can be and its width stops depending on which tab is active, which is the trade: the
   * reader loses the name of the thing they are looking at and has to get it from the page. Right
   * where the glyphs are unambiguous and the labels are long.
   *
   * Both are pure arithmetic from one measurement pass. Collapsed, a glyph-only segment's width is
   * a constant W, so slot i sits at `pad + i * (W + gap)` and is `W` wide in `'icons'` mode or
   * `full[i]` wide in `'label'` mode — written into the same `--seg-x-N` / `--seg-w-N` variables
   * the `:has()` rules already select between.
   *
   * ── ON BY DEFAULT, and how to turn it off ─────────────────────────────────────
   *
   * `'label'` is the default, because it is the mode a tab row wants almost every time: it is
   * invisible whenever the labels fit and it is the difference between a readable row and a
   * horizontally-scrolling one when they do not. Pass `adaptive={false}` for a row that must keep
   * its labels and scroll instead — `/workspace` does, because its immersive segments are the page's
   * visual weight and shrinking them to glyphs changes what the page IS.
   *
   * It also turns ITSELF off in two cases, so the default is safe rather than merely convenient:
   *
   *   · when any tab has no `icon`. A collapsed segment with no glyph is an empty button, and the
   *     row that would produce one is `/collection`'s filter row, which strips its glyphs on a phone
   *     because Active/Paused/Failed have no icon set that survives losing its text;
   *   · when `iconOnly` is set. There are no labels to give up, so collapsing is a no-op — and
   *     asking for both is a contradiction the component should absorb rather than report.
   */
  adaptive?: 'label' | 'icons' | false;
  /**
   * Track surface:
   *   `subtle` — a flat `bg-black/[0.04]` well. **The default**, and the primary tab shape in this
   *              project: `/inbox` and `/records` are it. Also the only correct choice INSIDE a glass
   *              card, where a second blurred surface on top of the first collapses legibility
   *              (never stack two translucent layers).
   *   `glass`  — the liquid-glass track (blur + hairline + specular inset). The SECONDARY shape, for
   *              a row that floats on the page rather than sitting in a card — `/collection` and
   *              `/collection`. One prop away from the default, deliberately: these two are the pair
   *              a new page picks between.
   *   `immersive` — a transparent track with each segment as its own liquid-glass BUTTON, and a
   *              primary-tinted glass pill for the selection. For a primary tab row that should carry
   *              the page's visual weight; see the note on `.seg-tabs-immersive` in styles/index.css.
   *   `plain`  — no track at all; the caller supplies one via `trackClass`.
   */
  variant?: SegmentedTabsVariant;
  /**
   * Active label colour. `text` — **the default** — leaves it as ordinary primary text, which is what
   * a tab row wants: a row of six tinted labels competes with the page's own accents, and the pill
   * behind the selection already says which one is active. `primary` tints it with the brand colour,
   * for a row that is the page's primary control rather than a subdivision of it.
   *
   * Reaches CSS as `--seg-active-color` rather than as a class — see the note on the class list below,
   * and `.seg-tabs:not(.seg-tabs-immersive) > input:checked + label` in styles/index.css. The COUNT
   * chip stays brand-tinted either way, deliberately.
   */
  activeTone?: 'primary' | 'text';
  /**
   * Icons only — the label moves to the tooltip and the accessible name.
   *
   * For a view-mode switch (List/Grid) on a toolbar that is already carrying tabs, a search field and
   * a primary action. Two words of visible text there cost more width than they earn, and the icons
   * are unambiguous.
   *
   * Requires an `icon` on every tab, which is the component's rule anyway. The segment padding drops
   * to match its vertical padding, so each segment is square-ish: `md` renders 40×36 per segment and
   * 94px overall for two, which is exactly the footprint of the `PillTabs` control this replaced —
   * measured, so the toolbars it sits on did not reflow.
   *
   * Do NOT use this for a row whose labels carry meaning a glyph cannot. A filter row reading
   * Active/Paused/Failed has no icon set that survives the loss of its text, which is why only the
   * view switches take it.
   */
  iconOnly?: boolean;
  /** Accessible name for the tablist (e.g. "Object views"). */
  'aria-label'?: string;
  class?: string;
  /** Extra classes on the track — the hook for a caller-supplied background. */
  trackClass?: string;
  /** Extra classes on every segment. Not a colour hook — see below. */
  segmentClass?: string;
  /*
   * There is deliberately no `activeClass` / `inactiveClass` any more, and no `indicatorClass`.
   *
   * `activeClass`/`inactiveClass` existed to recolour the selected and resting labels, and a colour
   * class swapped by the framework is exactly the JavaScript this control had to stop doing: under
   * Solid 2 an update that touches an async read is held until it settles, so on `/collection` — where
   * the tab feeds the list's query — the label recoloured only when the RPC came back. The colours are
   * CSS now, driven by `:checked`. Neither prop had a call site anywhere in the console, in v1 or here.
   *
   * Two consequences to know about rather than rediscover:
   *   · a colour class passed through `segmentClass` will NOT win. This stylesheet is unlayered and
   *     Tailwind's utilities are in `@layer utilities`, so an unlayered declaration beats a utility
   *     whatever its specificity. Recolour through `--seg-active-color` (i.e. `activeTone`) or add a
   *     rule beside the others.
   *   · `indicatorClass` could never have worked: the indicator is `.seg-tabs::before`, a pseudo-
   *     element on the TRACK, so there is no element for a class to land on. v1 declared it, never read
   *     it, and had no caller. Restyle the indicator through `trackClass` and the `--seg-*` variables.
   *
   * `ui/InsetList.tsx` made the same move for the same reason and says so at its own selected-row
   * rule; that pair is the precedent to follow for any new stateful primitive here.
   */
}

/**
 * `pad` is the track's padding and `gap` the space between segments, both as CSS LENGTHS rather than
 * Tailwind classes: `.seg-tabs::before` computes the indicator's width and stride from them, and a
 * utility class cannot be read back inside a `calc()`. They are handed to the element as `--seg-pad` /
 * `--seg-gap`. `seg` is the segment's own padding and text size, still utilities.
 *
 * `gap` exists because the hand-rolled rows this component replaced all carried `gap-1`, and dropping
 * it would have pulled every tab row tighter than it was — a visible layout shift on ten pages, which
 * is exactly what this consolidation was supposed to avoid. `sm` keeps `gap-0` because the original
 * `SegmentedTabs` had none and its two existing call sites (Dashboards' Chart/Contract/Spec and
 * Objects' Grid/List) are measured against that.
 *
 * `md` and `xs` are both retuned to the geometry of rows they absorbed. `md` is `px-3.5 gap-1.5`, not
 * the original `px-4 gap-2` — safe to change because `md` had no callers before that: it was the
 * default nobody passed, since a caller who wanted this size wrote the row by hand instead.
 *
 * `xs` exists for the compact filter rows that used to be `PillTabs` at its own `md`, and carries that
 * preset's numbers exactly so those four rows did not move.
 */
const SIZES: Record<SegmentedTabsSize, { pad: string; gap: string; seg: string; iconOnlySeg: string; icon: 'xs' | 'sm' }> =
  {
    // `xs` is deliberately the exact geometry of the `PillTabs` `md` preset it absorbed — 4px track
    // padding, 4px gap, `px-3 py-1.5 text-xs`. Four filter rows in the idaas console were measured
    // against it, so this is not a free number.
    xs: { pad: '0.25rem', gap: '0.25rem', seg: 'px-3 py-1.5 text-xs gap-1.5', iconOnlySeg: 'px-1.5 py-1.5', icon: 'xs' },
    sm: { pad: '0.125rem', gap: '0rem', seg: 'px-3 py-1.5 text-xs gap-1.5', iconOnlySeg: 'px-1.5 py-1.5', icon: 'xs' },
    md: { pad: '0.25rem', gap: '0.25rem', seg: 'px-3.5 py-2 text-sm gap-1.5', iconOnlySeg: 'px-2 py-2', icon: 'sm' },
    lg: { pad: '0.375rem', gap: '0.25rem', seg: 'px-5 py-2.5 text-15 gap-2', iconOnlySeg: 'px-2.5 py-2.5', icon: 'sm' },
  };

const TRACKS: Record<SegmentedTabsVariant, string> = {
  // `seg-tabs-auto` gives content-width segments, which need the measured boxes — see `measure()`
  // below and `.seg-tabs-auto[data-measured]` in styles/index.css.
  glass: 'pill-tabs-container seg-tabs-auto',
  // A flat well rather than a second glass layer. `bg-black/[0.04]` is one of the alpha utilities the
  // `html.dark` block inverts, so this needs no dark variant.
  subtle: 'bg-black/[0.04]',
  // Transparent track, glass buttons. Layered ON `pill-tabs-container` so it can override that class's
  // fill and border rather than restate the whole surface — the two are declared adjacently in the
  // stylesheet, so source order does the work and neither needs `!important`.
  immersive: 'pill-tabs-container seg-tabs-auto seg-tabs-immersive',
  plain: '',
};

/** The stylesheet declares eight index rules. See the `--i` block in styles/index.css. */
const MAX_SEGMENTS = 8;

/** Variants whose `TRACKS` entry already carries `seg-tabs-auto`. */
const AUTO_TRACKS = new Set<SegmentedTabsVariant>(['glass', 'immersive']);

/**
 * SegmentedTabs — the segmented control for switching between closely related subviews. **The only
 * tab-strip implementation in the console.**
 *
 * ── A click runs no JavaScript. That is the requirement, not an optimisation ──
 *
 * A hidden `input[type=radio]` per segment holds the selection, and `:has()` on the track turns "which
 * radio is checked" into everything visual: the pill's box, the label colours, the count's tint. So a
 * click is the browser checking a radio and recomputing style on one small element. `onTabChange` still
 * fires, because the pages behind this control push the tab into the URL — but it is a CONSEQUENCE of
 * the state change, not its cause, so a slow handler cannot stall the control.
 *
 * This is worth stating in the imperative because the v1 port broke it in a way that only shows up on
 * a real page. It measured the CHECKED label from an effect and swapped a colour class on the active
 * label, so both rode the update the click caused — and under Solid 2 an update that touches an async
 * read is held until it settles. On `/collection` the tab feeds the list's query, so clicking a tab
 * moved nothing at all until the mock RPC answered. Tab switching felt heavy on exactly the three
 * routes with data behind their tabs (`/collection`, `/workspace/*`, `/records/*`).
 *
 * The fix is the split below, and it generalises — see "PureCSS first" in
 * `docs/tailwind-v4-features.md` §21:
 *
 *   JS answers  "how wide is segment 3"   — changes on resize, webfont, locale, size/iconOnly
 *   CSS answers "which segment is checked" — changes on every click
 *
 * ── Measurement, and why it is off the click path ────────────────────────────
 *
 * `glass` and `immersive` size their segments to their CONTENT, and arithmetic strides cannot place a
 * pill over unequal segments. So the component measures EVERY slot once and writes `--seg-x-N` /
 * `--seg-w-N`; the `:has()` rules in the stylesheet select the checked slot's pair into
 * `--seg-x`/`--seg-w`. It deliberately does **not** write `--seg-x` itself: an inline custom property
 * beats every rule, so doing that would pin the pill to whichever segment was checked when it last
 * measured. `subtle` is equal-width and never measures at all.
 *
 * Re-measuring is a `ResizeObserver` on the TRACK. The track hugs its labels, so any label growing —
 * a locale switch, the icon font arriving, a `size`/`iconOnly` change — changes the track's box. That
 * covers every case the old dependency-list effect enumerated, without an effect and therefore
 * without anything to hold. (The one case it misses is a locale change where two labels swap width and
 * the total is unchanged to the pixel; that is a stale offset, not a broken control.)
 *
 * The measurement is also not the one that was removed for cause. That version ran on the same tick
 * that mounted the incoming panel and forced a synchronous layout against a ~3,000-node subtree — a
 * measured 93ms long task. This one reads the track and its labels, all small boxes that exist before
 * the click, and it no longer runs on the click at all.
 *
 * ── Why there is no feature query ────────────────────────────────────────────
 *
 * The pill used to bind to the checked label with CSS anchor positioning, which needs no measuring and
 * is genuinely nicer — and is **Chromium-only**. Safari showed no sliding pill at all on either
 * content-width variant. An attempt to keep it behind `@supports (anchor-name: …)` made it worse,
 * because that tests a PROPERTY rather than the `anchor()` FUNCTIONS the layout needs: an engine that
 * parses the property still applied the block and still got `translate: none`, which is valid CSS and
 * destroyed the arithmetic fallback. **There is no feature query in this component. Do not add one.**
 *
 * ── Apple's HIG guidance this encodes ─────────────────────────────────────────
 *
 *   · one choice among closely-related SUBVIEWS — for top-level app sections use the sidebar instead
 *   · 5–7 segments maximum on a wide screen (the stylesheet declares eight index rules)
 *   · equal-width segments keep the control balanced — which is what `subtle` does. `glass` and
 *     `immersive` size to content instead, because a row of buttons reading "Files" as wide as
 *     "Reports & alerts" is padding pretending to be design.
 *   · text OR icons, not a mix, and noun labels in title case
 *
 * · **Arrow keys work.** A native radio group moves selection with the arrow keys; the
 *   `<button role="tab">` row this replaced advertised `role="tab"` without implementing any of the
 *   keyboard behaviour that role implies.
 */
export const SegmentedTabs: Component<SegmentedTabsProps> = (props) => {
  /**
   * Ties each `<label>` to its `<input>`, and scopes the radio GROUP.
   *
   * The group name has to be unique per control instance: two SegmentedTabs on one page sharing a name
   * would form a single radio group, so selecting a segment in one would deselect the other's.
   * `/dashboards/charts` renders thirteen of these at once, which is exactly the case that would have
   * surfaced it.
   */
  const uid = createUniqueId();

  const sz = () => SIZES[props.size || 'md'];

  /**
   * The resolved track, in ONE place.
   *
   * `props.variant ?? 'subtle'` was written out at four call sites inside this file, which is three
   * chances for the default to drift — and it did drift once, when the default changed from `glass`
   * to `subtle` and one of the four was missed.
   */
  const variant = (): SegmentedTabsVariant => props.variant ?? 'subtle';

  /**
   * The resolved adaptive mode: the caller's, or `'label'`, or OFF — see the prop's own note for the
   * two cases that turn it off by themselves.
   *
   * Both self-offs are about the same thing: a collapsed segment shows its glyph and nothing else, so
   * a row with no glyphs collapses into blank buttons, and a row that is already glyph-only has
   * nothing left to collapse.
   */
  const adaptive = (): 'label' | 'icons' | false => {
    if (props.adaptive === false) return false;
    if (props.iconOnly) return false;
    if (!props.tabs.every((tab) => !!tab.icon)) return false;
    return props.adaptive ?? 'label';
  };

  let trackEl: HTMLDivElement | undefined;
  /**
   * The label elements, BY SLOT INDEX — where v1 kept a `Map` keyed on `tab.id`.
   *
   * That is forced by `<For keyed={false}>`: a slot outlives the tab that first occupied it, so a ref
   * callback that runs once per slot cannot know which id it will end up showing. Keying the store on
   * the id would go stale the first time the tab set changed — a locale switch reuses the slots with
   * the same ids and would be fine, but a page that swaps its tab set (idaas' Providers row does)
   * would measure the wrong label.
   *
   * The slot index is also what the CSS needs: `--seg-x-N` is read by an `:nth-of-type(N+1):checked`
   * rule, so the array's index and the selector's index are the same number by construction.
   */
  const labelEls: (HTMLLabelElement | undefined)[] = [];

  /** Content-width variants are the only ones that need measured boxes. */
  const needsMeasure = () => {
    if (adaptive()) return true;
    const v = variant();
    return v === 'glass' || v === 'immersive';
  };

  /**
   * ── Measuring every slot ──────────────────────────────────────────────────
   *
   * Writes `--seg-x-N` / `--seg-w-N` for each label plus a shared `--seg-y` / `--seg-h` (one row, so
   * every label has the same vertical box). The stylesheet turns those into the pill's box, so this
   * runs on layout changes only — never on a selection change.
   */
  const measure = (): void => {
    const track = trackEl;
    if (!track || !needsMeasure()) return;

    // `data-measured` FIRST, because it is what switches the columns to `max-content`: measuring under
    // `1fr` would record the equal-width boxes the labels are about to stop having. Removed again below
    // if nothing could be measured, so the attribute never claims a measurement that did not happen —
    // the stylesheet relies on `[data-measured]` meaning "content columns AND measured pill".
    const hadMeasured = track.hasAttribute('data-measured');
    track.setAttribute('data-measured', '');

    // `getBoundingClientRect`, NOT `offsetLeft`/`offsetWidth`, and the difference is visible. The
    // offset properties are rounded to whole pixels while a grid-positioned label routinely sits on a
    // fraction — a segment at x=182.35 measured as 182, so the pill landed a third of a pixel off its
    // label and the antialiasing on its rounded edge disagreed with the text inside it. Caught by
    // pixel-diffing against the build this replaced (YMAX=17 on an otherwise identical page), not by
    // looking at it.
    //
    // Rects are viewport-relative, so the track's own position comes off — and its BORDER too, because
    // `left`/`top` on an absolutely positioned child resolve against the padding box, inside the
    // border. `pill-tabs-container` has a 1px border, so skipping that term would offset every pill by
    // exactly that.
    const tr = track.getBoundingClientRect();
    const cs = getComputedStyle(track);
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;

    /*
     * ── Adaptive: decide COLLAPSED, then compute the boxes ────────────────────
     *
     * `data-collapsed` is removed first so every label is measured at its FULL width — the widths
     * the pill needs for whichever segment becomes active, not the widths they happen to have now.
     * That is one forced layout in a function that already forces one.
     *
     * The fit test is against `clientWidth`, the space the track actually has, and the decision is
     * written as an ATTRIBUTE. So this runs on mount and on resize (the ResizeObserver below) and
     * never on a click: selection is a radio check, and the `:has()` rules pick between values that
     * are already there.
     */
    const mode = adaptive();
    if (mode) {
      const n = Math.min(props.tabs.length, MAX_SEGMENTS);
      track.removeAttribute('data-collapsed');
      const first = labelEls[0];
      /*
       * ── NATURAL widths, assembled from the parts — not the label's own box ─────
       *
       * A label's box width is what the LAYOUT gave it, and below `md` the layout stretches every
       * segment to fill the row (`minmax(max-content, 1fr)`). Measuring the box therefore made the
       * fit test compare the container against itself: `needed` came out equal to `avail` at every
       * width, so `needed > avail` was never true and an adaptive row could not collapse. The
       * stopgap was to exclude adaptive tracks from the fill, which cost `/records` its even
       * distribution the day `adaptive` became the default — three labels at 88/106/103 where they
       * had been 118 each.
       *
       * The parts do not stretch. `padding + glyph + gap + the label SPAN's own width` is what the
       * segment needs whatever the grid does with it, so the test is stable in both directions: it
       * can collapse a stretched row, and it can un-collapse one when the viewport grows.
       */
      const natural: number[] = [];
      for (let i = 0; i < n; i++) {
        const el = labelEls[i];
        if (!el) {
          natural.push(0);
          continue;
        }
        const ecs = getComputedStyle(el);
        const span = el.querySelector('.seg-label');
        const g = el.querySelector('.material-symbols-outlined');
        const parts =
          (parseFloat(ecs.paddingLeft) || 0) +
          (parseFloat(ecs.paddingRight) || 0) +
          /* The label's OWN borders, which only `immersive` has — each of its segments is a
             liquid-glass button with a 1px rim. Leaving them out made every `natural[i]` 2px short
             there, and a short `own` inflates the other slots' share by `2 / (n - 1)`, which
             accumulates: measured on `/workspace/files` as dx 0.00 / 0.66 / 0.38 / 2.00 across the
             four slots — a drift that grows with the index, which is the signature of a per-item
             term missing from the sum rather than a rounding error. */
          (parseFloat(ecs.borderLeftWidth) || 0) +
          (parseFloat(ecs.borderRightWidth) || 0) +
          (g?.getBoundingClientRect().width ?? 0) +
          (span && g ? parseFloat(ecs.columnGap) || 0 : 0) +
          (span?.getBoundingClientRect().width ?? 0);
        /* Fall back to the box when the parts add to nothing — a font still loading, a label with
           neither span nor glyph. A zero here would claim the row fits when it has not been
           measured at all. */
        natural.push(parts > 0 ? parts : el.getBoundingClientRect().width);
      }
      const full = natural;
      if (first && full.every((w) => w > 0)) {
        const lcs = getComputedStyle(first);
        const pad = parseFloat(cs.paddingLeft) || 0;
        const gap = parseFloat(cs.columnGap) || 0;
        // A collapsed segment is padding + glyph. Read the glyph's own box rather than assuming the
        // size token's value: `.material-symbols-outlined` pins `font-size: 24px`, which WINS over
        // the `text-[20px]` the `size` prop emits, so the token is not the width.
        const glyph = first.querySelector('.material-symbols-outlined');
        const collapsedW =
          (parseFloat(lcs.paddingLeft) || 0) +
          (parseFloat(lcs.paddingRight) || 0) +
          (glyph?.getBoundingClientRect().width ?? 0);
        const needed = full.reduce((t, w) => t + w, 0) + (n - 1) * gap + 2 * pad;
        /*
         * Against the CONTAINING BLOCK's content box, not the track's own.
         *
         * `.seg-tabs` is an `inline-grid` with `align-self: start`, so its `clientWidth` IS its
         * content width — it grows to whatever its labels need and then overflows its parent. The
         * first version of this test compared `needed` with `track.clientWidth`, which is the same
         * number by construction: `443 > 443` is false, so the row never collapsed and sat 142px
         * outside a 301px scroller. The space the track actually HAS belongs to its parent, minus
         * that parent's own padding.
         */
        const box = track.parentElement;
        const bcs = box ? getComputedStyle(box) : undefined;
        const avail = box
          ? box.clientWidth - (parseFloat(bcs!.paddingLeft) || 0) - (parseFloat(bcs!.paddingRight) || 0)
          : track.clientWidth;
        if (needed > avail) {
          /* The ATTRIBUTE carries the mode, so one selector pair in the stylesheet covers both and
             CSS never has to know which prop was passed. */
          track.setAttribute('data-collapsed', mode);
          const iconsOnly = mode === 'icons';
          /*
           * ── The SELECTED segment keeps its own width; the rest SHARE what is left ──
           *
           * The collapsed row fills its container, and it does it the way the reader asked for:
           * whichever segment is open takes exactly the width its own label needs, and the remaining
           * n−1 glyphs divide everything else evenly. Select the first of five and the four icons to
           * its right are equal; select the long one and the four around it are equal and narrower.
           *
           * This replaced a row of CONSTANTS — every box `collapsedW`, laid end to end — which left
           * the track as wide as its content and a gap between it and the edge of the row. That gap
           * is what "the items are not evenly distributed" was.
           *
           * `--seg-x-i` and `--seg-w-i` describe the state where slot i IS SELECTED, which is what
           * makes one pair per slot enough rather than a pair per (slot, selection) combination: the
           * share depends on the selection, but the only selection that matters for slot i's own
           * geometry is i itself. So `share` is recomputed per i, and the slots before i are all
           * unselected and therefore all that width:
           *
           *     share_i = (inner − own_i) / (n − 1)      own_i = the selected label's natural width
           *     x_i     = pad + i × (share_i + gap)
           *     w_i     = own_i
           *
           * `inner` is the space the BOXES get: the container minus the track's padding and its
           * gaps. The clamp at `collapsedW` is what keeps the arithmetic honest when even the glyphs
           * cannot fit — flex items do not shrink below their min-content, so a share smaller than a
           * glyph is not a layout the browser will produce, and the row overflows into its scroller
           * instead. Matching that floor here is what keeps the pill on the box.
           *
           * The layout half is CSS, in `styles/index.css`: the collapsed track is a flex row whose
           * labels are `flex: 1 1 0` and whose CHECKED label is `flex: 0 0 auto`. That is the same
           * statement in the other language, and the two have to agree — if you change one, the pill
           * will tell you immediately.
           */
          /*
           * Does the collapsed row FILL its container at this width? **CSS owns the answer, and
           * this reads it back out of `--seg-fills`.**
           *
           * The two answers have to agree with the layout the browser will actually produce:
           * filled, the unselected glyphs divide the free space, so their width is a SHARE;
           * unfilled, the track shrink-wraps and flex items with a zero base settle at their
           * min-content, so their width is one GLYPH. Get this wrong and the pill is off by the
           * difference — exactly the difference, on every slot after the first.
           *
           * ── The defect that put this variable behind a custom property ─────────────
           *
           * It used to be `!matchMedia('(min-width: 48rem)').matches`, i.e. "the stylesheet gives a
           * collapsed track `min-width: 100%` below `md`, so it fills there and nowhere else". That
           * sentence names ONE of the two rules that can make it fill. `fill` emits `w-full`, and
           * `.w-full` is `width: 100%` — a track asked to span its container spans it at EVERY
           * width. So a narrow container inside a wide window got the wrong half of the branch:
           *
           *   `/cards`' companion, 320px in the `lg` band, three glass tabs, `fill`, measured at a
           *   1100px viewport. Container content box 286, `pad` 8, `gap` 4, 1px borders, so
           *   `inner` = 286 − 2 − 16 − 8 = 260. With "Short" selected the browser produced
           *   84.25 / 91.48 / 84.27 (sum 260, the two glyph segments sharing what the label left);
           *   this branch had claimed `share = collapsedW = 52.02`, so slot 1 was written at
           *   8 + 52.02 + 4 = 64.02 against a real 96.25 and slot 2 at 120.03 against 178.30.
           *   The pill was 32px and 58px to the LEFT of the segment it was drawn for, with its
           *   WIDTH exactly right — the label overflowed its trailing edge, which reads as a pill
           *   that is both narrow and misplaced.
           *
           * So the question is not "how wide is the WINDOW" but "does this track's own CSS make it
           * span its container", and only the stylesheet can answer that: any of `min-width: 100%`,
           * `width: 100%` or a rule a console adds later. `--seg-fills` is that answer, declared
           * beside each rule that fills (see `.seg-tabs-adaptive[data-collapsed]` in
           * `styles/index.css`), so the fact keeps ONE home. Read after `data-collapsed` is set,
           * because that is what the declarations are scoped to — `cs` is a live
           * `CSSStyleDeclaration`, so this re-resolves rather than replaying the value from above.
           *
           * The `matchMedia` fallback is for an UNSET flag only, which means a tree carrying this
           * file without the stylesheet beside it (the shared layer is copied into two consoles by
           * hand). It reproduces the old behaviour, which is right below `md` and wrong for a
           * filled track above it — a partial copy therefore degrades to the previous defect
           * instead of losing the phone case as well.
           */
          const fillFlag = cs.getPropertyValue('--seg-fills').trim();
          const fills =
            fillFlag === '1'
              ? true
              : fillFlag === '0'
                ? false
                : typeof window !== 'undefined' && window.matchMedia
                  ? !window.matchMedia('(min-width: 48rem)').matches
                  : false;
          /*
           * `- bl - br`, and this was a measured 2px error on every collapsed row.
           *
           * `avail` is the PARENT's content width, and the collapsed track's `min-width: 100%`
           * resolves against exactly that — but the track is `border-box`, so the width it has to
           * divide among its segments is that figure minus its OWN borders and padding. Leaving the
           * borders out inflated every share by `(bl + br) / (n - 1)`, which accumulates: verified
           * on `/collection` at 393px as a computed share of 84.28 against a measured 83.61 — 0.67px
           * per slot, 2.0px by the last one, which is where the pill visibly missed.
           *
           * `pad` is already subtracted twice and `bl` is already read for the pill's origin (`left`
           * on an absolutely positioned child resolves against the PADDING box, inside the border),
           * which is why the borders belong in this figure and not in `x_i` below.
           */
          const br = parseFloat(cs.borderRightWidth) || 0;
          const inner = avail - bl - br - 2 * pad - (n - 1) * gap;
          for (let i = 0; i < n; i++) {
            // `'icons'` collapses the selected segment too, so every box is the same share — which
            // also means the row's width no longer changes when the selection does.
            const own = iconsOnly && fills ? Math.max(collapsedW, inner / n) : iconsOnly ? collapsedW : full[i]!;
            const share = !fills
              ? collapsedW
              : iconsOnly
                ? own
                : Math.max(collapsedW, n > 1 ? (inner - own) / (n - 1) : inner);
            track.style.setProperty('--seg-x-' + i, `${pad + i * (share + gap)}px`);
            track.style.setProperty('--seg-w-' + i, `${own}px`);
          }
          const lr = first.getBoundingClientRect();
          track.style.setProperty('--seg-y', `${lr.top - tr.top - bt}px`);
          track.style.setProperty('--seg-h', `${lr.height}px`);
          return;
        }
      }
    }

    let any = false;
    for (let i = 0; i < Math.min(props.tabs.length, MAX_SEGMENTS); i++) {
      const label = labelEls[i];
      if (!label) continue;
      const lr = label.getBoundingClientRect();
      // A track that is `display: none` — a hidden tab panel, a collapsed rail — measures as zero.
      // Writing that would park the pill at 0×0, and it would then animate out from nothing when the
      // track appeared, so keep the last good values. The ResizeObserver re-measures when the track
      // starts being rendered, which is the moment those values become obtainable.
      if (lr.width === 0 || lr.height === 0) continue;

      track.style.setProperty(`--seg-x-${i}`, `${lr.left - tr.left - bl}px`);
      track.style.setProperty(`--seg-w-${i}`, `${lr.width}px`);
      if (!any) {
        track.style.setProperty('--seg-y', `${lr.top - tr.top - bt}px`);
        track.style.setProperty('--seg-h', `${lr.height}px`);
        any = true;
      }
    }
    if (!any && !hadMeasured) track.removeAttribute('data-measured');
  };

  /*
   * One observer for every layout-driven re-measure: a locale switch, the icon font arriving, a
   * `size`/`iconOnly` change, a hidden track becoming visible — and the one that is NOT about the
   * track at all, the space it has to fit into.
   *
   * ── Two boxes, because one of them cannot see a resize ────────────────────────
   *
   * The first four change the TRACK's box, because it hugs its labels. **Available width does
   * not.** `.seg-tabs` is an `inline-grid` with `align-self: start`, so narrowing the window leaves
   * its content width exactly where it was: the box that shrank is its PARENT's. Observing only the
   * track therefore missed every resize that mattered to `adaptive` — dragging a window narrow left
   * the row expanded and overflowing, and it collapsed only on the next reload, when `measure()` ran
   * fresh at mount. Reported as "it does not respond to width until I refresh", which is exactly
   * what it was.
   *
   * So both are observed. The parent is observed unconditionally rather than only for `adaptive`:
   * `fill` and the equal-width variants derive their geometry from the same width, and an observer
   * that is right for one mode and absent for another is the kind of difference nobody remembers.
   *
   * This cannot loop. `measure()` writes custom properties and toggles `data-collapsed`, which does
   * resize the TRACK — but the decision is taken against the PARENT's width, which our writes never
   * touch, so the second delivery reaches the same verdict, sets the same attribute, and the size
   * stops changing. Convergence is a property of the comparison, not of a guard.
   *
   * Constructed in the component body rather than in `onSettled` so it exists before the first
   * measurement, and guarded because this file renders on the server too.
   */
  const ro =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          measure();
          // Arming the pill's transition HERE, not in `onSettled`, is deliberate. A transition starts
          // when a value changes in a style recalc where the transition is declared — and `onSettled`
          // has to force a layout to measure, which makes the measured `left` a *changed* value. Arm
          // it one layout later and the first painted box is never a transition's start value.
          // A `display: none` track gets no initial observation at all, so it stays unarmed until it
          // is actually rendered, which is exactly when an animation would first make sense.
          trackEl?.setAttribute('data-ready', '');
        });

  /*
   * `onSettled`, where v1 had `onMount` (v2 has no `onMount`). It runs once the reactive graph beneath
   * THIS owner has settled — and this component reads nothing async, so that is the mount tick: the
   * first measurement lands before the first paint, as it must.
   *
   * The RETURN VALUE is the cleanup; `onCleanup` is not used inside it.
   */
  onSettled(() => {
    measure();
    if (ro && trackEl) {
      ro.observe(trackEl);
      // The containing block — see the note above. This is the observation that makes the control
      // responsive to the WINDOW rather than only to its own contents.
      if (trackEl.parentElement) ro.observe(trackEl.parentElement);
    }
    // No observer (an engine without `ResizeObserver`): arm the transition here and accept that the
    // very first paint may animate the pill into place, rather than never animate it at all.
    else trackEl?.setAttribute('data-ready', '');
    // Belt and braces for the icon font: a face that fails to load renders the glyph NAME as text, so
    // a label measures 113px instead of 24 (see the icon-font note in CLAUDE.md). The observer catches
    // it, but only if the swap changes the track's box — which it does not when the widest label has no
    // icon at all.
    void document.fonts?.ready.then(() => measure());
    return () => ro?.disconnect();
  });

  return (
    <div
      ref={trackEl}
      role="tablist"
      aria-label={props['aria-label']}
      /* `data-ready` and `data-measured` are set imperatively, by `measure()` and the observer, and are
         deliberately NOT signals. They describe the DOM's layout state rather than the component's
         state, they are read only by CSS, and routing them through the reactive graph would put them
         back on the queue that this rewrite exists to get off. */
      class={cn(
        'seg-tabs',
    /*
     * ── On a phone the track is at LEAST as wide as its parent ────────────────
     *
     * `min-w-full`, not `w-full`, and the difference is the whole point. The track is an
     * `inline-grid` that shrink-wraps its segments — right on a desktop toolbar where it shares a
     * line with three other controls, and wrong on a phone, where it is usually the only thing on
     * its row and a shrink-wrapped well reads as a fragment of a control rather than a control.
     *
     * `w-full` was the first attempt and it made 100% a CEILING: a row with more content than fits
     * had nowhere to go but shrink, when what it should do is exceed the parent and let the
     * scroller take over — which is what the row did before any of this. `min-w-full` makes 100% a
     * FLOOR instead, so the two cases are one rule: fill when there is room, overflow when there is
     * not.
     *
     * The evenness is then a property of the COLUMNS, not of the track, and it lives in
     * `styles/index.css` beside the `grid-auto-columns` it overrides — `minmax(max-content, 1fr)`:
     * never narrower than the segment's own content, otherwise an equal share of what is left. That
     * is what "spread them out, but do not clip a label to do it" means as one value.
     *
     * No JavaScript, and none is possible: the width has to be right on the FIRST paint of a route,
     * before any measurement could run.
     *
     * An ADAPTIVE track is the documented exception and keeps `max-content` columns. Its fit test
     * compares the sum of its LABELS against the container to decide whether to collapse — stretch
     * them to equal shares and that sum always equals the container, so the row would never
     * collapse — and its collapsed geometry is arithmetic on a glyph-sized box for the same reason.
     * Filling and adaptive coexist only while those columns stay content-sized, so on those two
     * routes the floor is what fills the row and the collapse is what keeps it inside one.
     */
    'max-md:min-w-full',
        TRACKS[variant()],
        adaptive() && 'seg-tabs-adaptive',
        /* `seg-tabs-auto` is what switches the grid from equal shares to `max-content` once
           measured, and adaptive segments are content-width by definition — so the mode needs it
           whatever the variant. Added only when the variant has not already brought it: `glass` and
           `immersive` include it in `TRACKS`, and `cn` does not dedupe a class Tailwind does not
           recognise, so an unconditional add shipped `class="… seg-tabs-auto seg-tabs-auto …"` on
           `/collection`. Harmless, and exactly the kind of thing that stops being harmless when someone
           later counts occurrences to decide whether a rule applies. */
        adaptive() && !AUTO_TRACKS.has(variant()) && 'seg-tabs-auto',
        // There is no `wrap`. Both indicator paths assume a single row — the arithmetic fallback
        // strides along one axis, and a wrapped track would need the pill to jump rows rather than
        // travel. A row that genuinely overflows wants `FilterTabs`, whose pills wrap by design; the
        // HIG's 7-segment ceiling is the other half of the answer.
        /* `seg-tabs-fill` beside `w-full`, because "fill" is TWO facts and it used to deliver one:
           the track stretches to its container AND its segments share that width evenly, down to
           their own content. On a `subtle` track the second half came free (it is not
           `seg-tabs-auto`, so the base `grid-auto-columns: 1fr` applied); on `glass` and `immersive`
           it did not, and a filled glass track left its segments in the leading third of a box they
           were supposed to divide. See the class in `styles/index.css` for the specificity note. */
        props.fill && 'w-full seg-tabs-fill',
        props.class,
        props.trackClass,
      )}
      style={{
        // Read by `.seg-tabs::before` to size and place the indicator. `--n` is the only thing the
        // component tells CSS about the tab set.
        '--n': String(Math.max(1, props.tabs.length)),
        // Geometry has to be decided HERE, not in the variant's CSS class: these are INLINE custom
        // properties, and an inline style always beats a class however specific.
        // `.seg-tabs-immersive { --seg-gap: 0.5rem }` was silently losing to this line — measured as a
        // 4px gap where 8px was declared.
        //
        // `immersive` overrides both: its segments are separate buttons, so they need real space
        // between them (8px, not 4), and the track has no padding at all because the pills ARE the
        // control rather than sitting inside a well.
        '--seg-pad': props.variant === 'immersive' ? '0px' : sz().pad,
        '--seg-gap': props.variant === 'immersive' ? '0.5rem' : sz().gap,
        // `activeTone`, as a variable rather than as a class on the active label. The class version had
        // to be swapped by the framework on every switch, which is the whole defect described above;
        // this is one value that never changes after mount and is read by a `:checked` rule.
        '--seg-active-color': (props.activeTone ?? 'text') === 'primary' ? 'var(--primary)' : 'var(--text-primary)',
      }}
    >
      {/*
        `keyed={false}`: a segment is a SLOT. The tab objects are rebuilt on every read at nearly every
        call site (`tabs={[{ id: 'files', label: t('workspace.files') }, …]}`), so v2's keyed default
        would unmount and remount the whole row on any unrelated re-render — and remounting a radio
        group mid-interaction is not a cosmetic problem: it drops focus, and the browser's own checked
        state goes with the old inputs. The index arriving as a plain `number` is the other half of why
        this is right: a slot's position cannot change, which is what lets `--seg-x-N` and
        `:nth-of-type(N+1)` refer to the same segment.
      */}
      <For each={props.tabs} keyed={false}>
        {(tab, i) => {
          const id = () => `${uid}-${tab().id}`;
          const isActive = () => props.activeTab === tab().id;
          return (
            <>
              {/*
                `checked` is bound to the caller's `activeTab`, so the control stays controlled: a tab
                restored from the URL on load, or changed by anything other than a click, still lights
                the right segment. `onChange` rather than `onClick` — it fires for keyboard selection
                too, which a click handler would miss.

                This binding is the one place the framework still touches the selection, and it is
                deliberately not on the critical path: on a click the browser has ALREADY checked the
                radio, so re-applying the same value when the update settles changes nothing on screen.
                It matters for the other direction — a tab set from the URL, or a handler that declines
                the change and leaves `activeTab` where it was.

                BOTH `checked` and `defaultChecked` are needed, for different readers:

                · `checked` sets the DOM PROPERTY, which is what `:checked` matches at runtime. Without
                  it the CSS stops tracking the selection the moment it changes: measured after
                  switching, EVERY input reported `matches(':checked') === false`, so
                  `input:checked + label` matched nothing and the previously-selected label kept its
                  styling while the new one showed none.
                · `defaultChecked` reflects the `checked` ATTRIBUTE, which is the only thing a
                  serialised document carries. Without it the control is unselected and unanimatable
                  with scripts disabled — measured on a script-stripped snapshot, `--i` resolved to
                  `""`. This is v1's `attr:checked` spread, now a typed prop: v2 declares
                  `defaultChecked?: BooleanProperty | RemoveProperty` on `<input>`, so the escape hatch
                  is gone and so is the chance of misspelling a namespace nobody type-checks.

                Neither derives the other: the property leaves the attribute absent, and the attribute
                alone leaves the property stale after the first render.
              */}
              <input
                type="radio"
                name={uid}
                id={id()}
                class="peer"
                checked={isActive()}
                defaultChecked={isActive()}
                onChange={() => props.onTabChange(tab().id)}
              />
              <label
                ref={(el) => {
                  labelEls[i] = el;
                }}
                for={id()}
                role="tab"
                /* A STRING. v2 types the enumerated ARIA attributes as `'true' | 'false'`, and the
                   boolean form silently dropped the attribute on every unselected tab — a tablist
                   whose tabs never announce as not-selected.
                   Reactive, and that is fine: it is announced state, not paint. A screen reader reads
                   the tab it moves to, and the radio's own `:checked` is what the AT actually follows
                   for a radio group. */
                aria-selected={isActive() ? 'true' : 'false'}
                // Icon-only: the label text is gone from the DOM, so the tooltip and the accessible
                // name have to carry it. `title` falls back to the label rather than being left
                // undefined — a bare glyph with no hoverable name is the commonest accessibility
                // failure in a view switch, and `aria-label` alone does not help a sighted mouse user
                // who cannot tell the two icons apart.
                /* `adaptive` joins `iconOnly` here: a collapsed segment shows only its glyph, so a
                   sighted mouse user has nothing to read without one. */
                title={tab().title ?? (props.iconOnly || adaptive() ? tab().label : undefined)}
                /*
                 * Named explicitly whenever the text CAN be hidden, which now includes `adaptive`.
                 *
                 * An earlier version left this to `iconOnly` and argued that adaptive needed no
                 * `aria-label` because the label text is still in the DOM. It is — but it is
                 * `display: none`, and hidden subtrees are excluded from name computation by spec.
                 * Chrome happens to name all five segments correctly anyway (measured through
                 * `Accessibility.getPartialAXTree`: "Unread", "Mentions", "Assigned to me",
                 * "Awaiting my approval", "Archived", every one right with four of them collapsed),
                 * so the bug never showed — in Chrome. Betting a control's accessible name on one
                 * engine's leniency is not a decision, it is an omission that got lucky.
                 *
                 * Setting it when the text is visible costs nothing: the string is identical, and
                 * `aria-label` REPLACES the subtree name rather than adding to it, so nothing is
                 * announced twice.
                 */
                aria-label={props.iconOnly || adaptive() ? tab().label : undefined}
                class={cn(
                  'relative z-10 flex items-center justify-center whitespace-nowrap rounded-full',
                  'font-medium cursor-pointer select-none',
                  // NOTHING here depends on which segment is selected — that is the invariant this
                  // component is built around. Colour (resting, hover, selected) and its transition all
                  // live in styles/index.css on `input:checked + label`, so a switch is a style recalc
                  // rather than a framework update. `transition-colors duration-200` used to be here
                  // and is gone with the colours: Tailwind emits `transition-duration` as its own
                  // declaration, so a utility pair and a CSS-side duration/delay silently half-override
                  // each other — measured on the immersive variant as `delay: 260, duration: 0`, i.e. a
                  // snap where a fade was declared.
                  //
                  // The focus ring lives on the LABEL, driven by the input's focus state: the input is
                  // clipped to 1px, so a ring on it would be invisible. Tailwind's `peer-` variant
                  // reaches a LATER sibling, which is why the input is emitted before its label.
                  'peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30',
                  // Icon-only replaces the size's padding outright rather than adding to it: `px-3.5`
                  // beside `px-2` is a `cn`/tailwind-merge conflict and the loser is whichever came
                  // first, so listing them in the other order would silently keep the wide padding.
                  props.iconOnly ? sz().iconOnlySeg : sz().seg,
                  // `glass` runs 4px shorter than the shared size: `py-1.5` instead of `py-2`, so its
                  // `md` track is 46px with a 36px pill rather than 50/40. Scoped to this variant on
                  // purpose — `subtle` and `immersive` were already under 50px, and trimming the
                  // shared size shifted every section row in lakehouse and idaas along with it.
                  //
                  // The 2px comes off the SEGMENT, not the track, so the indicator's 4px inset is
                  // unchanged and the pill stays centred in the well. The pill follows the new height
                  // automatically because it binds to the label's own box.
                  // `?? 'glass'` because `glass` is the DEFAULT — two callers rely on that and pass no
                  // `variant` at all, so testing the prop for equality without the fallback would
                  // silently miss them.
                  variant() === 'glass' && 'py-1.5!',
                  // Immersive segments are buttons, so they get their own radius and a wider
                  // horizontal padding than a segment sharing a track needs. Not when icon-only:
                  // `px-5` would make a 24px glyph sit in a 64px box and the two-segment switch would
                  // be wider than the search field beside it.
                  variant() === 'immersive' && !props.iconOnly && 'rounded-full px-5',
                  props.segmentClass,
                )}
                data-index={i}
              >
                <Show when={tab().icon}>{(icon) => <Icon name={icon()} size={sz().icon} />}</Show>
                {/* Omitted entirely when icon-only, not hidden with `sr-only`: the label is already on
                    the element as `aria-label`, and a screen reader would otherwise announce the name
                    twice. */}
                <Show when={!props.iconOnly}>
                  {/* `seg-label` is a HOOK, like `seg-count` beside it: adaptive mode hides the
                      text of unchecked segments from the stylesheet, and it needs a selector that
                      cannot also match the glyph or the count. */}
                  <span class="seg-label">{tab().label}</span>
                </Show>
                {/* `seg-count` is a HOOK, not a style: the chip's colour pair is declared beside the
                    label's in styles/index.css so it can key off the same `:checked`. Only the metrics
                    stay as utilities. */}
                <Show when={tab().count !== undefined}>
                  <span class="seg-count text-2xs font-bold tabular-nums">{tab().count}</span>
                </Show>
              </label>
            </>
          );
        }}
      </For>
    </div>
  );
};
