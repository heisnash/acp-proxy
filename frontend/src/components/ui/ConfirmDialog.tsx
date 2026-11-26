import type { Component } from 'solid-js';
import { For, Show, createMemo, createSignal, createUniqueId } from 'solid-js';
import { Button } from './Button';
import { Icon } from './Icon';
import { cn } from '@/lib/utils';
import { createDialogHost } from '@/lib/topLayer';
import { tr } from '@/lib/translate';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info';
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * While true the confirm button shows a spinner and both buttons plus scrim/Escape dismissal are
   * disabled — so a slow action can't be double-fired and the dialog stays open until it resolves.
   */
  loading?: boolean;
  /**
   * What this action also destroys, one line each — "12 saved queries", and "0 scheduled reports"
   * when there are none.
   *
   * Zeroes are shown on purpose rather than filtered out: an empty count is what makes the decision
   * safe, and a list that silently omits its zeroes reads as a list of everything that exists.
   */
  consequences?: string[];
  /**
   * Require this exact string to be typed before the confirm button works.
   *
   * Reserve it for a delete that CASCADES — one that removes resources the reader cannot currently
   * see. A bounded destructive action (revoking one key, ending one session) states its blast radius
   * and does not need the tax; applied to every red button, typing a name becomes muscle memory and
   * stops being deliberation at all.
   */
  confirmPhrase?: string;
  /** Label above the typed-confirmation field. */
  confirmPhraseLabel?: string;
}

/**
 * ConfirmDialog — the centred confirmation card for destructive actions.
 *
 * Closing via the scrim or Escape routes to `onCancel`, so the caller only has to handle two
 * outcomes.
 *
 * Two optional escalations turn it into the high-severity form: `consequences` enumerates the
 * collateral, and `confirmPhrase` gates the button behind typing a name. Both come from the same rule
 * — friction proportional to blast radius — and both are off by default.
 *
 * Note the gated confirm button IS disabled until the phrase matches, which is the one place this
 * codebase disables a button on purpose. The usual rule (never disable a submit, because a disabled
 * button is unfocusable and low-contrast) protects a user from being trapped with an edit they cannot
 * commit. Here there is no edit to lose and the whole point of the control is to stay shut until a
 * precondition holds, so the reasoning does not carry over.
 *
 * ── Why this is not `<Modal>` with a card inside ──────────────────────────────
 *
 * It shares the `<dialog>` mechanics through `createDialogHost` and nothing else. Its chrome is
 * genuinely different — a heavier `rounded-[32px]` card with `overflow-hidden` so the button row
 * meets the edge, a darker and cheaper scrim, `z-[100]` so it can be raised OVER a modal (confirming
 * a destructive action from inside a form is the common case), and no × button, because a
 * confirmation must be answered rather than dismissed by a control that reads as neutral.
 * Expressing that as props on `Modal` would put five booleans in the shared component to serve one
 * caller.
 *
 * A native consequence of that stacking, and the reason the two files can coexist at all: two open
 * `<dialog>`s stack in the top layer by ORDER OF OPENING, not by `z-index`. So this always sits above
 * a modal that was already open, and the `z-[100]` is belt-and-braces for the closed/animating frames.
 */
