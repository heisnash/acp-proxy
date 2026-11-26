import type { Component } from 'solid-js';
import { For, Show, createSignal, createEffect, createMemo, onFlush } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Portal } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { createPlacement, type Placement } from '@/lib/popper';
import { topLayerMount } from '@/lib/topLayer';

/**
 * Dropdown / Popover — the two floating surfaces, on `Portal` + `lib/popper.ts`.
 *
 * v1 got both from Kobalte (`dropdown-menu`, `popover`). This file is the largest single piece of
 * "what does dropping Kobalte actually cost", so the accounting is here rather than in the docs:
 *
 *   | Kobalte gave us          | replaced by                                                    |
 *   | placement + flip + shift | `lib/popper.ts`, ~90 lines, viewport-only                      |
 *   | transform-origin var     | same file, and more precisely (a pixel pair, not a keyword)     |
 *   | portal                   | `Portal` from `@solidjs/web`                                    |
 *   | outside dismissal        | one `pointerdown` listener here — and it got SIMPLER, see below  |
 *   | Escape                   | one `keydown` listener here                                     |
 *   | focus restore            | `document.activeElement` captured at open                       |
 *   | menu keyboard nav        | `FloatingPanel` + `Dropdown`'s `onPanelKeyDown` (arrows, Home/End, typeahead) |
 *   | `role`/`aria-*`          | written out below                                               |
 *
 * Two things genuinely improved, and one regressed:
 *
 * · **Dismissal lost two thirds of its code.** v1 wired `onPointerDownOutside`, `onFocusOutside` AND
 *   `onInteractOutside` on every surface, each re-testing `.closest('[data-portal-surface]')`,
 *   because Kobalte fired three separate outside-events and any one of them could close a panel
 *   while a nested overlay was being used. Here there is one listener and one test.
 *
 * · **A synthetic `element.click()` now opens a menu.** Kobalte's trigger listened on pointer events,
 *   so `element.click()` produced an empty menu and every check in this repo had to go through
 *   `playwright-cli click` (it is in CLAUDE.md as a trap). The trigger below is an ordinary click
 *   handler.
 *
 * · **The trigger is still a `<span>` wrapping the caller's own control**, which is v1's shape and its
 *   weakness: `aria-expanded`/`aria-haspopup` land on the span while the focusable element is the
 *   caller's button inside it, so a screen reader announces the button without the "has popup" hint
 *   unless the caller adds it. Fixing it properly means taking a render-prop trigger and threading
 *   attributes into it, which changes every call site; it is written down here as a known gap rather
 *   than quietly carried. Nesting the caller's `<button>` inside our own would be invalid HTML, which
 *   is why the span exists at all.
 */

/** The placements a floating surface may ask for — v1's exported name, kept for its callers. */
export type PopoverPlacement = Placement;

/**
 * FloatingPanel — everything both surfaces share: the trigger wrapper, the portal, the placement, the
 * two dismissal listeners and focus handling. Not exported: `Dropdown` and `Popover` are the API.
 */
