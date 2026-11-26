import type { Component } from 'solid-js';
import { Show, createUniqueId } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { createDialogHost } from '@/lib/topLayer';
import { tr } from '@/lib/translate';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: JSX.Element;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  /** Set false to hide the × button (e.g. a blocking wizard step). */
  showClose?: boolean;
  /** Extra header content, left of the close button. */
  headerRight?: JSX.Element;
}

const sizeStyles = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-[calc(100vw-4rem)]',
};

/**
 * Modal — a glass dialog, on the platform's `<dialog>`.
 *
 * `onClose` fires for every close path: the scrim, Escape, the × button.
 *
 * The body scrolls internally once the content exceeds the capped height, so a long form never pushes
 * the header off-screen.
 *
 * ── What replaced Kobalte, item by item ───────────────────────────────────────
 *
 * v1 was `@kobalte/core/dialog`. Everything it supplied has a native counterpart, and naming them
 * individually is the point — this is the file that decided whether dropping Kobalte was viable:
 *
 *   | Kobalte gave us      | the platform gives us                                              |
 *   | focus trap           | `showModal()` — the rest of the document is INERT, not merely covered |
 *   | initial focus        | `showModal()` focuses the first tabbable child, or `autofocus`      |
 *   | Escape to close      | the `cancel` event                                                 |
 *   | scroll lock          | still ours (`data-scroll-lock`) — see below                        |
 *   | `role`/`aria-modal`  | implicit on `<dialog>` once shown modally                          |
 *   | z-index stacking     | the top layer, which cannot be out-stacked by anything             |
 *   | outside-click        | still ours, and BETTER — see the `data-portal-surface` note below  |
 *
 * The two that remain ours are the two Kobalte got wrong for this codebase anyway.
 *
 * **Scroll lock.** A native modal dialog does not stop the page behind it from scrolling in Chromium,
 * so the marker attribute stays: `html:has([data-scroll-lock])` in the stylesheet does the locking,
 * as a selector rather than a counter so two overlays open at once cannot unlock each other. Same
 * mechanism `ActionSheet` and the mobile drawer use.
 *
 * **Outside-click.** Kobalte judged "outside" by DOM containment and a `Portal` renders to `<body>`,
 * so clicking a row in a dropdown opened from a form counted as clicking the page and closed the
 * whole form — losing everything typed. v1's fix was three separate handlers
 * (`onPointerDownOutside`, `onFocusOutside`, `onInteractOutside`) each re-testing
 * `.closest('[data-portal-surface]')`. Here there is one handler, because the top layer removes the
 * cause: a popup opened inside this dialog must mount inside it (`topLayerMount`, or it would be
 * inert), so it is genuinely a descendant and containment is the right test again. The attribute
 * survives as the marker for "this is part of the dialog", which is also what `Select` reads to open
 * a dropdown instead of a sheet inside a modal.
 *
 * **Not `::backdrop`.** The scrim is a real `<div>` and the dialog's own `::backdrop` is transparent.
 * `::backdrop` would be one fewer element, and it cannot be reached by the `html.dark` inversion
 * block, it inherits from nothing, and animating it is uneven across engines. A div keeps v1's exact
 * declarations — including the inline `backdrop-filter`, which is deliberately still here: see the
 * note at the scrim.
 */
