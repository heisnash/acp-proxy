import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

interface MenuRowProps {
  /** Leading Material Symbols glyph. */
  icon?: string;
  label: string;
  /** Secondary line under the label (e.g. an identifier). */
  detail?: string;
  onClick?: () => void;
  /** Red destructive styling. */
  danger?: boolean;
  /** Renders as selected, and stops responding to clicks. */
  active?: boolean;
  disabled?: boolean;
  /** Trailing glyph — a chevron, a check, a submenu arrow. */
  trailing?: string;
  /** Extra classes on the trailing glyph (e.g. a rotation while expanded). */
  trailingClass?: string;
  /** Arbitrary trailing content, when a glyph isn't enough. */
  children?: JSX.Element;
  class?: string;
}

/**
 * MenuRow — one row inside a dropdown or flyout panel: pill-shaped, icon + label, with an
 * optional detail line and a trailing affordance.
 *
 * Extracted because the identical row markup was hand-written in `Dropdown`, `ProfileMenu` and
 * `TenantMenu` — three copies of the same padding, radius, hover and danger colours. A menu row
 * is styled in exactly one place, so the profile menu, the tenant panel and every data-driven
 * `Dropdown` stay in step.
 *
 * ── It is a `<button>`, not a `role="menuitem"`, and that is deliberate ────────
 *
 * v2 rebuilds `Dropdown` on the platform rather than on Kobalte, which puts the question of
 * menu semantics here rather than in a dependency. The answer stays what v1 shipped: a plain
 * button. `role="menuitem"` obliges its container to be a `role="menu"` with arrow-key roving
 * focus, Home/End, typeahead and Tab escaping the whole menu — a contract this row cannot
 * honour on its own, and one that a caller placing a `MenuRow` inside a plain popover would
 * break silently. `Dropdown` owns that behaviour for the rows it renders; a row used outside
 * one is a button, and a button is what a screen reader is told.
 *
 * Two consequences worth stating, because neither is visible:
 *
 *   - the ACTIVE row is `disabled`, so it is skipped by Tab. That is right for a menu whose
 *     active row is the current selection (there is nothing to activate) and wrong for a
 *     filter; pass `active` only for the former;
 *   - `pointer-events-none` is applied for `active` as well as `disabled`, which means the
 *     row cannot show a hover state either. Also intentional: a row that highlights under the
 *     cursor but does nothing is the more confusing of the two.
 */
export const MenuRow: Component<MenuRowProps> = (props) => (
  <button
    type="button"
    class={cn(
      'w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-sm transition-colors text-left',
      /* 44px rows below `md`, matching `Dropdown`'s — see the long note there. This component is
         reachable on a phone even though the header that holds `ProfileMenu` is not: `TenantMenu`
         lives in the sidebar, and the sidebar is the phone's nav drawer. */
      'max-md:min-h-11 max-md:px-4 max-md:gap-3 max-md:text-[1.0625rem]',
      // A menu row is wide, so it takes the subtler 2% press.
      'press',
      props.danger
        ? 'text-red-500 hover:bg-red-500/10'
        : props.active
          ? 'text-text-primary bg-black/5'
          : 'text-text-secondary hover:text-text-primary hover:bg-black/5',
      (props.disabled || props.active) && 'pointer-events-none',
      props.disabled && 'opacity-50',
      props.class,
    )}
    /*
     * `bg-black/5` and `hover:bg-black/5` are BOTH listed in the `html.dark` inversion block
     * in `styles/index.css`, as separate selectors — Tailwind emits `.hover\:bg-black\/5:hover`,
     * which a `.bg-black\/5` entry does not match. Changing either value here means checking
     * that its variant has a dark counterpart, or the row's fill goes to near-black on a dark
     * panel with a green build.
     */
    disabled={props.disabled || props.active}
    onClick={() => props.onClick?.()}
  >
    {/* Every glyph comes from `Show`'s accessor, so the three `props.X!` assertions v1 needed
        are gone. They were safe — the guard and the read named the same prop — but each one was
        a place where a future edit to the `when` expression would compile and then hand `Icon`
        an `undefined` name, which renders the string "undefined" as text rather than throwing
        (icons are a text child here, not `content: attr()`). */}
    <Show when={props.icon}>{(icon) => <Icon name={icon()} size="sm" class="shrink-0 text-text-muted" />}</Show>

    {/* The label column. With a `detail` it becomes a two-line stack; both lines truncate so a
        long value cannot widen the panel. */}
    <span class="flex-1 min-w-0">
      <span class="block truncate">{props.label}</span>
      <Show when={props.detail}>
        {(detail) => <span class="block font-mono text-3xs text-text-muted truncate">{detail()}</span>}
      </Show>
    </span>

    <Show when={props.trailing}>
      {(trailing) => (
        <Icon
          name={trailing()}
          size="xs"
          class={cn('shrink-0 text-text-muted transition-transform duration-200', props.trailingClass)}
        />
      )}
    </Show>
    {props.children}
  </button>
);

/** A hairline separator between groups of MenuRows. */
export const MenuSeparator: Component<{ class?: string }> = (props) => (
  <div class={cn('h-px bg-black/10 my-1.5 mx-2', props.class)} />
);

/**
 * MenuLabel — a small uppercase heading above a group of MenuRows.
 *
 * One of the exports with **no call site anywhere on purpose** (the list is measured in
 * `index.ts`). A menu that groups its rows needs this; none of the demo menus groups enough
 * rows to need it, and deleting it would mean the next one hand-rolls the heading.
 */
export const MenuLabel: Component<{ children: JSX.Element }> = (props) => (
  <p class="px-2 pt-1 pb-1.5 text-3xs font-semibold uppercase tracking-wider text-text-muted">{props.children}</p>
);
