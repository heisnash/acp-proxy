import type { Component } from 'solid-js';
import { For, Show, createEffect, createMemo, onFlush } from 'solid-js';
import { Portal } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

/**
 * ActionSheet — a one-of-N (or set-of-N) choice, from the bottom of the screen.
 *
 * ── Where it is used, and why it lives in `components/ui/` ───────────────────
 *
 * Two callers: the phone settings list, and every `Select` below `sm`. A dropdown of six
 * options is a 36px row list anchored to a trigger, which on a phone is a small target near
 * the edge of the screen; the sheet is the same choice with 52px rows in the thumb zone. One
 * component so both present a choice identically at narrow widths.
 *
 * ── Why a phone gets this instead of a screen ─────────────────────────────────
 *
 * A settings row divides into two kinds, and they want different things:
 *
 *   · a row that owns a FORM (a display name, a table of administrators, a set of domains)
 *     opens a screen. It has fields, help text, a save;
 *   · a row that owns a CHOICE (language, time zone, theme, density) does not. Its whole
 *     content is four labels and a tick, and putting that behind a push transition costs two
 *     navigations to change one value, with a screen in the middle whose only job is to be
 *     left again.
 *
 * The platform answer for the second kind is a sheet — iOS's picker, Android's bottom sheet.
 * The reader stays where they were, the list they came from is still visible behind the
 * scrim, and the choice is one tap.
 *
 * ── Pure CSS both ways, which matters MORE in v2 ─────────────────────────────
 *
 * Entering AND leaving are CSS, with no keyframes and no library:
 *
 *   · `transition-discrete` (`transition-behavior: allow-discrete`) keeps `display` in the
 *     transition, so the element can animate OUT before it is taken away — the thing a plain
 *     conditional render cannot do;
 *   · `starting:` (`@starting-style`) supplies the value to animate FROM on the way in, which
 *     is what makes the first frame `translate-y-full` rather than a jump.
 *
 * v2 has no presence/exit-animation wrapper of its own — `Reveal` orders suspension
 * boundaries, not removals — so this is not a stopgap awaiting a framework feature. It is the
 * mechanism, and the framework's absence of one is the argument for it.
 *
 * ── It renders in a PORTAL, and in v2 that Portal is client-only ──────────────
 *
 * `position: fixed` is not enough on its own. A sheet opened by a `Select` sits wherever that
 * select sits — inside a `Card`, inside a page whose `<main>` carries `overflow-x-clip` for
 * the push transition — and both of those clip it: measured on `/collection`, the top two
 * options of a four-option sheet were cut off by an ancestor several levels up. A portal to
 * `document.body` puts it outside every clipping box and every stacking context in the page.
 *
 * `Portal` now comes from `@solidjs/web` (there is no `solid-js/web` subpath), and it renders
 * NOTHING on the server: children mount fresh after hydration. Correct here — a sheet is
 * closed on first paint by definition, so there is no server output to miss.
 *
 * The element stays MOUNTED and `hidden` when closed. That is why the scrim is `aria-hidden`
 * and the panel is `role="dialog"` with `aria-modal`: a `hidden` subtree is out of the
 * accessibility tree, so nothing offscreen is readable, but the markup is stable across opens.
 */

export interface SheetOption {
  id: string;
  label: string;
  /** A second line — what choosing this means, where the label cannot say it. */
  hint?: string;
  /** A colour dot before the label, for a choice that IS a colour. */
  swatch?: string;
  /** Present but not choosable, with the reason carried by the caller's copy. */
  locked?: boolean;
}

