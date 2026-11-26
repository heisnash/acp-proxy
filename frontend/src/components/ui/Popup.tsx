import type { Component } from 'solid-js';
import { Show, createUniqueId } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { createDialogHost } from '@/lib/topLayer';
import { tr } from '@/lib/translate';

/**
 * Popup — one surface with two presentations: a full SCREEN on a phone, a 560px dialog above `md`.
 *
 * ── Why this is a third overlay and not a prop on one of the two ──────────────
 *
 * The three differ in what the reader is being told, and the mechanism follows from that rather
 * than the other way round:
 *
 *   `Sheet`   you have NOT left the page. A card over a page still visible above it, dismissed by
 *             tapping what shows. A `Portal`, so the page behind stays live.
 *   `Modal`   a short decision or a small form, as a centred card at EVERY width. On a phone that
 *             is a card with 16px gutters, which is right for two fields and wrong for a screen's
 *             worth.
 *   `Popup`   you HAVE left the page, for as long as this is up: a create form, a wizard step, a
 *             detail screen presented modally. On a phone it takes the whole viewport; from `md` it
 *             is a dialog, because a 393px-wide screen and a 1440px-wide screen do not agree about
 *             what "a screen's worth" means.
 *
 * A `fullScreen` prop on `Modal` would express the geometry and not the semantics, and it would
 * have to fight `Modal`'s `size` scale (five max-widths) over which one wins below `md`. This is
 * the phone-first component: it is designed at 393px and widened, which is why the full-bleed form
 * is the UNPREFIXED base here and every `md:` class is the desktop addition (per
 * `docs/design-language.md` §0 — a bare utility you have to edit is the signal that the phone is
 * about to move with it).
 *
 * ── 560, and where that number comes from ────────────────────────────────────
 *
 * `max-w-[35rem]` is Android's dialog maximum — 560dp, a shipped constant — deliberately NOT
 * Konsta's 640, which is its SHEET width. This is a dialog above `md`, so it takes the dialog's
 * number; `Sheet` takes 640 for the same reason in the other direction. Google's minimum (280) is
 * not expressed as a class because it cannot bind: the card is only ever a card at `md` and up,
 * where the viewport is at least 768.
 *
 * The rule behind both is the half of Android's presentation-change guidance that gets skipped:
 * "allow the component to change presentation AND SET A MAX WIDTH". A surface that has changed
 * presentation but not gained a max width has not been adapted — it has been stretched.
 *
 * ── One material at both widths, and the mechanical reason there is no choice ──
 *
 * The panel is `.glass-dropdown` at every width: 0.6 fill, `blur(32px) saturate(180%)`, the
 * specular rim. Not `.glass-sheet-full`, and not for a taste reason — `.glass-panel`,
 * `.glass-dropdown` and friends are plain CLASSES rather than `@utility`s, so `md:glass-dropdown`
 * compiles to nothing and a per-breakpoint material is not available at all without an
 * `!important` override. That is the trap CLAUDE.md names for `Toolbar`'s `panel` prop, and here it
 * happens to point at the right answer, so it costs nothing.
 *
 * It is worth saying why the opaque fill `Sheet` uses is not wanted anyway. That token exists for a
 * sheet that has been EXPANDED to full height — the one sheet behaviour iOS 26 states in words
 * ("recedes and grows more opaque") — and its argument is comparative: a partial sheet and a full
 * one are the same material, so at full height the alpha that read as "the page is still there"
 * starts reading as a surface that failed to finish painting. `Popup` has no partial state to be
 * compared against, and 0.6 behind a 32px blur is the alpha every menu in this app is built on,
 * measured at 9.09:1 light and 6.43:1 dark for a label over it.
 *
 * ── Mechanism: the native dialog, and the one variant that must not be dropped ─
 *
 * `<dialog>` + `showModal()` via `createDialogHost`, so this gets inertness (not merely a cover),
 * Escape, initial focus and the top layer from the platform — see `lib/topLayer.ts` for the
 * Kobalte-replacement table and for why a popup opened INSIDE this one must mount into the dialog.
 *
 * `open:flex` is load-bearing, not tidy: a closed `<dialog>` is `display: none` from the UA
 * stylesheet, any author declaration beats the UA origin, and a bare `flex` therefore leaves a
 * full-viewport transparent box with live pointer events over every page that merely MOUNTS one.
 * `Modal`'s comment has the measurement.
 *
 * The scrim DIMS and does not blur. `Modal`'s still blurs, as a documented carry-over on notice —
 * a blurred full-viewport scrim makes Chromium resample the backdrop MIRRORED, and three probes
 * found no CSS-side mitigation — so a new surface does not inherit it.
 */
