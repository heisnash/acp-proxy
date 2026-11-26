import { createEffect, createMemo, createSignal } from 'solid-js';

/**
 * The native top layer, and the two things every dialog in this project needs in order to use it.
 *
 * v1's `Modal` and `ConfirmDialog` were Kobalte dialogs: an ordinary `<div>` in a portal, floated
 * with `z-index`, with a JS focus trap, a JS scroll lock and a JS Escape handler. v2 has no Kobalte,
 * and the platform replacement is `<dialog>` + `showModal()`, which supplies all three for free —
 * plus modal semantics no library can fully emulate (the rest of the document goes INERT).
 *
 * That trade is a good one, and it moves exactly one problem into this file: the top layer.
 */

/**
 * topLayerMount — where a portalled overlay has to render when a native dialog is open.
 *
 * ── The problem this exists for, which v1 did not have ────────────────────────
 *
 * A Kobalte dialog left the rest of the page as live DOM, so a `Dropdown` or a `Popover` opened from
 * inside it could portal to `document.body` and work.
 *
 * `showModal()` makes everything outside the dialog INERT. Inert is not a z-index problem you can
 * out-stack; it is the browser refusing to deliver events. A popup portalled to `<body>` while a
 * modal is open therefore renders, paints, sits above everything, and cannot be clicked. Nothing
 * throws, nothing logs, and the panel looks completely normal — which is why this is written down
 * rather than left to be rediscovered.
 *
 * ── The fix ──────────────────────────────────────────────────────────────────
 *
 * Mount the overlay INSIDE the open dialog rather than in `<body>`. It is then part of the top-layer
 * subtree, so it is not inert, and `position: fixed` still resolves against the viewport because the
 * `<dialog>` root establishes no containing block: it carries no `transform` and no `filter`. Its
 * scrim child carries the `backdrop-filter` and its panel child carries `glass-panel` — both of which
 * WOULD become containing blocks — and that is precisely why the mount target is the DIALOG and not
 * the panel.
 *
 * Pass any element inside the overlay's own tree (the trigger, or the wrapper the popup anchors to).
 * `undefined` means "no dialog above me", which is what `Portal`'s `mount` prop already treats as
 * `document.body`.
 *
 * ── Why a DOM read and not a context ─────────────────────────────────────────
 *
 * `Modal` could provide "you are inside me" through a context, and that was the first design. It is
 * wrong twice: the popup may be opened from a component that is not rendered inside the modal's JSX,
 * and the answer has to be true at the moment of OPENING rather than at the moment of creation.
 * `closest()` answers the question the browser will actually be asked, when it matters.
 *
 * `dialog[open]` matches a non-modal `show()`n dialog too, which is harmless: mounting inside one is
 * still correct, merely unnecessary.
 */
export const topLayerMount = (from: Element | null | undefined): HTMLElement | undefined =>
  (from?.closest('dialog[open]') as HTMLElement | null) ?? undefined;

/**
 * How long a dialog's exit animation runs, in ms.
 *
 * Must match the `duration-200` on the panel and the scrim in `Modal` / `ConfirmDialog`. A native
 * `<dialog>` leaves the top layer the instant `close()` is called, so the close is DELAYED by this
 * long to let the animation play — which is the whole reason the number is shared rather than written
 * twice and drifted.
 *
 * `@starting-style` + `transition-behavior: allow-discrete` can express an exit with no JS at all,
 * and `ActionSheet` does exactly that. It is deliberately not used here: that trick needs the element
 * to merely change `display`, whereas a modal dialog also has to leave the TOP LAYER, and `overlay`
 * is a Chromium-only transitionable property. A timer is portable and one line; a half-working
 * discrete transition would strand a dialog above the page on Safari.
 */
export const DIALOG_EXIT_MS = 200;