export const ActionSheet: Component<{
  open: boolean;
  onClose: () => void;
  /** What is being chosen. Rendered as the sheet's heading and its accessible name. */
  title: string;
  options: SheetOption[];
  selected: (id: string) => boolean;
  onPick: (id: string) => void;
  /**
   * A SET rather than a choice: picking toggles and the sheet stays open, because "offered
   * languages" is not done until the reader says so. The dismiss button then reads "Close"
   * rather than "Cancel" — every tap has already applied.
   */
  multi?: boolean;
  /** The dismiss button's label. */
  dismissLabel: string;
}> = (props) => {
  let panel: HTMLDivElement | undefined;

  /*
   * Escape closes it, and focus moves into the sheet when it opens.
   *
   * The listener is on the window rather than the panel: a sheet whose scrim has focus (or
   * nothing does, straight after a tap) would otherwise ignore the key. It is added only while
   * open, so nothing outside this component pays for it.
   *
   * ── The v2 shape earns something real here ──────────────────────────────────
   *
   * v1 was a single-argument effect that read `props.open`, bailed, and called `onCleanup`
   * inside itself. That form does not exist in v2 (it is typed `never`), and the replacement
   * is strictly better rather than merely different: the effect fires only when `open` CHANGES,
   * so a parent re-render no longer re-focuses the panel — which in v1 stole focus back from
   * whatever the reader had tabbed to inside the sheet.
   *
   * The `return` on the closed branch is an early exit AND a cleanup of `undefined`, which is
   * the right thing: v2 tears the previous run's cleanup down before running the next, so
   * closing removes the listener without this branch doing anything.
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

  /* No safe-area padding HERE. The inner panel owns it (see `pb-[calc(…)]` below), and putting
     it on both is worse than putting it on one: `cn()` is `twMerge`, the panel's `p-2` comes
     later, and a `pb-*` on this element loses that conflict silently — which is exactly what a
     first attempt did, measuring as "applied" in the source and 8px in the browser. */
  const shell = 'fixed inset-x-0 bottom-0 z-50 transition-discrete duration-300 ease-out';

  return (
    <Portal>
      {/*
        The scrim. A button, not a div: dismissing by tapping outside is an action, and a reader
        on a keyboard gets it from Escape above.

        It DIMS and does not blur. `backdrop-blur` here composited against the settings bar's
        masked `fixed` blur strip and Chromium resampled the backdrop MIRRORED — the page drawn
        twice, once flipped, measured at `800 − y` for every element. Three probes narrowed it
        to the blur itself and there is no CSS-side mitigation. Dimming is also what the
        platform does with an action sheet, so the constraint costs nothing.

        `bg-black/30` is deliberately NOT one of the alphas `styles/index.css` inverts for dark
        mode. A scrim is black in both themes; inverting it to white would make the sheet float
        on a haze.
      */}
      <button
        type="button"
        tabindex="-1"
        aria-hidden="true"
        /*
          `data-portal-surface`, on BOTH layers.

          This renders to `<body>`, so anything that judges "outside" by DOM containment — a
          `Modal`, a `Popover`, a `Dropdown` — counts a tap on the sheet as a tap on the page
          behind it and dismisses itself. The bug that surfaced: the filter popover on a phone
          vanished the moment you touched a select inside it, taking the sheet with it.

          The attribute is this codebase's marker for that and the dismissal guards read it. It
          goes on the scrim too — tapping the scrim must close the SHEET, not the panel that
          opened it.
        */
        data-portal-surface="sheet"
        /* Locks the document behind the sheet — see `html:has([data-scroll-lock])`. Only while
           OPEN: this element stays mounted when closed so it can animate out, and a permanent
           marker would lock the page for the app's whole life. A selector rather than a
           counter, so two overlays can be open and the first to close does not unlock. */
        data-scroll-lock={props.open ? '' : undefined}
        onClick={props.onClose}
        class={cn(
          'fixed inset-0 z-40 bg-black/30 transition-[opacity,display] transition-discrete duration-300',
          props.open ? 'block opacity-100 starting:opacity-0' : 'hidden opacity-0',
        )}
      />

      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        data-portal-surface="sheet"
        tabindex="-1"
        class={cn(
          shell,
          'transition-[opacity,translate,display]',
          /*
            The sheet is a card, not a screen: it keeps the small inset the list under it uses,
            and the bottom one clears a home indicator.

            48rem (768px), not the 36 it was. A sheet appears wherever the phone layout does,
            and that reaches 767px on `/settings` — where a 576px cap left ~85px of dead scrim
            either side of a control the reader had just tapped, reading as a sheet that failed
            to open properly. The cap now sits at the width the layout itself stops at.
          */
          'mx-auto w-full max-w-3xl p-2 pb-[calc(0.5rem+var(--safe-bottom))]',
          'outline-hidden',
          props.open
            ? 'block translate-y-0 opacity-100 starting:translate-y-full starting:opacity-0'
            : 'hidden translate-y-full opacity-0',
        )}
      >
        <div class="overflow-hidden rounded-[1.125rem] bg-white/85 backdrop-blur-xl">
          <p class="px-4 py-3 text-center text-13 font-semibold text-text-muted">{props.title}</p>

          {/*
            UNKEYED, the opposite of `Toast`'s list, and for the reason that decides it: these
            rows are stable SLOTS whose values change. A caller re-derives its option list when
            a tick moves, when a `locked` flag flips, or — as `Select` used to — because the
            array is rebuilt by a `.map()` on every read, and a keyed `For` would then unmount
            and remount every row on each of those, restarting the row's colour transition
            under the reader's finger.

            The sheet's own animation belongs to the sheet, not to a row, so nothing here needs
            the keyed behaviour `Toast` depends on.
          */}
          <For each={props.options} keyed={false}>
            {(opt) => {
              const on = () => props.selected(opt().id);
              return (
                <button
                  type="button"
                  disabled={opt().locked}
                  /* A STRING, not a boolean — v2's enumerated ARIA attributes reject
                     booleans, and the old form was a latent defect rather than a typing
                     nuisance: `false` tends to remove the attribute, so an unselected row
                     announced nothing at all instead of "not pressed". */
                  aria-pressed={on() ? 'true' : 'false'}
                  onClick={() => {
                    const id = opt().id;
                    if (props.multi) return props.onPick(id);
                    /* Single choice: dismiss, then report once the dismissal has landed. The pick
                       usually feeds a query or a navigation, and Solid 2 holds every write of a
                       frame that starts async work — reporting first kept the sheet up until the
                       data answered. */
                    props.onClose();
                    onFlush(() => props.onPick(id));
                  }}
                  class={cn(
                    'relative flex w-full items-center gap-3 px-4 py-3 min-h-13 text-start transition-colors',
                    // The same inset hairline the list rows use, so a sheet reads as the same
                    // material as the screen it came from. `color-mix` off `--text-primary`
                    // rather than a `bg-black/N` utility, so it inverts for free — the
                    // `html.dark` block lists SELECTORS, and a `before:bg-black/5` has no
                    // entry there and measured as invisible on a dark card.
                    'before:absolute before:top-0 before:end-0 before:start-4 before:h-px',
                    'before:bg-[color-mix(in_oklab,var(--text-primary)_8%,transparent)]',
                    opt().locked ? 'opacity-60' : 'hover:bg-black/[0.03] active:bg-primary/[0.06]',
                  )}
                >
                  <Show when={opt().swatch}>
                    {(swatch) => <span class="size-4 shrink-0 rounded-full" style={{ 'background-color': swatch() }} />}
                  </Show>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-17 leading-tight text-text-primary">{opt().label}</span>
                    <Show when={opt().hint}>{(hint) => <span class="mt-0.5 block text-xs text-text-muted">{hint()}</span>}</Show>
                  </span>
                  {/* The tick is the only state marker. `aria-pressed` carries it for a screen
                      reader, so this is decoration and nothing depends on it. */}
                  <Show when={on()}>
                    <Icon name={opt().locked ? 'lock' : 'check'} class="shrink-0 text-primary" style={{ 'font-size': '20px' }} />
                  </Show>
                </button>
              );
            }}
          </For>
        </div>

        {/* A separate card, as the platform does it: dismissing is not one of the choices, and
            a row inside the same list would read as one. */}
        <button
          type="button"
          onClick={props.onClose}
          class="mt-2 w-full rounded-[1.125rem] bg-white/85 py-3 text-17 font-semibold text-primary backdrop-blur-xl transition-colors hover:bg-white/90 active:bg-primary/[0.06]"
        >
          {props.dismissLabel}
        </button>
      </div>
    </Portal>
  );
};
