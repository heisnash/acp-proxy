import type { Component } from 'solid-js';
import { Show, createEffect, createMemo } from 'solid-js';
/* `JSX` is on `@solidjs/web` in v2, not on `solid-js` — the renderer owns the types now. */
import { Portal, type JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';
import { Icon } from './Icon';

/**
 * Sheet — a surface that rises from the bottom of the screen and holds ARBITRARY content.
 *
 * ── What this is, against the `ActionSheet` beside it ─────────────────────────
 *
 * `ActionSheet` presents a CHOICE: it takes an options list, renders 52px rows and a tick, and
 * closes when one is picked. It cannot show anything else — no form, no detail panel, no chart —
 * because its whole API is `options`/`selected`/`onPick`.
 *
 * This one takes `children`. It is the container the platform calls a sheet: a detail panel on a
 * phone, a form, a filter panel, a row's worth of metadata. The two are deliberately separate
 * rather than one component with a mode prop, because their APIs have nothing in common.
 *
 * (That word is deliberately unquoted, and this note is the reason. `scripts/icon-scan.mjs` is
 * over-inclusive by design — every QUOTED snake_case token, BACKTICKS INCLUDED, intersected with
 * the font's real names — and the word happens to be a Material Symbols glyph name, so quoting it
 * in a comment added an entry to `src/generated/icon-font.ts` from prose alone. Harmless in effect,
 * since a false positive costs a few bytes where a false negative renders a word at 113px, but it
 * is a generated-file diff with no cause a reader can find. Two rounds went to it here: the first
 * fix quoted the word again while explaining the problem.)
 *
 * ── The two detents, and why the fill differs between them ───────────────────
 *
 * `half` (the default) is an INSET card: all four corners pulled in, the page visible above and
 * a strip of scrim down each side at width. That visible page is the affordance — it says the
 * reader has not left where they were, which is the entire difference between a sheet and a
 * pushed screen.
 *
 * `full` is FLUSH: square bottom corners meeting the screen edge, no side inset, a fixed height
 * just short of the viewport, and a more opaque fill (`.glass-sheet-full`). The opacity is not
 * decoration — at full height there is nothing above the sheet to show through, so the reader has
 * in fact left the previous context, and the partial detent's alpha then reads as a screen that
 * failed to finish painting. iOS 26 makes the same distinction in words ("recedes and grows more
 * opaque"); `docs/design-language.md` §5.4 and the token's own comment carry the provenance.
 *
 * Pick by content, not by taste: `full` is for a screen's worth (a form, a detail panel), `half`
 * for something short enough that a fixed tall box would be mostly empty.
 *
 * ── 640px, and where that number comes from ──────────────────────────────────
 *
 * `max-w-[40rem]` is Android's `SheetDefaults.SheetMaxWidth` — 640dp, a shipped constant. It is
 * here because of the half of Google's presentation-change rule that gets skipped: "don't stretch
 * components — allow the component to change presentation AND SET A MAX WIDTH". A sheet on a
 * 1000px window is a 640px centred card, not a full-bleed band.
 *
 * It is deliberately NOT `ActionSheet`'s 768: that cap was derived from where the phone LAYOUT
 * stops (`/settings` swaps shape at 768, and a narrower cap left dead scrim beside a control the
 * reader had just tapped), which is a fact about that component's callers. This one appears
 * wherever a single pane does, up to `lg`, so it takes the platform constant instead. Two caps
 * with two stated reasons beats one cap with none — see `docs/design-language.md` §8.
 *
 * ── When a sheet is the WRONG presentation ───────────────────────────────────
 *
 * At two panes it is. The rule is bound to the PANE COUNT rather than to a width — Android's
 * `Levitate.onlyIfSinglePane` — so the caller asks `createTwoPanes()` and renders its side column
 * instead of mounting this. That is the caller's decision because a portal cannot join the
 * caller's grid: this component renders to `<body>` to escape the clipping boxes above it, and a
 * real pane has to be IN the layout. `docs/design-language.md` §6.4 has the argument, including
 * why we take a sheet here where strict Android grounds would take a full-screen destination.
 *
 * ── Mechanism: the same one `ActionSheet` proved, and the trap next to it ─────
 *
 * Entering and leaving are both CSS: `transition-discrete` keeps `display` in the transition so
 * the element can animate out before it is taken away, and `starting:` supplies the value to
 * animate FROM. v2 ships no presence wrapper, so this is the mechanism rather than a stopgap.
 *
 * The trap is the split between the two elements below. The positioning wrapper owns the
 * transition; the INNER element owns the glass. It cannot be one element: `.glass-dropdown` is in
 * the theme-crossfade selector list in `styles/index.css`, that list declares the `transition`
 * SHORTHAND, a shorthand resets `transition-property`, and these classes are emitted after
 * Tailwind's — so a `transition-[opacity,translate,display]` utility on the same element loses on
 * source order and the sheet stops animating, with every class in the list looking correct. It is
 * the `TextField` trap in CLAUDE.md, and the separation is what makes it unreachable here.
 */

export const Sheet: Component<{
  open: boolean;
  onClose: () => void;
  /** The sheet's accessible name, and its visible heading unless `hideTitle` is set. */
  title: string;
  /**
   * Keep `title` as the accessible name but draw no header. For a sheet whose content already
   * opens with its own heading — two headings stacked is the defect this prevents.
   */
  hideTitle?: boolean;
  /** See the note above: `full` is a screen's worth of content, `half` is short content. */
  detent?: 'half' | 'full';
  /** A control at the header's trailing edge — a Done, a switch to an edit mode. */
  headerAction?: JSX.Element;
  /**
   * Drop the grabber. It is a HINT that the surface is dismissible, not a drag target (there is
   * no drag-to-dismiss here — that needs a pointer handler and a rubber-band, and neither is
   * worth adding until something asks for it), so a sheet with a visible close control can lose
   * it without losing information.
   */
  noHandle?: boolean;
  /** Extra classes for the scrolling content region. */
  class?: string;
  children: JSX.Element;
}> = (props) => {
  let panel: HTMLDivElement | undefined;

  const full = () => props.detent === 'full';

  /*
   * Escape closes, and focus moves into the sheet on open.
   *
   * The two-argument `createEffect` is v2's shape and it earns something here: the effect fires
   * only when `open` CHANGES, so a parent re-render cannot steal focus back from whatever the
   * reader has tabbed to inside the sheet. The listener is on the window rather than the panel
   * because straight after a tap nothing in here may hold focus yet.
   *
   * There is no focus TRAP, matching `ActionSheet`. Tab can leave for the page behind, which is
   * wrong for a modal and is a known, shared gap rather than an oversight in this file; fixing it
   * belongs in one place for all four overlays.
   */
  createEffect(
    /* Through a memo: Solid 2 effects do not compare, so a bare `() => props.open` would re-run
       the body on any upstream change that leaves `open` as it was. The memo's `===` is what makes
       "fires only when `open` CHANGES" below true. */
    createMemo(() => !!props.open),
    (open) => {
      if (!open) return;
      panel?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') props.onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    },
  );

  return (
    <Portal>
      {/*
        The scrim DIMS and does not blur. `backdrop-filter` on a full-viewport scrim makes
        Chromium resample the backdrop MIRRORED — the page drawn again, flipped about the
        viewport's centre, measured at `800 − y` — and three probes found no CSS-side mitigation.
        It is also what the platform does under a sheet, so the constraint costs nothing.

        `bg-black/30` is deliberately outside the set of alphas `styles/index.css` inverts for
        dark mode: a scrim is black in both themes, and inverting it to white would make the sheet
        float on a haze.

        A `<button>` rather than a div, because dismissing by tapping outside is an action. A
        reader on a keyboard gets the same from Escape, so it is `aria-hidden` and unreachable by
        Tab rather than announced twice.
      */}
      <button
        type="button"
        tabindex="-1"
        aria-hidden="true"
        /* Both layers carry it. This subtree is in `<body>`, so anything judging "outside" by DOM
           containment — a `Popover`, a `Dropdown`, a `Modal` — would count a tap in here as a tap
           on the page behind and dismiss itself, taking the sheet with it. */
        data-portal-surface="sheet"
        /* Locks the document behind the sheet (`html:has([data-scroll-lock])`), and only while
           OPEN: this element stays mounted when closed so it can animate out, and a permanent
           marker would lock the page for the app's whole life. */
        data-scroll-lock={props.open ? '' : undefined}
        onClick={props.onClose}
        class={cn(
          'fixed inset-0 z-40 bg-black/30 transition-[opacity,display] transition-discrete duration-300',
          props.open ? 'block opacity-100 starting:opacity-0' : 'hidden opacity-0',
        )}
      />

      {/* The POSITIONING wrapper. Transition and translate live here; see the trap in the header
          comment for why the glass cannot. */}
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        data-portal-surface="sheet"
        tabindex="-1"
        class={cn(
          'fixed inset-x-0 bottom-0 z-50 mx-auto w-full outline-hidden',
          'transition-[opacity,translate,display] transition-discrete duration-300 ease-out',
          /* 640 = Android's `SheetMaxWidth`. See the header comment. */
          'max-w-[40rem]',
          /* The inset detent keeps the 8px gutter the lists under it use, plus the home
             indicator; the flush one gives its bottom padding to the inner surface instead, so
             the fill reaches the screen edge and the CONTENT still clears the indicator. */
          full() ? 'p-0' : 'p-2 pb-[calc(0.5rem+var(--safe-bottom))]',
          props.open
            ? 'block translate-y-0 opacity-100 starting:translate-y-full starting:opacity-0'
            : 'hidden translate-y-full opacity-0',
        )}
      >
        <div
          class={cn(
            'glass-dropdown flex flex-col overflow-hidden',
            /* `rounded-3xl` is the app's card radius, so a sheet reads as the same material as
               the cards it covers. The flush detent drops the bottom pair rather than picking a
               second value — a corner that meets the screen edge has nothing to be concentric
               with. */
            full()
              ? [
                  'glass-sheet-full rounded-t-3xl',
                  /* A FIXED height, which is what makes this detent mean something: a sheet
                     whose content is short would otherwise render identically to `half` while
                     wearing the opaque fill, and the fill would then look arbitrary. The gap at
                     the top is the sliver of page that keeps it a sheet rather than a screen. */
                  'h-[calc(100dvh-var(--safe-top)-1.5rem)]',
                ]
              : ['rounded-3xl', 'max-h-[70dvh]'],
          )}
        >
          {/* The grabber. 36×4px: iOS's is a 36pt-wide grabber and Android's docked drag handle
              is 32×4dp, and the wider one is the atom's reference (`design-language.md` §0).
              Mixed from `--text-primary` rather than a `bg-black/N` utility, so it inverts for
              free — the `html.dark` block lists SELECTORS, and an unlisted alpha measures as
              invisible on a dark surface. */}
          <Show when={!props.noHandle}>
            <div class="flex shrink-0 justify-center pt-2.5 pb-1">
              <span class="h-1 w-9 rounded-full bg-[color-mix(in_oklab,var(--text-primary)_22%,transparent)]" />
            </div>
          </Show>

          <Show when={!props.hideTitle}>
            {/* Bold and leading-aligned, not centred. That is iOS 26's own change to sheet and
                alert type ("bolder and left-aligned"), and it is what every heading in this app
                already does. */}
            <div class="flex shrink-0 items-center gap-2 px-4 pt-2 pb-3">
              <h2 class="min-w-0 flex-1 truncate text-17 font-bold text-text-primary">{props.title}</h2>
              <Show
                when={props.headerAction}
                fallback={
                  /* The default trailing control. 44px, `icon-xl`'s size, because a label-less
                     control is a circle — see CLAUDE.md's shape rule.

                     NOT `.glass-control`: that would be glass sampling glass, which Apple
                     prohibits and which in CSS terms cannot work anyway — a `backdrop-filter`
                     inside a filtered ancestor samples only what is painted between the two,
                     i.e. this sheet's own fill. A flat tint mixed off the text colour is both
                     correct and cheaper. */
                  <button
                    type="button"
                    onClick={props.onClose}
                    aria-label={tr('common.close', 'Close')}
                    class="flex size-11 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--text-primary)_8%,transparent)] text-text-secondary transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_14%,transparent)] active:bg-primary/[0.08]"
                  >
                    <Icon name="close" style={{ 'font-size': '20px' }} />
                  </button>
                }
              >
                {(action) => <div class="shrink-0">{action()}</div>}
              </Show>
            </div>
          </Show>

          {/*
            The scrolling region, and `overscroll-contain` is load-bearing rather than polish:
            without it, reaching the end of the sheet's own scroll hands the gesture to the
            document — which is locked, so on iOS the page rubber-bands under a modal surface and
            reads as the sheet coming apart.

            `pb` clears the home indicator in the flush detent, where the wrapper gave up its own
            bottom padding so the FILL could reach the screen edge.
          */}
          <div
            class={cn(
              'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4',
              full() ? 'pb-[calc(1rem+var(--safe-bottom))]' : 'pb-4',
              props.class,
            )}
          >
            {props.children}
          </div>
        </div>
      </div>
    </Portal>
  );
};
