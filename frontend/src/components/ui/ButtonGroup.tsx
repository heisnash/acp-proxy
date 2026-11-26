import type { Accessor, Component } from 'solid-js';
import { For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';
import { Icon } from './Icon';
import { Dropdown, type DropdownItem } from './Dropdown';

/**
 * ButtonGroup — one declaration, three presentations, decided by how many controls survive.
 *
 * ── What it is a port of ──────────────────────────────────────────────────────
 *
 * iOS 26's grouped bar buttons: a navigation bar's trailing edge holds either ONE glass circle
 * or a capsule containing several, hairline-divided, never more than three wide. The platform
 * never shows four; a fourth becomes an ellipsis menu. That is the whole component.
 *
 * ── Why it is one component and not two ───────────────────────────────────────
 *
 * "One declaration, two presentations" is this repo's rule (`Select`'s dropdown/sheet,
 * `ExpandingSearch`'s field/icon, `DataTable`'s buttons/menu): the CALLER hands over a list and
 * the component decides the shape, because a page that branches on the count has two shapes to
 * keep in step and no reason to be right about either. The counts here are not hypothetical —
 * `/search` and `/help` suppress the search action, so their bar has exactly one control, and
 * `/collection` adds two of its own, so its bar overflows. Both are the same JSX.
 *
 * ── The three shapes ──────────────────────────────────────────────────────────
 *
 * · ONE control  — a bare glass circle, identical to the bar's back button. No capsule: a pill
 *   drawn round a single circle is a border that says nothing, and it would read as a group
 *   with one member rather than as one button;
 * · TWO or THREE — a capsule, `bg-white/60` over a `border-white/40` hairline, with a vertical
 *   divider between neighbours. The wash on press is clipped to the pill;
 * · MORE THAN `max` — the last visible slot becomes `more_horiz`, and everything that did not
 *   fit is a row in its menu, in declaration order, above whatever `menu` adds.
 *
 * `max` counts the OVERFLOW TRIGGER as one of its slots, which is the arithmetic to get right:
 * five items at `max={3}` render two icons plus `more_horiz`, not three plus a fourth control.
 *
 * ── It is in `components/ui/`, so it knows nothing ────────────────────────────
 *
 * No store, no router, no `t()`. An item carries an `href` or an `onClick` and the caller
 * decides which; the only string this file owns is the overflow trigger's accessible name, and
 * that goes through `tr()` so the component still works in a project with no dictionary.
 */

export interface ButtonGroupItem {
  id: string;
  icon: string;
  /**
   * The accessible name, and the row label if this item overflows into the menu. Never
   * rendered as visible text — a control with no text is a circle, and a group of circles is
   * the point of the shape.
   */
  label: string;
  href?: string;
  onClick?: () => void;
  /**
   * Renders the slot as a `<label for=…>` instead of a button or a link.
   *
   * For a control whose state is a CHECKBOX somewhere else in the document — a CSS-only panel, the
   * pattern `/columns` uses. A label reaches its input by id from anywhere, so the panel can
   * keep working with no JavaScript at all while its trigger lives in the toolbar rather than in the
   * page. Takes precedence over `href`/`onClick`, which it makes no sense to combine with.
   *
   * The cost, which the caller owns: a `<label>` is not focusable, so this slot is pointer-only and
   * the keyboard reaches the panel through the checkbox's own focus stop. That is the trade for
   * doing the panel without a signal, and it is stated at the call site too.
   */
  htmlFor?: string;
  disabled?: boolean;
  /** Red, for a destructive action that has earned a place in the bar. */
  danger?: boolean;
}

interface ButtonGroupProps {
  items: ButtonGroupItem[];
  /**
   * Rows that live in the overflow menu whatever the count — the app-wide "and everything
   * else" set. Their presence is what forces a `more_horiz` slot to exist even when nothing
   * overflowed, which is how a two-slot `search + more` bar is expressed: ONE item, one menu.
   */
  menu?: DropdownItem[];
  /** Visible slots, the overflow trigger included. Three is the platform's ceiling. */
  max?: number;
  /** Accessible name for the overflow trigger. Defaults to `tr('actions.more', 'More')`. */
  moreLabel?: string;
  /**
   * An absolutely-positioned badge for the overflow trigger — the slot is `relative`.
   *
   * It exists because collapsing a control must not collapse its SIGNAL: notifications move
   * into the menu on a phone, and an unread count with nowhere to appear is a count nobody
   * sees. A JSX slot rather than a boolean, because the badge's own read may suspend and the
   * caller is the only layer that can put a `Loading` boundary round it.
   */
  moreBadge?: JSX.Element;
  class?: string;
}

/**
 * The 44px box every control in the group occupies.
 *
 * 2.75rem is `size-11`, the height every phone toolbar control in this project lands on, and
 * the same box the bar's back circle uses — which is what makes a one-item group and a back
 * button look like the same object on opposite edges of the bar.
 */
const SLOT = 'relative grid size-11 shrink-0 place-items-center transition-colors';

/**
 * A grouped slot's divider, and why it is a `::before` rather than a border.
 *
 * A `border-s` would sit on the box edge and run the full 44px, which reads as a fence between
 * two buttons; the platform's divider is inset from both ends so the two glyphs still read as
 * one object. `inset-y-2` is that inset (8px top and bottom of 44).
 *
 * The colour is mixed from the theme's own text colour, NOT `before:bg-black/5`.
 * `styles/index.css` inverts a fixed set of black/white alpha utilities for `html.dark` and it
 * lists them BY SELECTOR — `.bg-black\/5` and `.hover\:bg-black\/5:hover` are two entries, so
 * a `before:` variant compiles to a third that matches neither and measures
 * `oklab(0 0 0 / 0.05)` on a dark capsule, i.e. an invisible divider with a green build. This
 * is the same derivation `InsetRow`'s separator and the stylesheet's own `.table th` use.
 */
const DIVIDER =
  'before:absolute before:inset-y-2 before:start-0 before:w-px before:bg-[color-mix(in_oklab,var(--text-primary)_12%,transparent)]';

/**
 * The glass circle: a single-control group, and the shape the bar's back button also wears.
 *
 * `.glass-control` rather than `bg-white/60 border-white/40 backdrop-blur-xl`, and the swap is not
 * cosmetic — see the class in `styles/index.css`. The utilities could express a fill, a border and a
 * blur; they could not express the specular rim (a two-layer `box-shadow`), and the dark mode they
 * got was the shared stylesheet's automatic inversion of a white alpha rather than a decision. The
 * hover and press states move with it for a mechanical reason stated there: the class is emitted
 * after Tailwind's utilities, so a `hover:bg-white/70` on the same element loses on source order.
 */
const CIRCLE = 'rounded-full glass-control glass-control-hover';

/** The press wash inside a capsule, where the capsule already owns the fill. */
const WASH = 'hover:bg-black/[0.03] active:bg-primary/[0.06]';

export const ButtonGroup: Component<ButtonGroupProps> = (props) => {
  const max = () => props.max ?? 3;
  const menu = () => props.menu ?? [];

  /** True when a `more_horiz` slot has to exist — either something spilled, or `menu` is set. */
  const overflows = () => props.items.length > max() || menu().length > 0;

  /*
   * The visible items. `max() - 1` when the trigger takes a slot, `max()` when it does not.
   *
   * `slice` handles the degenerate cases without a branch: an empty `items` with a `menu` gives
   * no visible items and a lone trigger, which is the single-circle shape with a menu behind
   * it — what `/search` renders.
   */
  const visible = () => props.items.slice(0, overflows() ? max() - 1 : max());

  /**
   * Menu rows: what spilled, then what the caller always wanted there, with a divider between
   * the two sets when both exist.
   *
   * The spilled items keep their order and their icons, so a control that moved into the menu
   * is recognisably the same control — an overflow that reorders or re-labels reads as a
   * different set of actions.
   */
  const overflowRows = (): DropdownItem[] => {
    const spilled = props.items.slice(visible().length).map(
      (item): DropdownItem => ({
        id: item.id,
        label: item.label,
        icon: item.icon,
        danger: item.danger,
        disabled: item.disabled,
        onClick: item.onClick,
      }),
    );
    if (!spilled.length) return menu();
    if (!menu().length) return spilled;
    return [...spilled, { id: 'overflow-divider', label: '', divider: true }, ...menu()];
  };

  /** Visible controls in total, the trigger included. One means no capsule. */
  const total = () => visible().length + (overflows() ? 1 : 0);

  /*
   * A FUNCTION per shape, never a `const body = <>…</>`.
   *
   * JSX is eager in Solid: a const builds its DOM at setup for every branch, and the two
   * branches below share one node set — so the element would be silently MOVED rather than
   * built where it is used, which works by accident for one branch and breaks the moment both
   * can render. Every multi-branch component in this directory is written this way.
   *
   * ── The item arrives as an ACCESSOR, and that was a bug ───────────────────────
   *
   * This took `item: ButtonGroupItem` and read `item.icon`, `item.label` and `item.onClick` while
   * building the element — i.e. ONCE, outside any tracking scope. A control whose glyph and name
   * never change is fine; the phone bar's magnifier is not one, because it swaps to `close` while
   * the field it revealed is open.
   *
   * The failure was hidden by the shape it happened in. A CAPSULE renders its controls under `For`,
   * and `actions()` upstream returns a fresh array of fresh objects on every read, so `For` saw new
   * identities and rebuilt the rows — the label appeared to update, by accident, at the cost of
   * discarding and re-creating DOM on every unrelated change. A SINGLE control renders under
   * `Show`, whose function child runs once while the condition stays truthy, so there nothing
   * updated at all: measured on `/columns` and `/records`, the magnifier stayed a magnifier for 3
   * seconds and counting while the field was open, and on `/collection` and `/notifications` — two
   * controls, therefore a capsule — it swapped in 157ms.
   *
   * Both halves are fixed by the same change: the item is an accessor, every field is read inside
   * the JSX (so the reads are tracked), and the capsule uses `Index` rather than `For`. `Index` is
   * right on its own merits here — a toolbar's identity IS its position, so the third slot changing
   * its glyph should update that button, not replace it.
   */
  const control = (item: Accessor<ButtonGroupItem>, grouped: boolean): JSX.Element => {
    const cls = (): string =>
      cn(
        SLOT,
        item().danger ? 'text-red-500' : 'text-text-primary',
        grouped ? cn(DIVIDER, 'first:before:hidden', WASH) : CIRCLE,
        item().disabled && 'pointer-events-none opacity-40',
      );
    const glyph = (): JSX.Element => <Icon name={item().icon} style={{ 'font-size': '20px' }} />;

    /*
     * An `<a>` when there is an href, a `<button>` when there is only a handler — the same
     * split the shell bar's own back control makes, for the same three reasons: middle-click, "copy
     * link address", and the router's own claim on the anchor, which is what preloads the
     * destination on hover intent. A control whose whole job is "go to that URL" should BE
     * that URL.
     */
    return (
      <Show
        when={item().htmlFor}
        fallback={
          <Show
            when={item().href}
            fallback={
          <button
            type="button"
            class={cls()}
            aria-label={item().label}
            onClick={() => item().onClick?.()}
          >
            {glyph()}
          </button>
        }
      >
            {(href) => (
              /* An anchor with `href` AND `onClick`, which is not a contradiction: the href is the
                 DESTINATION (so middle-click, "copy link address" and the router's hover preload
                 all work) and the handler is a SIDE EFFECT of choosing it. The phone bar's back
                 control is the case — it has a real URL to return to and also has to record that
                 the navigation was backwards, so the arriving screen knows which way to slide. */
              <a href={href()} class={cls()} aria-label={item().label} onClick={() => item().onClick?.()}>
                {glyph()}
              </a>
            )}
          </Show>
        }
      >
        {/* The `<label>` shape. Same class list as the other two, which is the point: a slot is a
            44px box with a glyph centred in it, and what element delivers that is the caller's
            business rather than the group's. `cursor-pointer` because a label does not get one. */}
        {(htmlFor) => (
          <label for={htmlFor()} class={cn(cls(), 'cursor-pointer')} aria-label={item().label} title={item().label}>
            {glyph()}
          </label>
        )}
      </Show>
    );
  };

  /**
   * The overflow trigger.
   *
   * `triggerClass` carries only the flex behaviour: `Dropdown` wraps whatever it is given in a
   * `<span>` of its own, so the 44px box and the divider belong to the BUTTON inside it rather
   * than to that span — otherwise the visual box and the focusable control are two different
   * elements, and the ring lands on neither.
   *
   * `first:before:hidden` is deliberately absent. The trigger is always last, and when it is
   * the ONLY control the capsule branch does not render at all.
   */
  const more = (grouped: boolean): JSX.Element => (
    <Dropdown
      align="right"
      items={overflowRows()}
      triggerClass="shrink-0"
      trigger={
        <button
          type="button"
          class={cn(SLOT, 'text-text-primary', grouped ? cn(DIVIDER, WASH) : CIRCLE)}
          aria-label={props.moreLabel ?? tr('actions.more', 'More')}
        >
          <Icon name="more_horiz" style={{ 'font-size': '20px' }} />
          {props.moreBadge}
        </button>
      }
    />
  );

  return (
    <Show
      when={total() > 1}
      fallback={
        /* One control, no container. `Show`'s fallback rather than a ternary in the tree, so
           the two shapes are two subtrees and neither is built for a width it is not on. */
        <div class={cn('shrink-0', props.class)}>
          {/* `Show`'s function child hands over an ACCESSOR to the narrowed item, which is exactly
              what `control` wants — and passing it through rather than calling it here is the whole
              fix described above. It also retires a `visible()[0]!`: the guard proves the element
              exists, and the accessor carries that proof into the branch. */}
          <Show when={visible()[0]} fallback={more(false)}>
            {(item) => control(item, false)}
          </Show>
        </div>
      }
    >
      {/*
        The capsule. `overflow-hidden` is what clips a slot's press wash to the rounded ends —
        without it the first and last slots wash square corners over the pill's own edge. It
        makes the capsule a stacking context too, which costs nothing here: the overflow menu
        is portalled out (see `Dropdown`), so it is not trying to escape this box.

        `h-11` and not `py-*`: the height is the platform's control height, not a consequence of
        what is inside — a group whose height follows its glyph disagrees with the back button
        across the bar the moment one of them changes.
      */}
      <div
        class={cn(
          /* The bare `.glass-control`, WITHOUT `glass-control-hover`: each slot inside draws its own
             wash, and a pill that also lights up as a whole would report two hover states for one
             pointer. */
          'inline-flex h-11 shrink-0 items-center overflow-hidden rounded-full glass-control',
          props.class,
        )}
      >
        {/* `keyed={false}` — which is what v2 calls `Index`; the component was removed and the
            behaviour became a prop (`docs/solid-docs/migration/from-solid-1.md`). It hands the child
            an ACCESSOR per position and a plain number for the index, which is the pair this needs:
            a toolbar slot's identity is its POSITION, so a glyph change updates that button instead
            of replacing it. The default (`keyed={true}`) would hand over the raw value and treat
            `actions()`'s fresh objects as a whole new list on every read. */}
        <For each={visible()} keyed={false}>
          {(item) => control(item, true)}
        </For>
        <Show when={overflows()}>{more(true)}</Show>
      </div>
    </Show>
  );
};