export const Popup: Component<{
  open: boolean;
  onClose: () => void;
  /** The dialog's accessible name, and its visible heading unless `hideTitle` is set. */
  title: string;
  /**
   * Keep `title` as the accessible name but draw no heading text — for content that opens with its
   * own. The header itself stays, because it holds the only way out on a phone.
   */
  hideTitle?: boolean;
  /** A line under the title. `aria-describedby` is wired to it. */
  description?: string;
  /** A control at the header's trailing edge, before the close button — a Save, a mode switch. */
  headerAction?: JSX.Element;
  /**
   * A row pinned below the scrolling body: a form's actions, a primary button. It exists because
   * this is the one overlay here that is a whole screen on a phone — actions inside a screen's
   * worth of scroll are actions the reader has to hunt for, and on a phone the bottom of the
   * screen is also the thumb zone. Above `md` the panel is short enough that `FormActions` at the
   * end of `children` is just as good, which is what `Modal`'s callers do.
   */
  footer?: JSX.Element;
  /** Extra classes for the scrolling body. */
  class?: string;
  children: JSX.Element;
}> = (props) => {
  const host = createDialogHost(() => props.open);
  const titleId = createUniqueId();
  const descId = createUniqueId();

  return (
    <dialog
      ref={host.ref}
      /*
       * Everything before `open:flex` undoes a UA default (`width`/`height: fit-content`,
       * `margin: auto`, the `max-*` pair, `border: solid`, `background: canvas`, and
       * `color: canvastext` — the last of which is a system colour that would stop text following
       * the `--text-*` variables `html.dark` redefines). `Modal` carries the same list and explains
       * each one; this is the same element doing the same job.
       *
       * No `transform` and no `filter` on this root, on purpose: either would make it a containing
       * block for the `position: fixed` descendants a portalled popup mounts into it.
       *
       * The geometry is the phone-first half. Below `md` the dialog has no padding and the panel
       * stretches to fill it — the panel IS the screen. From `md` it becomes a centred box with a
       * 16px gutter that also clears both safe areas, which is what makes the card reachable on a
       * short window (Android: "reposition dialogs to be reachable").
       */
      class="fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none border-0 bg-transparent text-inherit backdrop:bg-transparent open:flex items-stretch justify-center p-0 md:items-center md:p-4 md:pt-[max(1rem,var(--safe-top))] md:pb-[max(1rem,var(--safe-bottom))]"
      /* The page behind a native modal still scrolls in Chromium, so the marker stays.
         `html:has([data-scroll-lock])` does the locking — a selector rather than a counter, so two
         overlays open at once cannot unlock each other. */
      data-scroll-lock={props.open ? '' : undefined}
      /* Escape. `preventDefault()` stops the platform closing the element on this frame: the close
         has to travel through `onClose` so the caller stays the owner of `open` and the exit
         animation gets its `DIALOG_EXIT_MS`. Without the guard the element vanishes instantly while
         the caller's state still says "open", and the next open is a no-op. */
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      /* Tapping outside closes, matching `Modal`. Below `md` there is no outside — the panel covers
         the dialog — so this is the desktop path only, which is also the width where a stray click
         on the page is a plausible gesture. `[data-portal-surface]` is what keeps a click on a row
         of a dropdown opened INSIDE this popup from counting as a click on the page. */
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-portal-surface]')) return;
        props.onClose();
      }}
      aria-labelledby={props.hideTitle ? undefined : titleId}
      aria-label={props.hideTitle ? props.title : undefined}
      aria-describedby={props.description ? descId : undefined}
    >
      {/* Conditional so the entrance animation runs on EVERY open rather than only the first: the
          element is permanent, the contents are remounted per open. */}
      <Show when={host.mounted()}>
        <div
          class="absolute inset-0 bg-black/20 data-[expanded]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[expanded]:fade-in-0 duration-200"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
        />
        <div
          /* Marks this as "inside" for every dismissal test in the project, and tells a nested
             `Select` to present a dropdown rather than a sheet — a sheet over a modal screen covers
             the thing that opened it, and dismissing it reads as dismissing the form. */
          data-portal-surface="popup"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
          class={cn(
            'relative flex w-full min-w-0 flex-col overflow-hidden glass-dropdown',
            /* Phone: the whole viewport, square corners. Desktop: a 560px card with the app's own
               card radius, tall enough to be worth opening and capped so a long form scrolls
               inside it rather than pushing its own header off screen. */
            'h-full rounded-none',
            'md:h-auto md:max-h-[calc(100dvh-2rem)] md:max-w-[35rem] md:rounded-3xl',
            /* Enter and exit are MIRRORS, and the vector differs by width because the two
               presentations arrive from different places: a screen slides up from the bottom edge
               it will occupy, a dialog grows out of the middle. Declaring only the enter half is
               the defect `Modal` records — the open looks considered and the close looks like a
               crash.
               `duration-200` at both widths is not a taste call: `DIALOG_EXIT_MS` in
               `lib/topLayer.ts` is how long the close is delayed before `close()` drops the
               element out of the top layer, and a longer exit here would simply be cut off. */
            'data-[expanded]:animate-in data-[closed]:animate-out duration-200',
            'max-md:data-[expanded]:slide-in-from-bottom max-md:data-[closed]:slide-out-to-bottom',
            'md:data-[expanded]:zoom-in-95 md:data-[expanded]:fade-in',
            'md:data-[closed]:zoom-out-95 md:data-[closed]:fade-out-0',
          )}
        >
          {/*
            The header. It is unconditional, unlike `Modal`'s, because below `md` it holds the only
            way out: there is no scrim to tap, and a screen whose sole exit is the hardware Escape
            key is not a phone screen.

            `pt` clears the status bar on a phone and reverts to the panel's own padding from `md`,
            where the dialog root has already paid for the safe area.
          */}
          <div class="flex shrink-0 items-center gap-2 px-4 pt-[max(0.75rem,var(--safe-top))] pb-3 md:px-6 md:pt-5 md:pb-4">
            <div class="min-w-0 flex-1">
              <Show when={!props.hideTitle}>
                {/* 17px on a phone, 20px from `md`. 17 is the iOS bar-title metric this app's
                    phone chrome is built around; both are bold and leading-aligned, which is iOS
                    26's own change to sheet and alert type ("bolder and left-aligned") and what
                    every heading here already does. */}
                <h2 id={titleId} class="truncate text-17 font-bold text-text-primary md:text-xl">
                  {props.title}
                </h2>
              </Show>
              <Show when={props.description}>
                <p id={descId} class="mt-0.5 text-sm text-text-muted">
                  {props.description}
                </p>
              </Show>
            </div>
            <Show when={props.headerAction}>{(action) => <div class="shrink-0">{action()}</div>}</Show>
            {/*
              44px on a phone, 36 from `md`. The shrink is deliberate and it is Android's rule
              rather than a saving: component density follows the INPUT, not the width
              (`shouldUsePrecisionPointerComponentSizing`), so 44 is the floor for a thumb and a
              mouse is allowed the smaller box.

              NOT `.glass-control`: that would be glass sampling glass, which Apple prohibits and
              which cannot work in CSS anyway — a `backdrop-filter` inside a filtered ancestor sees
              only what is painted between the two, i.e. this panel's own fill. A flat tint mixed
              off the text colour inverts for free, since the `html.dark` block lists SELECTORS and
              an unlisted `bg-black/N` variant measures as invisible on a dark surface.
            */}
            <button
              type="button"
              onClick={props.onClose}
              aria-label={tr('common.close', 'Close')}
              class="flex size-11 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--text-primary)_8%,transparent)] text-text-secondary transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_14%,transparent)] active:bg-primary/[0.08] md:size-9"
            >
              <Icon name="close" style={{ 'font-size': '20px' }} />
            </button>
          </div>

          {/*
            The scrolling body. `overscroll-contain` is load-bearing rather than polish: without it
            reaching the end of this scroll hands the gesture to the document — which is locked — so
            on iOS the page rubber-bands under a modal screen and reads as the surface coming apart.

            No negative-margin/padding pair, and that is not an omission. `Modal` needs
            `-mx-6 px-6 -my-2 py-2` because ITS padding is on the panel, i.e. outside the scroll
            container, so a focus ring on a field at the body's edge is clipped by the scroller.
            Here the padding is on the scroller itself, so a ring sits inside the padding and
            nothing clips it; `py-2` is what gives the top-most field's ring somewhere to be.
          */}
          <div class={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 md:px-6', props.class)}>
            {props.children}
          </div>

          {/* The pinned action row. `pb` clears the home indicator on a phone; the hairline is
              mixed from `--text-primary` rather than a `border-black/N` utility so it inverts with
              the theme. */}
          <Show when={props.footer}>
            {(footer) => (
              <div class="shrink-0 border-t border-[color-mix(in_oklab,var(--text-primary)_8%,transparent)] px-4 pt-3 pb-[max(0.75rem,var(--safe-bottom))] md:px-6 md:py-4">
                {footer()}
              </div>
            )}
          </Show>
        </div>
      </Show>
    </dialog>
  );
};
