import type { Component } from 'solid-js';
import { For, Show, createSignal, createEffect, createMemo, onFlush, onSettled } from 'solid-js';
import { Portal } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { ActionSheet } from './ActionSheet';
import { createMediaQuery } from '@/lib/useMediaQuery';
import { tr } from '@/lib/translate';

export interface SelectOption {
  id: string;
  label: string;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** Fired as the user hovers an option — useful for live previews. */
  onHighlight?: (value: string) => void;
  /** Open the list upward, for controls near the bottom of a panel. */
  position?: 'top' | 'bottom';
  /**
   * Stretch the trigger to its container. Without it the trigger sizes itself (min 160px),
   * which is right on a toolbar and wrong in a stacked form panel where a row of ragged pill
   * widths reads as an alignment bug.
   */
  fullWidth?: boolean;
  placeholder?: string;
  /**
   * What is being chosen, for the narrow presentation's heading.
   *
   * A dropdown needs no title: it is anchored to a trigger showing the current value, and the
   * label sits beside it in the form. A SHEET is detached from both, so without this it reads
   * "Select…" over four numbers and the reader has to remember what they tapped. Pass the same
   * words the visible label uses.
   */
  label?: string;
  /**
   * Force the narrow presentation on or off.
   *
   * ── The rule, and it is a rule ────────────────────────────────────────────
   *
   * **A sheet is for a FIRST-LEVEL control. Anything nested uses the dropdown.** Nested means
   * inside a popup — a popover, a dropdown, a modal — or on a second-level screen a reader has
   * already pushed into. A sheet there is a layer on a layer: it covers the thing that opened
   * it, and dismissing it looks like dismissing the form.
   *
   * The nested-in-a-popup case is detected, not declared: every overlay in this project marks
   * its content with `data-portal-surface`, so a select inside one finds it by walking up. The
   * second-level case cannot be detected — a pushed screen is an ordinary page — so those
   * callers pass `sheet={false}`.
   */
  sheet?: boolean;
  class?: string;
}

/**
 * Select — the compact glass dropdown used for inline settings choices. A plain button plus a
 * PORTALLED, viewport-fixed list rather than a native `<select>`, so the options can carry the
 * glass surface and the active-item styling.
 *
 * ── The listbox portals; here is why ─────────────────────────────────────────
 *
 * Every `.glass-panel` in this project creates a stacking context (via `backdrop-filter`) and
 * many Cards carry `overflow-hidden`. An inline `absolute` listbox is both COVERED by the
 * next-sibling `.glass-panel` in DOM order and CLIPPED where it exits the Card — a reader on
 * `/authentication/branding` sees a truncated Language dropdown, and the same failure shape has
 * been reported against a few other settings screens.
 *
 * The fix is `<Portal>` — and the MOUNT POINT is computed at open time: an enclosing open
 * `<dialog>` if the trigger is inside one, `<body>` otherwise. That second half is not a
 * detail: a `<dialog>` opened via `.showModal()` (which `Modal.tsx` uses) enters the browser's
 * top layer, and anything OUTSIDE it — including a body-portalled listbox — renders behind it
 * regardless of `z-index`. So a Select inside a Modal has to portal INTO that Modal's dialog
 * element to stay visible. See `computeMount()` below.
 *
 * `position: fixed` places the listbox at the trigger's `getBoundingClientRect()`, and
 * capture-phase `scroll` + `resize` listeners re-measure while open so the box tracks its
 * trigger. `data-portal-surface` on the portalled root keeps the nested-Select detection
 * working (a Select inside one of these listbox options walks up to the portal and stays a
 * dropdown, not an ActionSheet), matching every other overlay in this project.
 *
 * ── Below `sm` the SAME choice arrives as an `ActionSheet` ────────────────────
 *
 * One trigger, two presentations, and the options are the caller's either way — so a page
 * describes its choice once and gets the right control for the width.
 *
 * The dropdown is wrong on a phone for two remaining reasons — its rows are 36px against the
 * platform's 44 minimum, and it anchors to a trigger often at the top of the screen, furthest
 * from the thumb. The sheet has neither problem: rows are 52px and it opens where the thumb
 * already is.
 *
 * `position="top"` becomes meaningless below `sm` and is simply ignored there, which is the point
 * of the swap — nothing about the caller changes.
 *
 * ── Not rebuilt on a headless library, deliberately ──────────────────────────
 *
 * v1's `Select` was already hand-rolled while `Modal`, `Dropdown` and `ConfirmDialog` came from
 * Kobalte; now all four are on the platform. This one keeps its own keyboard story rather than
 * gaining one from a peer dependency, and the honest statement of the trade is here: a listbox
 * this component's shape SHOULD support Home/End, typeahead and arrow-key roving focus, and it
 * does not. What it does support is click, Escape-free outside dismissal, and the sheet on a
 * phone. Anything that needs the full listbox contract belongs on a native `<select>`, which is
 * a legitimate choice in a form and loses only the glass surface.
 */