export const ConfirmDialog: Component<ConfirmDialogProps> = (props) => {
  const host = createDialogHost(() => props.open);
  /*
   * The typed phrase, cleared on every OPEN and kept on close — a writable derived signal.
   *
   * Clearing on open is the point: leaving the last value behind would let a second invocation
   * start already-confirmed, which is exactly the deliberation the phrase exists to force. Keeping
   * it on close is the other half: wiping it then would empty the field during the exit animation.
   * `open` goes through a memo so only a real open/close edge recomputes (Solid 2 computations do
   * not compare their inputs). This replaced an effect that wrote `''` back into a plain signal.
   */
  const open = createMemo(() => !!props.open);
  const [typed, setTyped] = createSignal<string>((prev) => (open() ? '' : (prev ?? '')));
  const titleId = createUniqueId();
  const descId = createUniqueId();
  const phraseId = createUniqueId();


  const phraseSatisfied = () => !props.confirmPhrase || typed().trim() === props.confirmPhrase;

  /** Every dismissal path, gated on `loading` in one place. */
  const dismiss = () => {
    if (!props.loading) props.onCancel();
  };

  return (
    <dialog
      ref={host.ref}
      /* See the long note on the UA-default resets in `Modal` — including why the display is
         `open:flex` and not `flex`. A bare `flex` here left a transparent full-viewport box over
         `/settings/general` that swallowed every click on the route; this is the copy of the class
         list that was measured doing it. */
      class="fixed inset-0 z-[100] m-0 h-full w-full max-h-none max-w-none border-0 bg-transparent text-inherit backdrop:bg-transparent open:flex items-center justify-center p-4 pt-[max(1rem,var(--safe-top))] pb-[max(1rem,var(--safe-bottom))]"
      data-scroll-lock={props.open ? '' : undefined}
      onCancel={(e) => {
        /* Always prevent the platform close: the exit animation and `props.open` are the caller's,
           and while `loading` the dialog must not close at all. Without the guard Escape would
           delete the element mid-action and leave the caller believing it was still open. */
        e.preventDefault();
        dismiss();
      }}
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-portal-surface]')) return;
        dismiss();
      }}
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <Show when={host.mounted()}>
        {/* `backdrop-blur-md` — an eighth of `Modal`'s blur, and cheap enough that the utility is
            enough. Kept as-is from v1 and under the same notice as the scrim there: a full-viewport
            blurred scrim can trip Chromium's mirrored-backdrop resample. */}
        <div
          class="absolute inset-0 bg-black/30 backdrop-blur-md data-[expanded]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[expanded]:fade-in-0 duration-200"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
        />
        {/* Exit mirrors the entrance — see the note in ui/Modal.tsx. */}
        <div
          data-portal-surface="modal"
          data-expanded={host.expanded()}
          data-closed={host.closed()}
          class="relative w-full max-w-md data-[expanded]:animate-in data-[expanded]:zoom-in-95 data-[expanded]:fade-in data-[closed]:animate-out data-[closed]:zoom-out-95 data-[closed]:fade-out-0 duration-200"
        >
          <div class="bg-white/80 backdrop-blur-2xl rounded-[32px] shadow-2xl border border-white/50 overflow-hidden">
            {/* Centred while it is one sentence; left-aligned once there is a list or a field,
                because centred body copy above a text input gives the input no edge to align to. */}
            <div
              class={cn(
                'px-8 pt-8 pb-6',
                props.consequences?.length || props.confirmPhrase ? 'text-left' : 'text-center',
              )}
            >
              <h2 id={titleId} class="text-xl font-semibold text-text-primary mb-3">
                {props.title}
              </h2>
              <p id={descId} class="text-sm text-text-secondary leading-relaxed">
                {props.message}
              </p>

              <Show when={props.consequences?.length}>
                <ul class="mt-4 flex flex-col gap-1.5 p-3 rounded-3xl bg-red-500/5 border border-red-500/20">
                  {/*
                    `keyed={false}`: these are plain strings, so keying by value would remount a line
                    whenever its count changed — "12 saved queries" → "11 saved queries" is the same
                    ROW with a new value, and v2's default would treat it as a different row. The
                    lines are also recomputed per read at every call site (they are built from
                    aggregates), so keyed would remount the whole list on any unrelated update.
                  */}
                  <For each={props.consequences} keyed={false}>
                    {(line) => (
                      <li class="flex items-start gap-2 text-sm text-text-secondary">
                        {/*
                          `aria-hidden` because this bullet is decorative AND because `Icon`'s font
                          path renders the glyph NAME as text content — so without it a screen reader
                          reads "remove 3 catalogs, 214 Iceberg tables", turning the list into
                          nonsense at exactly the moment the reader most needs to understand it.
                        */}
                        <Icon name="remove" size="xs" class="mt-0.5 text-red-500 shrink-0" aria-hidden="true" />
                        <span>{line()}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>

              <Show when={props.confirmPhrase}>
                {(phrase) => (
                  <div class="mt-4 flex flex-col gap-1.5">
                    <label class="text-sm font-medium text-text-secondary" for={phraseId}>
                      {props.confirmPhraseLabel ?? tr('ui.typeToConfirm', 'Type the name to confirm')}
                    </label>
                    {/* Not ui/Input: that wrapper owns a label slot and a focus ring sized for a form
                        row, and this field sits inside a dialog that already owns its own spacing. */}
                    <div class="glass-input rounded-full px-4 py-2.5">
                      <input
                        /*
                         * `createUniqueId()` rather than v1's hardcoded `id="confirm-phrase"`.
                         * A literal id is a latent duplicate: two of these mounted at once — a
                         * confirmation raised over a form that is itself a dialog — would give the
                         * document two elements with the same id, and `<label for>` binds to
                         * whichever comes first, so the visible label would focus the OTHER dialog's
                         * field. Nothing warns about it and it costs one function call to avoid.
                         */
                        id={phraseId}
                        type="text"
                        autocomplete="off"
                        spellcheck={false}
                        value={typed()}
                        onInput={(e) => setTyped(e.currentTarget.value)}
                        placeholder={phrase()}
                        class="w-full bg-transparent border-0 outline-hidden text-sm font-mono text-text-primary placeholder:text-text-muted/60"
                      />
                    </div>
                  </div>
                )}
              </Show>
            </div>

            <div class="px-6 pb-6 flex gap-3">
              <Button
                variant="ghost"
                onClick={props.onCancel}
                disabled={props.loading}
                class="flex-1 h-12 font-medium text-base hover:bg-white/60"
              >
                {props.cancelText || tr('common.cancel', 'Cancel')}
              </Button>
              <Button
                variant={props.variant === 'danger' ? 'danger' : 'primary'}
                onClick={props.onConfirm}
                loading={props.loading}
                disabled={!phraseSatisfied()}
                class="flex-1 h-12 font-medium text-base shadow-lg"
              >
                {props.confirmText || tr('ui.confirm', 'Confirm')}
              </Button>
            </div>
          </div>
        </div>
      </Show>
    </dialog>
  );
};