export interface DialogHost {
  /** `ref` for the `<dialog>` element. */
  ref: (node: HTMLDialogElement) => void;
  /** Whether the contents should be in the DOM — true while open AND during the exit animation. */
  mounted: () => boolean;
  /** `''` while open, else `undefined`. Emit as `data-expanded`. */
  expanded: () => '' | undefined;
  /** `''` while the exit animation runs, else `undefined`. Emit as `data-closed`. */
  closed: () => '' | undefined;
}

/**
 * createDialogHost — drives a native `<dialog>` from a boolean prop, with an animated close.
 *
 * ── Why the state attributes are emitted by hand ──────────────────────────────
 *
 * `data-expanded` and `data-closed` are Kobalte's vocabulary, and there is no Kobalte here any more —
 * so the honest move would be to drop them. They are kept, and MUST be kept, because the stylesheet
 * is copied verbatim from v1 and two of its rules key on them: the animation block bridges
 * `--tw-duration` onto `animation-duration` for `[class*='animate-in']`/`[class*='animate-out']`, and
 * gives an exit its mirrored curve via `[data-closed][class*='animate-out'], .animate-out:not([data-expanded])`.
 * A dialog that stopped emitting them would still animate, with the wrong easing on the way out —
 * a difference small enough to survive review and large enough to feel wrong.
 *
 * ── Why the close is delayed and the content is conditional ───────────────────
 *
 * `close()` removes the element from the top layer on the same frame, so calling it when `open` goes
 * false would delete the dialog before its exit animation ran — the open would look considered and
 * the close would look like a crash, which is the exact defect v1's comment in `Modal` describes from
 * the other direction. So: mark `closing`, wait `DIALOG_EXIT_MS`, then `close()`.
 *
 * `mounted()` gates the CONTENT, not the dialog element. The element is permanent (a closed `<dialog>`
 * is `display: none`, so it costs nothing); the content is remounted per open, which is what makes
 * `animate-in` run again — a persistent subtree would animate once, on the first open, and then
 * appear instantly forever after.
 *
 * ── Why a two-phase effect ────────────────────────────────────────────────────
 *
 * The compute is the boolean; the body imperatively drives the element and is untracked, so it
 * cannot re-run on its own writes. The returned function is the cleanup, so a reopen mid-exit
 * cancels the pending `close()` before the next run touches anything.
 */
export const createDialogHost = (open: () => boolean): DialogHost => {
  let el: HTMLDialogElement | undefined;
  /* Through a memo: Solid 2 effects never compare, so the boolean's `===` has to come from here. */
  const isOpen = createMemo(() => open());

  /*
   * `closing` is DERIVED from the open edge, and only the end of the exit is written by hand.
   *
   * It used to be a plain signal the effect below set on every edge — `false` on open, `true` on
   * close. That is a relay: readers saw the new `open` one flush before the `closing` the effect
   * computed from it, so for one frame a closing dialog was neither expanded nor closing, and Solid 2
   * reports the double run as `EFFECT_RELAY_TEAR`. A writable derived signal lands both in the same
   * flush. `el.open` is the one input from outside the graph: still true at the moment `open` goes
   * false (nothing has called `close()` yet), false for a dialog that never opened.
   */
  const [closing, setClosing] = createSignal<boolean>(() => !isOpen() && !!el?.open);

  createEffect(isOpen, (nowOpen) => {
    if (nowOpen) {
      // `showModal()` throws on an already-open dialog, which a reopen mid-exit would otherwise do.
      if (el && !el.open) el.showModal();
      return;
    }
    // Never opened (the first run always sees `false`), or already fully closed.
    if (!el?.open) return;
    const t = setTimeout(() => {
      setClosing(false);
      el?.close();
    }, DIALOG_EXIT_MS);
    return () => clearTimeout(t);
  });

  return {
    ref: (node) => {
      el = node;
    },
    mounted: () => open() || closing(),
    expanded: () => (open() ? '' : undefined),
    closed: () => (closing() ? '' : undefined),
  };
};