const FloatingPanel: Component<{
  trigger: JSX.Element;
  triggerClass?: string;
  placement: Placement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `data-portal-surface` value. Also selects the aria wiring. */
  surface: 'dropdown' | 'popover';
  panelClass?: string;
  panelRef?: (el: HTMLDivElement) => void;
  onPanelKeyDown?: (e: KeyboardEvent) => void;
  onTriggerKeyDown?: (e: KeyboardEvent) => void;
  /** Called after the panel is on screen and has taken focus. */
  onOpened?: () => void;
  children: JSX.Element;
}> = (props) => {
  let triggerEl: HTMLSpanElement | undefined;
  let panelEl: HTMLDivElement | undefined;
  /** Where focus was when this opened, so it can go back. */
  let restore: HTMLElement | null = null;
  /**
   * Whether the close should return focus to the trigger.
   *
   * True for every path that happens INSIDE the panel — Escape, picking a row, a click on the trigger
   * — and false for an outside click, where the reader has already aimed at something else and
   * pulling focus back to the trigger would fight them for it. Kobalte restored unconditionally and
   * it is wrong in exactly that case.
   */
  let restoreOnClose = true;

  createPlacement({
    open: () => props.open,
    anchor: () => triggerEl,
    floating: () => panelEl,
    placement: () => props.placement,
  });

  createEffect(
    /* Through a memo: Solid 2 effects do not compare, so a bare `() => props.open` would re-run
       the body on any upstream change that leaves `open` as it was. The memo's `===` is what makes
       "fires only when `open` CHANGES" below true. */
    createMemo(() => !!props.open),
    (open) => {
      if (!open) {
        if (restoreOnClose) restore?.focus({ preventScroll: true });
        restore = null;
        return;
      }
      restore = document.activeElement as HTMLElement | null;
      restoreOnClose = true;

      /*
       * The panel takes focus on open. For a menu that is immediately handed on to the first row by
       * `onOpened`; for a popover it is the panel itself, so Escape and Tab have somewhere to land
       * and a keyboard reader is not left behind on the trigger with the content unreachable.
       *
       * `preventScroll` because the panel is `position: fixed` and already in view — without it
       * Chromium scrolls the DOCUMENT to "reveal" a fixed element it thinks is off-screen, which on a
       * long page yanks the reader to the top.
       *
       * Synchronous, not in a `requestAnimationFrame`: rAF is throttled in a hidden tab and this repo
       * verifies through one (CLAUDE.md). The panel exists by now because effects run after render.
       */
      panelEl?.focus({ preventScroll: true });
      props.onOpened?.();

      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        // Inside this panel, or inside the trigger (whose own click handler toggles).
        if (panelEl?.contains(target) || triggerEl?.contains(target)) return;
        /*
         * Inside ANOTHER portalled surface opened from this one — an `ActionSheet` presented by a
         * `Select` in a filter popover, a `Modal` raised from a menu row. Those render outside this
         * panel's DOM, so containment says "outside" and the panel would dismiss itself the moment
         * the reader touched the thing it had just opened. Reported in v1 as "the filter form's
         * options cannot be clicked"; `[data-portal-surface]` is the shared marker every overlay in
         * the project carries.
         */
        if (target.closest('[data-portal-surface]')) return;
        restoreOnClose = false;
        props.onOpenChange(false);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        // Stop here so an Escape aimed at this panel does not also close the dialog behind it.
        e.stopPropagation();
        props.onOpenChange(false);
      };

      /*
       * The pointer listener is registered on the NEXT tick. The click that opened the panel is still
       * in flight, and its `pointerdown` on the trigger would otherwise be seen by this listener…
       * except it is inside `triggerEl`, so it is ignored anyway. The timeout is kept for the case
       * that is NOT ignored: a trigger rendered inside another overlay, where the opening
       * `pointerdown` reaches the document after this listener exists and closes the panel on the
       * frame it opened.
       */
      const t = setTimeout(() => document.addEventListener('pointerdown', onPointerDown), 0);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        clearTimeout(t);
        document.removeEventListener('pointerdown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    },
  );

  return (
    <>
      <span
        ref={triggerEl}
        class={cn('inline-block cursor-pointer', props.triggerClass)}
        /* On the span rather than on the caller's control — see the known gap in the file header. */
        aria-haspopup={props.surface === 'dropdown' ? 'menu' : 'dialog'}
        aria-expanded={props.open ? 'true' : 'false'}
        /* Kept because v1's Kobalte trigger emitted it and call sites may style on it. */
        data-expanded={props.open ? '' : undefined}
        onClick={() => props.onOpenChange(!props.open)}
        onKeyDown={props.onTriggerKeyDown}
      >
        {props.trigger}
      </span>

      <Show when={props.open}>
        {/*
          `mount` is the load-bearing argument.

          A native `<dialog>` opened with `showModal()` makes the rest of the document INERT, so a
          menu portalled to `<body>` from inside a modal paints above everything and refuses every
          click. `topLayerMount` finds the open dialog above the trigger and mounts there instead;
          outside a dialog it returns `undefined`, which `Portal` treats as `<body>`. See
          `lib/topLayer.ts`.
        */}
        <Portal mount={topLayerMount(triggerEl)}>
          <div
            ref={(el) => {
              panelEl = el;
              props.panelRef?.(el);
            }}
            /* Read by two things: every dismissal test in the project (this panel is "inside"), and
               `Select`, which opens its dropdown rather than a sheet when it finds itself nested —
               a sheet over a floating panel is a layer on a layer. */
            data-portal-surface={props.surface}
            /* `menu` for a list of commands. A popover gets NO role on purpose: its content is
               arbitrary, and Kobalte's `role="dialog"` on an unlabelled panel announces "dialog"
               with no name, which is worse than a plain group. */
            role={props.surface === 'dropdown' ? 'menu' : undefined}
            tabindex={-1}
            onKeyDown={props.onPanelKeyDown}
            class={cn(
              /* `fixed` — `lib/popper.ts` writes viewport coordinates into `left` and ONE of
                 `top`/`bottom`. Also what makes a panel mounted inside a `<dialog>` position
                 identically to one in `<body>`, since the dialog root deliberately carries no
                 transform or filter. */
              /* `rounded-xl` (12px) on a desktop; `rounded-[14px]` below `md`, which is the radius
                 iOS draws a menu at — and the difference is visible once the rows are 44px tall,
                 because a tighter radius on a taller panel reads as a box rather than a sheet. */
              /* ONE `max-width`, composing two bounds with `min()`: the gutter, always, and an
                 optional component cap a consumer publishes as `--dropdown-cap`. The menu sets
                 280 (Material's menu maximum); a POPOVER sets nothing and keeps the fallback,
                 because its content is arbitrary — a notifications list or a filter form has no
                 business being 280px wide. Composing them here rather than letting the consumer
                 add a second `max-w-*` is deliberate: two `max-w-*` utilities on one element are
                 the same property at the same specificity, so which one wins is decided by the
                 order Tailwind emits them in and not by the class list. `100%` as the fallback is
                 a no-op for a `fixed` box — its containing block is the viewport, so the gutter
                 bound is the one that applies, which is exactly the behaviour before the cap. */
              'fixed z-[200] max-w-[min(var(--dropdown-cap,100%),calc(100vw-1rem))] glass-dropdown rounded-xl max-md:rounded-[14px] origin-trigger',
              /*
               * ── The height is CSS's, not JavaScript's ────────────────────────
               *
               * No `height` is ever written: the panel is `height: auto`, so content that appears
               * after it opened (a disclosure expanding, a list arriving) changes the height and
               * the browser keeps the PINNED edge where the popper put it — see the long note in
               * `lib/popper.ts`. A `right-end` panel therefore grows upward and stays on screen
               * without anything re-measuring it.
               *
               * The cap is the only part that needs a number, and it is derived here rather than
               * assigned: `--popper-pin` is how far the pinned edge sits from its viewport edge,
               * so the space available to grow into is the viewport minus that minus the gutter.
               * `dvh`, not `vh` — iOS collapses its URL bar and `vh` is then wrong, which is the
               * same reason this app's shell scrolls the document.
               *
               * Do NOT restate that class in prose here. Tailwind's scanner reads comments, so an
               * abbreviated copy of it (`…` in place of the gutter) compiled to a second, dead
               * `max-height` rule in the shipped sheet — the same defect as the `docs/` folder
               * inside the scan root, and just as invisible: valid CSS for a class no markup uses.
               *
               * `overflow-y-auto` makes the cap usable instead of merely truthful: past it the
               * panel scrolls internally rather than clipping rows nobody can reach.
               * `.no-scrollbar` because this app has no visible scrollbars.
               */
              'max-h-[calc(100dvh-var(--popper-pin,0px)-1rem)] overflow-y-auto no-scrollbar',
              /* `animate-materialize` ramps the backdrop blur alongside the scale, so the glass
                 arrives as a material rather than cross-fading in; `origin-trigger` consumes the
                 variable the popper publishes, so the panel grows out of its trigger even after a
                 flip. */
              'animate-in animate-materialize fade-in zoom-in-95 duration-150 focus:outline-hidden',
              props.panelClass,
            )}
          >
            {props.children}
          </div>
        </Portal>
      </Show>
    </>
  );
};

export interface DropdownItem {
  id: string;
  label: string;
  icon?: string;
  onClick?: () => void;
  /** Red destructive styling. */
  danger?: boolean;
  disabled?: boolean;
  /** Renders a separator line instead of a row (label is ignored). */
  divider?: boolean;
}

interface DropdownProps {
  trigger: JSX.Element;
  items: DropdownItem[];
  align?: 'left' | 'right';
  /** Open above the trigger instead of below. */
  position?: 'bottom' | 'top';
  /**
   * Classes for the wrapper `FloatingPanel` puts round the trigger.
   *
   * `Popover` has always forwarded this and `Dropdown` did not, which was an omission rather
   * than a decision: the wrapper is a real element in the layout, so a caller placing a menu
   * inside a flex row has no way to stop it shrinking. `ButtonGroup` is the case that found it —
   * its overflow trigger sits in a capsule beside fixed 44px siblings, and an `inline-block`
   * span with `flex-shrink: 1` collapsed the button it contained.
   *
   * Keep it to LAYOUT. The 44px box, the press wash and the divider belong on the caller's own
   * control, not on this span: styling the span instead puts the visible box on one element and
   * the focus ring on another.
   */
  triggerClass?: string;
}

/** Rows only — dividers are not focus stops, and a disabled row is not focusable at all. */
const rowsOf = (panel: HTMLElement | undefined): HTMLElement[] =>
  Array.from(panel?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);

/**
 * Dropdown — a data-driven menu (`trigger` + `items[]`). Selecting an item closes it.
 *
 * The keyboard contract is written out here rather than inherited: Arrow Down/Up cycle, Home/End jump,
 * a printable character jumps to the next row starting with it, Escape closes, Tab closes and lets
 * focus continue past the trigger. Kobalte supplied all of that, and it is ~30 lines.
 *
 * **Typeahead matches `data-label`, not the row's text.** `Icon` renders the glyph NAME as a text
 * child (see the icon note in CLAUDE.md), so a row's `textContent` is `"deleteDelete account"` and
 * typing `d` for "Delete" would work by accident while typing `e` for "Edit" would jump to whatever
 * row's icon happens to start with an `e`. The attribute carries the real label.
 */
export const Dropdown: Component<DropdownProps> = (props) => {
  const [open, setOpen] = createSignal(false);
  let panelEl: HTMLDivElement | undefined;

  const placement = (): Placement =>
    props.position === 'top'
      ? props.align === 'right'
        ? 'top-end'
        : 'top-start'
      : props.align === 'right'
        ? 'bottom-end'
        : 'bottom-start';

  const focusRow = (index: number) => {
    const rows = rowsOf(panelEl);
    if (!rows.length) return;
    // Wraps, which is what a menu does: Down on the last row returns to the first.
    rows[((index % rows.length) + rows.length) % rows.length]?.focus();
  };

  const move = (delta: number) => {
    const rows = rowsOf(panelEl);
    const from = rows.indexOf(document.activeElement as HTMLElement);
    focusRow(from < 0 ? (delta > 0 ? 0 : -1) : from + delta);
  };

  const typeahead = (char: string) => {
    const rows = rowsOf(panelEl);
    const from = rows.indexOf(document.activeElement as HTMLElement);
    const lower = char.toLowerCase();
    // Search forward from the current row so repeated presses cycle through same-letter rows.
    for (let step = 1; step <= rows.length; step += 1) {
      const row = rows[(from + step + rows.length) % rows.length];
      if (row?.dataset.label?.toLowerCase().startsWith(lower)) {
        row.focus();
        return;
      }
    }
  };

  const onPanelKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusRow(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusRow(-1);
    } else if (e.key === 'Tab') {
      // Not trapped: a menu is not a dialog. Close and let the browser move on from the trigger.
      setOpen(false);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      typeahead(e.key);
    }
  };

  return (
    <FloatingPanel
      trigger={props.trigger}
      placement={placement()}
      open={open()}
      onOpenChange={setOpen}
      surface="dropdown"
      triggerClass={props.triggerClass}
      /*
       * `min-w-[250px]` below `md` — iOS's own minimum menu width, and what the 44px rows inside
       * need to stop truncating. `p-2` there as well: a 6px inset around a 44px row reads as the
       * rows touching the panel's edge.
       *
       * ── The panel is a FLEX COLUMN with a gap, and that was a bug ─────────────
       *
       * It was a plain block, so the rows abutted at exactly 0px. That is what a list of full-width
       * rows with hairline separators wants — an iOS menu — but these rows are PILLS
       * (`rounded-full`), and two 44px pills sharing an edge put a 22px curve against a 22px curve
       * with their hover fills touching. Measured on the phone bar's overflow menu: three rows at
       * y 69→113→157→201, gaps of 0 and 0. Nothing overlapped geometrically; the two hovers read as
       * one merged shape, which is the same defect either way.
       *
       * 4px below `md`, 2px above it. The phone figure is larger because the pills are: a 44px pill
       * has an 8px-taller silhouette to separate than a 40px one, and 2px between two 22px radii
       * still reads as a seam rather than a gap. 2px on the desktop is not a new number — it is what
       * `TenantMenu` and `ProfileMenu` already put between their own `MenuRow`s, so every menu in the
       * app now agrees at both widths.
       *
       * ── The 280px cap arrives as a VARIABLE, not a second `max-w-*` ───────────
       *
       * 280 is Material's menu maximum (`MenuTokens`, against a 112 minimum), and it is the half of
       * Google's adaptive rule that gets skipped — "don't stretch components; allow the component to
       * change presentation AND set a max width". Without it a menu row with a long label grew to
       * within 16px of the viewport, i.e. a command list wearing a dialog's width.
       *
       * It is set as `--dropdown-cap` because the panel already declares a `max-width` and **two
       * `max-w-*` utilities on one element have no reliable winner**: they are the same property at
       * the same specificity, so the outcome is decided by the order Tailwind happens to emit them
       * in, not by the order they appear in the class list. One declaration reading a variable can
       * never lose that race — the base composes both bounds with `min()`, and a menu only supplies
       * the number. `FloatingPanel`'s own comment carries the other half.
       *
       * The cap bites at 280 and the phone floor is 250, so a menu on a phone lives in a 30px band —
       * which is the intended shape: a command whose label needs more than 280px is a command whose
       * label is too long, and it truncates rather than widening the panel (`truncate` on the row's
       * label, already there).
       */
      panelClass="min-w-[200px] [--dropdown-cap:280px] p-1.5 flex flex-col gap-0.5 max-md:min-w-[250px] max-md:p-2 max-md:gap-1"
      panelRef={(el) => {
        panelEl = el;
      }}
      onPanelKeyDown={onPanelKeyDown}
      onTriggerKeyDown={(e) => {
        // Down opens the menu on its first row, which is the platform behaviour for a menu button.
        // Enter and Space need nothing: the caller's trigger is a real control, so they fire a click.
        if (e.key === 'ArrowDown' && !open()) {
          e.preventDefault();
          setOpen(true);
        }
      }}
      onOpened={() => focusRow(0)}
    >
      {/* Unkeyed: a menu is a list of fixed slots whose labels and disabled flags change, and call
          sites build `items` inline from `t()` calls on every read — keyed would remount every row
          (and drop focus mid-navigation) on any unrelated re-render. */}
      <For each={props.items} keyed={false}>
        {(item) => (
          <Show
            when={!item().divider}
            fallback={
              /* `aria-hidden` so a separator is not announced as an empty menu item; it is also not
                 a focus stop, which `rowsOf` gets for free by selecting on `[role=menuitem]`. */
              /* `my-1` where it was `my-1.5`, because the panel is a flex column with a gap now:
                 the separator gets that gap on BOTH sides for free, so its own margin is the
                 difference rather than the whole distance. 4px+2px above and below on a desktop,
                 4px+4px on a phone — which is what separates two GROUPS more than the 2/4px that
                 separates two rows inside one. */
              <hr aria-hidden="true" class="h-px border-0 bg-black/10 my-1 mx-2" />
            }
          >
            {/* Styled with MenuRow's classes so a data-driven Dropdown row and a hand-written flyout
                row are visually identical. The `focus:` variants matter here and not there, because
                this is the surface the arrow keys move focus around. */}
            <button
              type="button"
              role="menuitem"
              /* The label for typeahead — see the note on the component. */
              data-label={item().label}
              /* `tabindex={-1}`: the panel owns the focus stop and the arrow keys move focus between
                 rows. A menu is one tab stop, not one per row. */
              tabindex={-1}
              disabled={item().disabled}
              class={cn(
                'w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-sm transition-colors text-left cursor-default outline-hidden',
                /*
                 * ── 44px rows below `md`, and why the desktop keeps 36 ──────────────
                 *
                 * A menu row was `px-3 py-2 text-sm` — 36px tall with a 14px label — which is right
                 * in a dense desktop menu opened with a mouse and 8px short of the platform's floor
                 * on a phone. iOS puts a standard menu row at 44pt with a 17pt label and 16pt of
                 * horizontal padding, and it is the same 44 this project already uses for every
                 * other touch target (`.touch-44`, `icon-md`, the bar's circles).
                 *
                 * Grown with a MEDIA VARIANT rather than a JS branch, because this is the case the
                 * repo's own rule names: same tree, different size. The width goes with it —
                 * `min-w-[250px]` on the panel below — since a 44px row with 16px padding in a
                 * 200px panel truncates labels that fit today.
                 *
                 * Note this is a real hit region, not a grown `::before` like `.touch-44`: the row
                 * IS the control, so the box and the target are the same thing and the extra height
                 * is content the reader can see rather than an invisible margin.
                 */
                'max-md:min-h-11 max-md:px-4 max-md:gap-3 max-md:text-[1.0625rem]',
                item().danger
                  ? 'text-red-500 focus:bg-red-500/10 hover:bg-red-500/10'
                  : 'text-text-secondary focus:bg-black/5 hover:bg-black/5 focus:text-text-primary hover:text-text-primary',
                item().disabled && 'opacity-50 pointer-events-none',
              )}
              onClick={() => {
                // Close FIRST, so focus is back on the trigger before the action runs — an action
                // that opens a modal must not have the restore land on top of it afterwards.
                //
                // The action runs in `onFlush`, AFTER the close has landed, and that is what makes
                // the close actually first under Solid 2: writes made in one synchronous frame land
                // together, so an action that navigates (most profile-menu rows) or refetches held
                // the close with it, and the menu sat open over the old page until the next route's
                // chunk arrived. `onFlush` is the documented way to land a write on its own.
                const action = item().onClick;
                setOpen(false);
                if (action) onFlush(action);
              }}
            >
              <Show when={item().icon}>{(icon) => <Icon name={icon()} size="sm" class="shrink-0 text-text-muted" />}</Show>
              <span class="flex-1 min-w-0 truncate">{item().label}</span>
            </button>
          </Show>
        )}
      </For>
    </FloatingPanel>
  );
};