export const Modal: Component<ModalProps> = (props) => {
  const host = createDialogHost(() => props.open);
  const titleId = createUniqueId();
  const descId = createUniqueId();

  return (
    <dialog
      ref={host.ref}
      /*
       * The dialog element IS v1's full-viewport flex wrapper, so the tree is one element shallower
       * than it was rather than one deeper.
       *
       * Everything before `flex` undoes a UA default: `<dialog>` ships `width`/`height: fit-content`,
       * `margin: auto`, `max-width`/`max-height: calc(100% - …)`, `border: solid` and
       * `background: canvas`. Missing any one of them is visible — a leftover `border: solid` draws a
       * hairline box around the scrim, and `background: canvas` paints an opaque sheet over the page
       * that the glass panel then sits on, i.e. the whole design language gone in one property.
       *
       * `text-inherit` is the subtle one: the UA also sets `color: canvastext`, which is a
       * system colour that flips with `color-scheme` — so text inside a modal would stop following
       * the `--text-*` variables `html.dark` redefines, and only for children that rely on
       * inheritance rather than carrying their own `text-text-*`.
       *
       * No `transform` and no `filter` here, on purpose: either would make this a containing block
       * for the `position: fixed` descendants a portalled popup mounts (see `topLayerMount`).
       *
       * ── `open:flex`, and never a bare `flex` ─────────────────────────────────
       *
       * This one variant is the difference between a working page and a dead one, and it took a
       * click that could not land to find it.
       *
       * A closed `<dialog>` is `display: none` — but that comes from the UA stylesheet
       * (`dialog:not([open])`), and ANY author declaration beats the UA origin whatever its
       * specificity. So a bare `flex` here displays a closed dialog: `fixed inset-0 h-full w-full`
       * then makes it a full-viewport, fully transparent, empty box with `pointer-events: auto`
       * sitting above the page. Measured on `/settings/general` before this fix — `open: false`,
       * `display: flex`, a 1280×800 rect, and `elementFromPoint` returning the DIALOG at every
       * probe. Every control on the route was unclickable, on a route that merely MOUNTS a dialog
       * without ever opening one.
       *
       * Nothing catches that: the content is behind `mounted()` so the page looks perfectly
       * normal, there is no error, no warning, and the snapshot is correct — the element is
       * invisible and inert-looking while being neither. `createDialogHost`'s note that "a closed
       * `<dialog>` is `display: none`, so it costs nothing" is only true if this stays a variant.
       *
       * `[open]` (not `:open`) is what the variant compiles through, and `showModal()` sets that
       * attribute — so it is on for exactly as long as the element is in the top layer, including
       * the `DIALOG_EXIT_MS` window where the exit animation runs before `close()`.
       */
      class="fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none border-0 bg-transparent text-inherit backdrop:bg-transparent open:flex items-center justify-center p-4 pt-[max(1rem,var(--safe-top))] pb-[max(1rem,var(--safe-bottom))]"
      /* The page behind a native modal still scrolls in Chromium. */
      data-scroll-lock={props.open ? '' : undefined}
      /* Escape. `preventDefault()` keeps the platform from closing the element on this frame — the
         close has to go through `onClose` so the caller stays the owner of `open` and the exit
         animation gets its 200ms. Without the guard the dialog would vanish instantly and the
         caller's state would then say "open", so the next open would be a no-op. */
      onCancel={(e) => {
        e.preventDefault();
        props.onClose();
      }}
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-portal-surface]')) return;
        props.onClose();
      }}
      aria-labelledby={props.title ? titleId : undefined}
      aria-describedby={props.description ? descId : undefined}
    >
      {/* Conditional so `animate-in` runs on EVERY open rather than only the first. */}
      <Show when={host.mounted()}>
        {/*
          The scrim DIMS and also blurs — 30px with a saturation lift, inline because
          `backdrop-filter` with two functions has no utility that survives the minifier's
          duplicate-value collapse (see the ordering rule in CLAUDE.md).

          This is carried over from v1 UNCHANGED and it is on notice. A full-viewport blurred scrim
          makes Chromium resample the backdrop MIRRORED when the page contains a masked
          `position: fixed` blur strip — measured as `800 − y` for every element at 1280×800 — and
          `ActionSheet`'s scrim is a plain dim for exactly that reason. It is kept here so a
          pixel-diff of this migration against the deployed v1 stays meaningful; re-testing it on the
          v2 build is an owed task, not a settled decision. If it has to go, the fix is a dim only,
          not a smaller blur.
        */}
        <div
          class="absolute inset-0 bg-black/20 data-[expanded]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[expanded]:fade-in-0 duration-200"
          style="backdrop-filter: blur(30px) saturate(180%);"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
        />
        <div
          /* Marks the dialog as part of "inside" for every dismissal test in the project, and tells
             a nested `Select` to present a dropdown rather than a sheet — a sheet over a dialog is a
             layer on a layer, and dismissing it reads as dismissing the form. */
          data-portal-surface="modal"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
          class={cn(
            'relative w-full glass-panel rounded-3xl p-6',
            // Enter and exit are deliberate MIRRORS: the dialog grows from 95% while fading in, so
            // it shrinks back to 95% while fading out. v1 declared only the enter half at first, so
            // `animate-out` ran the exit keyframe with every variable at its no-op value and the
            // dialog vanished on one frame — the open felt considered and the close felt like a
            // crash.
            'data-[expanded]:animate-in data-[expanded]:zoom-in-95 data-[expanded]:fade-in',
            'data-[closed]:animate-out data-[closed]:zoom-out-95 data-[closed]:fade-out-0',
            'duration-200',
            'flex flex-col max-h-[calc(100vh-2rem)]',
            sizeStyles[props.size || 'md'],
          )}
        >
          <Show when={props.title || props.showClose !== false || props.headerRight}>
            <div class="flex items-center justify-between mb-4 gap-4 shrink-0">
              <div class="flex-1 min-w-0">
                <Show when={props.title}>
                  {/* A plain `<h2>` with an id, where v1 had `Dialog.Title`. That component's whole
                      job was to generate an id and wire `aria-labelledby` — which `createUniqueId`
                      and one attribute do here, and which is worth stating because the same
                      substitution retires `Dialog.Description` and `Dialog.CloseButton` below. */}
                  <h2 id={titleId} class="text-xl font-bold text-text-primary">
                    {props.title}
                  </h2>
                </Show>
                <Show when={props.description}>
                  <p id={descId} class="text-sm text-text-muted mt-1">
                    {props.description}
                  </p>
                </Show>
              </div>
              <div class="flex items-center gap-3">
                <Show when={props.headerRight}>{props.headerRight}</Show>
                <Show when={props.showClose !== false}>
                  <button
                    type="button"
                    onClick={props.onClose}
                    /* `Dialog.CloseButton` had no accessible name of its own either — the glyph is
                       `aria-hidden` text, so without this the button announces as empty. */
                    aria-label={tr('ui.close', 'Close')}
                    class="size-8 rounded-full hover:bg-white/40 text-text-muted hover:text-text-primary transition-colors flex items-center justify-center shrink-0"
                  >
                    <Icon name="close" size="sm" />
                  </button>
                </Show>
              </div>
            </div>
          </Show>

          {/* Negative margin + matching padding so a focus ring on a field at the body's edge isn't
              clipped by the scroll container. BOTH AXES. `overflow-y: auto` makes the x axis compute
              to `auto` too, which is why `-mx-6 px-6` was needed — but the axis actually asked to
              scroll had no such pair for years, so the TOP-MOST field in every dialog lost the top
              of its ring. Measured on `/collection`'s create dialog: pill top and clip top both at
              y=433, so all 2px of `0 0 0 2px` above the pill was cut, while the bottom (56px of
              slack to the button row) looked perfect — which is what made it read as a
              component-height problem rather than a clip.
              8px each way clears the 2px rings here and `glass-input`'s 3px. The box grows 16px
              taller than the space it occupies and its CONTENT sits exactly where it did; the
              overhang stays inside the panel's 24px padding and the header's 16px margin, so nothing
              escapes the rounded edge. */}
          <div class="flex-1 min-h-0 overflow-y-auto no-scrollbar -mx-6 px-6 -my-2 py-2">{props.children}</div>
        </div>
      </Show>
    </dialog>
  );
};
