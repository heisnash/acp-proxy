import type { Component } from 'solid-js';
import { For, Show, createSignal, createRoot } from 'solid-js';
import { Portal } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { tr } from '@/lib/translate';

export type ToastVariant = 'default' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** Auto-dismiss delay in ms. Pass 0 to require a manual dismiss. */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
  /**
   * Set for the duration of the exit animation, then the item is removed.
   *
   * A toast used to vanish on a single frame while its neighbours snapped up to fill the gap — the
   * one moment in the component with no motion at all, and the one most likely to be misread as
   * "did that just get dismissed, or did it fail?". It cannot be done in pure CSS:
   * `@starting-style` covers entrances, but an element removed from the DOM is gone before any
   * exit rule can run, and Solid has no presence wrapper built in (v2 included — `Reveal` orders
   * suspension boundaries, not element removal). So the FLAG is JS and the animation is still
   * entirely CSS (`animate-slideOut`).
   */
  leaving?: boolean;
}

/** Must match the `animate-slideOut` duration in styles/index.css. */
const EXIT_MS = 200;

/**
 * Toast store — imperative API, no provider needed. Render `<Toaster />` once at the app root and
 * fire toasts from anywhere:
 *
 *   toast.success('Saved', 'Your changes are live.')
 *
 * ── Why this is a `createRoot` singleton and not a context ────────────────────
 *
 * Every store in this template is a `createRoot` singleton imported directly, and a toast queue is
 * the case that justifies the pattern most plainly: it is fired from stores, from event handlers
 * and from `catch` blocks, none of which are inside a component and none of which can call
 * `useContext`. `createRoot` gives the signal an owner that outlives every component, so a toast
 * queued while a page is unmounting still renders.
 */
function createToastStore() {
  const [items, setItems] = createSignal<ToastItem[]>([]);
  let nextId = 1;

  /** Remove immediately, with no exit animation. */
  const remove = (id: number) => setItems((prev) => prev.filter((t) => t.id !== id));

  /**
   * Mark the toast as leaving, let the CSS exit play, then remove it.
   *
   * Guarded against a double dismiss (auto-timeout firing while the reader is clicking ×): without
   * the `leaving` check the second call would queue a second timer, and the first one's `remove`
   * could land on a toast id that a later `show()` had reused.
   *
   * The read of `items()` here is deliberately outside any tracking scope — `dismiss` is called
   * from a click handler or a `setTimeout`, so there is nothing to subscribe to. Under v2's
   * batching the read returns the settled value, which is what the guard wants: a second dismiss
   * arriving in the same tick as the first still sees `leaving` unset and would queue a second
   * timer, but both timers call the idempotent `remove`, and the id cannot have been reused
   * because `nextId` only ever increases.
   */
  const dismiss = (id: number) => {
    const item = items().find((t) => t.id === id);
    if (!item || item.leaving) return;
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => remove(id), EXIT_MS);
  };

  const show = (opts: ToastOptions): number => {
    const id = nextId++;
    setItems((prev) => [...prev, { ...opts, id }]);
    const duration = opts.duration ?? 4000;
    if (duration > 0) setTimeout(() => dismiss(id), duration);
    return id;
  };

  return {
    items,
    dismiss,
    remove,
    show,
    success: (title: string, description?: string) => show({ title, description, variant: 'success' }),
    warning: (title: string, description?: string) => show({ title, description, variant: 'warning' }),
    error: (title: string, description?: string) => show({ title, description, variant: 'error' }),
    info: (title: string, description?: string) => show({ title, description, variant: 'default' }),
  };
}

export const toast = createRoot(createToastStore);

const variantStyles: Record<ToastVariant, string> = {
  default: 'bg-white/90 border-white/60 text-text-primary',
  success: 'bg-green-50 border-green-200 text-green-800',
  warning: 'bg-amber-50 border-amber-200 text-amber-800',
  error: 'bg-red-50 border-red-200 text-red-800',
};

const variantIcon: Record<ToastVariant, string> = {
  default: 'info',
  success: 'check_circle',
  warning: 'warning',
  error: 'error',
};