interface PopoverProps {
  trigger: JSX.Element;
  children: JSX.Element;
  align?: 'left' | 'right' | 'center';
  /**
   * Full placement override, for panels that must open beside their trigger rather than below it
   * (e.g. a sidebar flyout: `right-end`). Takes precedence over `align`, which only covers the
   * bottom-anchored cases.
   */
  placement?: PopoverPlacement;
  /** Controlled open state; pair with onOpenChange. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Extra classes on the trigger wrapper span — e.g. "align-middle" for inline chips embedded in
   *  flowing text. */
  triggerClass?: string;
  /** Extra classes on the floating panel — e.g. a width cap. */
  contentClass?: string;
}

/**
 * Popover — free-form floating panel (the Header's notification list, the profile menu). Same glass
 * surface as `Dropdown`, but the content is arbitrary JSX rather than a list of items.
 *
 * Open state is optional-controlled, exactly as v1's was: pass `open` + `onOpenChange` to own it, or
 * neither and let the component own it. The internal signal is kept in step with the prop rather than
 * branching everywhere — `props.open ?? uncontrolled()` is the whole mechanism.
 */
export const Popover: Component<PopoverProps> = (props) => {
  const [uncontrolled, setUncontrolled] = createSignal(false);
  const open = () => props.open ?? uncontrolled();

  const placement = (): Placement =>
    props.placement ??
    (props.align === 'right' ? 'bottom-end' : props.align === 'center' ? 'bottom' : 'bottom-start');

  return (
    <FloatingPanel
      trigger={props.trigger}
      triggerClass={props.triggerClass}
      placement={placement()}
      open={open()}
      onOpenChange={(next) => {
        setUncontrolled(next);
        props.onOpenChange?.(next);
      }}
      surface="popover"
      panelClass={cn('p-4', props.contentClass)}
    >
      {props.children}
    </FloatingPanel>
  );
};