export const Select: Component<SelectProps> = (props) => {
  const [isOpen, setIsOpen] = createSignal(false);
  /**
   * The listbox's viewport-relative anchor, recomputed on open + on scroll/resize while open.
   *
   * `position: fixed` on the portalled listbox needs viewport coords; `getBoundingClientRect()`
   * on the trigger returns exactly those. The listbox itself does NOT anchor to the DOM
   * position of `<button>` (it is a Portal child, i.e. under `<body>` or the nearest open
   * `<dialog>`), so it cannot inherit a `top: 100%` from the trigger — every side is a
   * number, and this signal is where the numbers live.
   */
  const [anchor, setAnchor] = createSignal<{ top: number; left: number; width: number; up: boolean }>({
    top: 0,
    left: 0,
    width: 0,
    up: false,
  });
  let containerRef: HTMLDivElement | undefined;
  let triggerRef: HTMLButtonElement | undefined;
  let listboxRef: HTMLDivElement | undefined;

  /**
   * Compute the anchor from the trigger's box, honouring `props.position`.
   *
   * `up` (i.e. `props.position === 'top'`) means the listbox's BOTTOM edge sits above the
   * trigger's top with a 6px gap. The listbox's own class list toggles which axis the gap
   * sits on — the two shapes are otherwise identical.
   */
  const measure = (): void => {
    if (!triggerRef) return;
    const r = triggerRef.getBoundingClientRect();
    const up = props.position === 'top';
    setAnchor({
      top: up ? r.top : r.bottom,
      left: r.left,
      width: r.width,
      up,
    });
  };

  /**
   * Where to mount the portalled listbox — an open `<dialog>` if the trigger is inside one,
   * `<body>` otherwise.
   *
   * `<dialog>` opened via `.showModal()` (which `Modal.tsx` uses) enters the browser's TOP
   * LAYER, a separate rendering surface above every ordinary z-index stack. Content OUTSIDE
   * the dialog — including a listbox portalled to `<body>` — renders BEHIND it, invisible.
   * `z-index` has no effect against the top layer; only ANOTHER top-layer element beats it,
   * or a DESCENDANT of the same one.
   *
   * So a Select opened inside a `Modal` has to portal INTO that Modal's dialog element, not
   * to `<body>`. `.closest('dialog')` on the trigger's container walks up to the enclosing
   * dialog; if it is `.open`, it is in the top layer and is the correct mount. Anywhere else
   * — a plain Card on a page — `<body>` remains the right target for escaping the Card's
   * stacking context and clip.
   *
   * Computed at open time (in the trigger's onClick), not once at setup: the reader might
   * open the same Select outside a dialog on one visit and inside a dialog on the next (or
   * a Select could sit at page level but be opened WHILE a Modal is showing; the trigger's
   * enclosing dialog reflects the latter case).
   */
  const [mount, setMount] = createSignal<HTMLElement>(
    typeof document !== 'undefined' ? document.body : (undefined as unknown as HTMLElement),
  );
  const computeMount = (): HTMLElement => {
    if (!containerRef) return document.body;
    const dialog = containerRef.closest('dialog') as HTMLDialogElement | null;
    if (dialog && dialog.open) return dialog;
    return document.body;
  };

  // 640px is Tailwind's `sm`, the width the rest of this component's utilities use.
  const wide = createMediaQuery('(min-width: 640px)');

  /*
   * Whether this select sits inside an overlay.
   *
   * A signal written once from a lifecycle rather than a memo over the DOM: the answer cannot
   * change for a given instance — a select inside a popover is created when that popover opens,
   * by which time its ancestors are in place — and reading the DOM during render would be a
   * dependency nothing tracks.
   *
   * `onSettled`, because v2 has no `onMount`. Two differences that matter and neither breaks
   * this: it runs after the first STABLE render (so any async read beneath this owner has
   * settled), and its return value would be its cleanup. Nothing is returned here on purpose.
   *
   * The delay is safe because the answer is only ever read when the reader OPENS the control,
   * which cannot happen before the tree has settled enough to paint the trigger. It would not be
   * safe if the initial presentation depended on it — hence `nested` defaulting to false, i.e. to
   * the sheet, which is the correct answer for the overwhelmingly common un-nested case.
   */
  const [nested, setNested] = createSignal(false);
  onSettled(() => {
    setNested(!!containerRef?.closest('[data-portal-surface]'));
  });

  /** The narrow presentation: a sheet, unless this is nested. See `sheet`. */
  const asSheet = () => props.sheet ?? (!wide() && !nested());

  const selectedLabel = () =>
    props.options.find((o) => o.id === props.value)?.label || props.placeholder || tr('ui.selectPlaceholder', 'Select…');

  /*
   * Close on an outside click. Registered on the next tick so the click that OPENED the list does
   * not immediately close it again.
   *
   * The v2 two-phase form removes the guard clause v1 needed: the compute answers "should a
   * document listener exist", so the effect body runs only when that ANSWER changes rather than
   * on every read of `isOpen` or a width change, and the listener is not torn down and
   * re-registered by an unrelated re-render. The returned function is the cleanup — there is no
   * `onCleanup` inside a v2 effect.
   */
  createEffect(
    /* A memo, so the body runs only when the ANSWER changes: Solid 2 effects never compare. */
    createMemo(() => isOpen() && !asSheet()),
    (listening) => {
      if (!listening) return;
      /*
       * Outside-click has to walk BOTH the trigger container and the portalled listbox:
       * `containerRef` no longer holds the listbox (it lives under `<body>` via `<Portal>`),
       * so a straight `containerRef.contains(target)` would consider every click inside the
       * listbox as "outside" and close on the first row picked.
       */
      const onDocClick = (e: MouseEvent) => {
        const t = e.target as Node;
        if (containerRef?.contains(t)) return;
        if (listboxRef?.contains(t)) return;
        setIsOpen(false);
      };
      const onEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsOpen(false);
      };
      /*
       * The trigger can move under the listbox — ancestor scroll, viewport resize, an
       * animation reflowing the page. Re-measure and reposition on each; capture-phase
       * scroll picks up every ancestor scroller in one listener, so no per-scroller
       * registration is needed.
       */
      const onMove = () => measure();
      const t = setTimeout(() => {
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onEsc);
        window.addEventListener('scroll', onMove, { capture: true, passive: true });
        window.addEventListener('resize', onMove, { passive: true });
      }, 0);
      return () => {
        clearTimeout(t);
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onEsc);
        window.removeEventListener('scroll', onMove, { capture: true });
        window.removeEventListener('resize', onMove);
      };
    },
  );

  return (
    // `w-fit` so the wrapper tracks the trigger when no width is given. Without it the wrapper is
    // a block-level `div` that stretches to the container, and the absolutely-positioned listbox
    // (`w-full`) sized itself to that instead of to the control it drops from.
    <div class={cn('relative w-fit', props.class)} ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        class={cn(
          'flex items-center gap-2 px-4 py-2 rounded-full bg-white/40 hover:bg-white/60 transition-colors text-sm text-text-primary justify-between border border-white/50',
          // `max-sm:min-h-11` — the trigger is 42px from `py-2` at `text-sm`, two short of the 44
          // every platform asks for. It grows the BOX rather than using `.touch-44`, because a
          // select is wide: an invisible region would reach into whatever sits above or below it
          // in a form, where two extra pixels of a control that is already 42 cannot.
          'max-sm:min-h-11',
          // `w-full` ALWAYS, plus a min-width only when the caller gave no width. Previously this
          // was `min-w-[160px]` unconditionally, so a caller passing `class="w-[150px]"` got a
          // 160px button inside a 150px wrapper: the trigger overflowed by 10px, swallowed the
          // row's 8px gap and overlapped its neighbour by 2px. The wrapper's width is the
          // caller's intent, so the trigger has to honour it rather than out-vote it.
          'w-full',
          !props.fullWidth && !props.class?.includes('w-') && 'min-w-[160px]',
        )}
        onClick={(e) => {
          e.stopPropagation();
          if (isOpen()) {
            setIsOpen(false);
          } else {
            measure();
            setMount(computeMount());
            setIsOpen(true);
          }
        }}
        aria-haspopup="listbox"
        /* String, not a boolean — see the note in `ActionSheet`. A closed select whose
           `aria-expanded` had been dropped announces as a plain button, so the reader has no way
           to know there is a list behind it. */
        aria-expanded={isOpen() ? 'true' : 'false'}
      >
        <span class="truncate">{selectedLabel()}</span>
        <Icon name="unfold_more" size="xs" class="text-text-muted shrink-0" />
      </button>

      {/*
        ── The listbox renders through <Portal>, position: fixed ─────────────────────
        This is the SYSTEMIC fix for a class of defect that has been reported at least
        three times against `/authentication/branding`, `/settings/*` panels and a few
        table toolbars: the listbox lives inside a `.glass-panel` Card whose
        `backdrop-filter` creates a stacking context, and an inline-`absolute` listbox
        cannot escape it — the next `.glass-panel` in DOM order paints over the open
        list. `overflow-hidden` on the Card compounds the failure by clipping the box.

        Portalling to `<body>` bypasses both traps: the listbox is a child of the top
        stacking context and has no clipping ancestor. `position: fixed` places it at
        the trigger's viewport-relative rect (see `measure()`). Scroll/resize
        listeners re-measure while open so the listbox tracks its trigger.

        `data-portal-surface` is set on the portalled root, so a nested Select inside
        one of THIS listbox's option rows (rare, but possible in a "language chooser
        with a variant sub-picker") walks up to the portal and stays a dropdown, not a
        sheet — matching every other overlay in this project.

        `z-[100]` sits above ordinary z-50 sheets and drawers but under `z-[300]`
        which the toast surface uses; matches `.glass-dropdown`'s natural elevation.
      */}
      <Show when={isOpen() && !asSheet()}>
        <Portal mount={mount()}>
          <div
            ref={listboxRef}
            role="listbox"
            data-portal-surface
            class="fixed z-[100] glass-dropdown rounded-2xl shadow-xl py-2 max-h-[300px] overflow-y-auto no-scrollbar"
            style={
              anchor().up
                ? {
                    // `up` shape: the listbox's BOTTOM sits above the trigger's TOP with a 6px gap.
                    // `bottom` is `viewport - anchor.top + gap`.
                    bottom: `${window.innerHeight - anchor().top + 6}px`,
                    left: `${anchor().left}px`,
                    width: `${anchor().width}px`,
                  }
                : {
                    top: `${anchor().top + 6}px`,
                    left: `${anchor().left}px`,
                    width: `${anchor().width}px`,
                  }
            }
          >
            {/* Unkeyed: an option row is a slot whose label and selected state change, and the list
                is frequently a `.map()` over a store — see the longer note in `ActionSheet`. */}
            <For each={props.options} keyed={false}>
              {(option) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={props.value === option().id ? 'true' : 'false'}
                  class={cn(
                    'w-full px-4 py-2.5 text-left text-sm hover:bg-primary/10 transition-colors',
                    props.value === option().id ? 'text-primary font-medium' : 'text-text-primary',
                  )}
                  onClick={() => {
                    /* Close, then report the choice once the close has landed. A choice usually
                       feeds a query, and Solid 2 holds every write of a frame that starts async
                       work — so reporting first kept the list open until the refetch answered. */
                    const id = option().id;
                    setIsOpen(false);
                    onFlush(() => props.onChange(id));
                  }}
                  onMouseEnter={() => props.onHighlight?.(option().id)}
                >
                  {option().label}
                </button>
              )}
            </For>
          </div>
        </Portal>
      </Show>

      {/*
        The narrow presentation.

        `options` is passed STRAIGHT THROUGH. v1 wrote `props.options.map((o) => ({ id: o.id,
        label: o.label }))`, which allocated a fresh object per option on every read for no gain —
        `SelectOption` is already a `SheetOption` with the optional fields absent. Under v2's
        keyed-by-default `For` that map would also have been a real defect: new identities every
        read means every sheet row unmounts and remounts whenever anything in the parent changes.
        The `keyed={false}` in `ActionSheet` covers it either way, but the allocation had no reason
        to exist.

        `title` is the accessible name of the choice: the caller's `label`, else the placeholder,
        else the same fallback the trigger shows.
      */}
      <Show when={asSheet()}>
        <ActionSheet
          open={isOpen()}
          onClose={() => setIsOpen(false)}
          title={props.label ?? props.placeholder ?? tr('ui.selectPlaceholder', 'Select…')}
          options={props.options}
          selected={(id) => props.value === id}
          onPick={(id) => props.onChange(id)}
          dismissLabel={tr('ui.cancel', 'Cancel')}
        />
      </Show>
    </div>
  );
};