/**
 * Toaster — the fixed toast region. Mount once at the app root; it renders through a Portal so it
 * is never clipped by a page's overflow container.
 *
 * Two v2 notes on that Portal. It comes from `@solidjs/web` (there is no `solid-js/web` subpath any
 * more), and it is a CLIENT-ONLY island: the server renders nothing for it, and the children mount
 * fresh once hydration settles. Both are correct here — the queue is empty on the server, so a
 * prerendered `<Toaster />` would emit an empty fixed div and nothing else.
 *
 * ── Bottom on a phone, top-right from `md`, and Android owns this component ────
 *
 * **Apple has no toast**, so any iOS metric for one is invented; this is the one atom in the set
 * taken from Material outright (`design/docs/design-language.md` §7). Material's snackbar is
 * bottom-anchored, spans the width up to a **600px** cap, and clears the system insets on all three
 * sides — which is also Konsta's `left-safe right-safe bottom-safe`. Above `md` it stays where it
 * has always been, top-trailing at our own 380px, because a desktop toast belongs away from the
 * pointer and there is no thumb to reach it with.
 *
 * Bottom is not a preference on a phone, it is where the reader's attention and thumb already are —
 * and the top edge is spoken for: the phone bar can be `sticky`, so a top-anchored toast lands ON
 * the chrome that says which page you are on, at a `z-index` above it.
 *
 * The whole switch is CSS. `max-md:` variants for the four offsets and the width, and a
 * media-scoped redefinition of `@keyframes slideIn`/`slideOut` in `styles/index.css` so the travel
 * is on the Y axis below `md` and the X axis above it — a toast must leave along the path it
 * arrived on, and a bottom-anchored card that slides out sideways reads as a different component.
 * Nothing here branches in JavaScript, which is §21's PureCSS-first rule: the answer changes with
 * the VIEWPORT, not with a click.
 *
 * Three details that are easy to get wrong:
 *
 *   · `max-md:top-auto` is mandatory. A `position: fixed` box with both `top` and `bottom` set is
 *     over-constrained, the browser drops one, and it is not reliably the one you meant — the same
 *     trap `lib/popper.ts` documents for its pinned edge.
 *   · `left` + `right` + `w-auto` + `max-w` + `mx-auto` is what centres the capped region: the box
 *     fills the inset space, the cap shrinks it, and `margin-inline: auto` resolves the leftover.
 *     A `w-[min(…)]` alone would pin it to whichever edge kept its offset.
 *   · the newest toast is at the BOTTOM of the column at both widths, which is right at both: it is
 *     nearest the edge a phone toast enters from, and furthest from the top edge a desktop one
 *     enters beside. So the stacking order needs no variant.
 */
export const Toaster: Component = () => {
  return (
    <Portal>
      {/* `max(1rem, …)` keeps the 16px inset everywhere and grows only where an inset exists. The
          `--safe-*` pairs are all four here rather than the two the desktop needed: a phone in
          landscape has a notch on one SIDE, and this is the width that spans the screen. */}
      <div
        class={cn(
          'fixed z-[300] flex flex-col gap-2 pointer-events-none',
          'top-[max(1rem,var(--safe-top))] right-[max(1rem,var(--safe-right))] w-[min(380px,calc(100vw-2rem))]',
          'max-md:top-auto max-md:bottom-[max(1rem,var(--safe-bottom))] max-md:left-[max(1rem,var(--safe-left))]',
          'max-md:w-auto max-md:max-w-[600px] max-md:mx-auto',
        )}
      >
        {/*
          KEYED — the v2 default, and here it is load-bearing rather than incidental.

          A dismissal flips `leaving` by replacing that item's object, so a keyed `For` swaps the
          row's DOM node and the new node mounts wearing `animate-slideOut`. Unkeyed
          (`keyed={false}`) would keep one node per POSITION, and the removal 200ms later shifts
          every item below up by one slot: the node that just finished animating out becomes its
          neighbour's node, its class flips back to `animate-slideIn`, and a toast the reader was
          already reading replays its entrance. Two toasts and one dismissal is enough to see it.

          The general rule this is an instance of: a list whose rows have their own EXIT animation
          must be keyed, because the animation belongs to the row, not to the slot.
        */}
        <For each={toast.items()}>
          {(item) => (
            <div
              role="status"
              class={cn(
                'pointer-events-auto flex items-start gap-3 rounded-2xl border p-4 shadow-lg backdrop-blur-xl',
                item.leaving ? 'animate-slideOut' : 'animate-slideIn',
                variantStyles[item.variant || 'default'],
              )}
            >
              <Icon name={variantIcon[item.variant || 'default']} size="sm" class="mt-0.5 shrink-0" />
              <div class="flex-1 min-w-0">
                <p class="text-sm font-semibold">{item.title}</p>
                <Show when={item.description}>{(description) => <p class="text-xs opacity-80 mt-0.5">{description()}</p>}</Show>
              </div>
              <button
                type="button"
                /* `touch-44`: the glyph stays 24px, because a toast is a small card and a 44px
                   circle in it would read as the primary control rather than the way to get rid of
                   it — so the box is deliberately under the floor and the hit region is therefore a
                   separate decision, grown by a transparent `::before` below `sm`. On the element
                   that HANDLES the click, never on the row: a grown region over a `div` receives
                   the tap and does nothing, which is the shape of every reported miss. */
                class="shrink-0 size-6 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 transition-opacity press-sm touch-44"
                /* A bound handler: `[fn, data]` passes the id as the first argument, so this row
                   allocates no closure per toast. It is the one place in this file where v2's
                   typed bound-handler form is worth reaching for — the queue re-renders on every
                   show and dismiss. */
                onClick={[toast.dismiss, item.id]}
                aria-label={tr('ui.dismiss', 'Dismiss')}
              >
                <Icon name="close" size="xs" />
              </button>
            </div>
          )}
        </For>
      </div>
    </Portal>
  );
};
