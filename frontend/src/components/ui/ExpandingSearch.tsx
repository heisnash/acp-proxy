import type { Component } from 'solid-js';
import { Show, createSignal } from 'solid-js';
import { cn } from '@/lib/utils';
import { createMediaQuery } from '@/lib/useMediaQuery';
import { Icon } from './Icon';
import { tr } from '@/lib/translate';

export type ExpandingSearchSize = 'sm' | 'md';

interface ExpandingSearchProps {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  /** Fired on Enter. Omit when the value already filters live. */
  onSubmit?: (value: string) => void;
  /** Expanded width. Defaults to a responsive 160/220/280px. */
  widthClass?: string;
  /**
   * Control height. `sm` (36px) suits a dense header; `md` (44px) matches the standard button
   * height, so the field can share a toolbar row with buttons without looking undersized.
   */
  size?: ExpandingSearchSize;
  /**
   * Start expanded and stay that way from `sm` up, collapsing to an icon only on a phone.
   *
   * Prefer this on a PAGE toolbar: a persistent field balances the row, and it advertises that
   * the collection is searchable at all. Collapse-by-default belongs in a dense header, where a
   * permanently-open field would crowd the other chrome — on a page toolbar it just hides a
   * primary affordance behind a click for no gain.
   */
  persistent?: boolean;
  class?: string;
}

// Collapsed width equals the height, so the resting state is a perfect circle.
const SIZES: Record<ExpandingSearchSize, { box: string; collapsed: string }> = {
  sm: { box: 'h-9', collapsed: 'w-9' },
  md: { box: 'h-11', collapsed: 'w-11' },
};

/**
 * ExpandingSearch — an icon button that grows into a search field in place.
 *
 * Keeps a toolbar quiet until someone reaches for search: collapsed it is a plain circular icon
 * button sized to match its neighbours (see `size`); clicking it expands the pill in place and
 * focuses the input.
 *
 * Several details here are load-bearing, each of which was a bug first:
 *
 * · The input is ALWAYS in the DOM — only width and opacity animate. Mounting it on expand would
 *   restart the element and lose focus mid-transition. While collapsed it carries `tabindex={-1}`
 *   and `aria-hidden`, so an invisible field is never focusable.
 * · Focus is set SYNCHRONOUSLY, not in a `requestAnimationFrame`. rAF is throttled in a
 *   backgrounded tab, where the deferred version silently never focuses — and this repo verifies
 *   through a CDP tab that reports `visibilityState: "hidden"`, so that is the normal case here,
 *   not an edge one.
 * · Both buttons call `preventDefault()` on mousedown. Otherwise the click hands focus to the
 *   BUTTON after the input was focused, blurring it and re-collapsing the field — it would flash
 *   open and shut. Keyboard activation is unaffected.
 * · Styling is written as utilities rather than reusing `glass-input`: that class sets its own
 *   `transition` SHORTHAND, which resets `transition-property` and leaves the width jumping
 *   instead of animating. Same mechanism as the `.text-text-*` colour crossfade that breaks
 *   `TextField`'s label — a shorthand written in the stylesheet beats a utility on the element.
 *
 * ── What v2 changes here: almost nothing, and that is the point ───────────────
 *
 * No lifecycle, no effect, no store — two signals, a media query and a pile of class arithmetic.
 * The port is three attribute values (`aria-expanded`, `aria-hidden`, `tabindex`) and an import
 * path. Worth noticing while migrating: the files that cost real thought are the ones with an
 * effect or a `For` in them, and a component like this can be moved almost mechanically once the
 * ARIA rule below is known.
 */
export const ExpandingSearch: Component<ExpandingSearchProps> = (props) => {
  const [expanded, setExpanded] = createSignal(false);
  // Persistent mode only: set when the user taps the close button on a phone.
  const [collapsedByUser, setCollapsedByUser] = createSignal(false);
  let inputRef: HTMLInputElement | undefined;

  const sz = () => SIZES[props.size ?? 'sm'];

  /*
   * `persistent` applies from `sm` UP, and below it this behaves like the ordinary collapsible
   * control.
   *
   * It used to be persistent at every width, with CSS shrinking the wrapper to a circle on a phone
   * and making the input inert — and that produced a DEAD ICON: `open()` was already true, so
   * tapping it called `expand()`, which set two signals that changed nothing, while the width
   * classes and the inert input stayed pinned by their `max-sm:`/`sm:` prefixes. Reported from
   * `/workspace/files`: "clicking the search icon does nothing".
   *
   * CSS cannot fix that, which is why there is a media query here after all: whether the control
   * is open is STATE, and in persistent mode the phone and the desktop disagree about what that
   * state starts as. The breakpoint matches the `sm:` classes below — keep them in step.
   */
  const wide = createMediaQuery('(min-width: 640px)');
  const asPersistent = () => !!props.persistent && wide();

  /** Whether the field is showing as a field. */
  const open = () => (asPersistent() ? !collapsedByUser() : expanded());

  const expand = () => {
    setExpanded(true);
    setCollapsedByUser(false);
    inputRef?.focus();
  };

  const collapse = () => {
    setExpanded(false);
    setCollapsedByUser(true);
    props.onInput('');
    inputRef?.blur();
  };

  // Trailing button: clear the text first, and only collapse once it is empty — the standard
  // two-step, so one stray click cannot discard a typed query.
  const onTrailingClick = () => {
    if (props.value) {
      props.onInput('');
      inputRef?.focus();
      return;
    }
    collapse();
  };

  return (
    <div
      class={cn(
        'relative flex items-center rounded-full border transition-all duration-300 ease-out',
        sz().box,
        open()
          ? cn(
              props.widthClass ?? 'w-[160px] sm:w-[220px] lg:w-[280px]',
              // Persistent: an icon on a phone, a field from sm up. The glass fill is also gated
              // on `sm`, so the collapsed phone state stays a plain transparent icon button.
              asPersistent() && cn(sz().collapsed, 'sm:w-auto'),
              // `search-glass` rather than `sm:bg-white/70 sm:border-white/80 …`.
              //
              // The `html.dark` block inverts Tailwind's white/black alpha utilities, but only
              // their UNPREFIXED forms — it lists `.bg-white\/70`, not `.sm\:bg-white\/70`. So the
              // persistent variant kept a 70%-white fill on the dark canvas with near-white text
              // on top of it: measured as `rgba(255,255,255,0.7)` behind `rgb(233,233,233)`, i.e.
              // unreadable. It only affected `persistent`, because that is the only branch whose
              // fill is responsive.
              //
              // `search-glass` unconditionally, and `search-glass-sm` for the persistent variant —
              // NOT `sm:search-glass`. Tailwind's `sm:` prefix only works on utilities Tailwind
              // generates; it cannot wrap a hand-written class, so `sm:search-glass` compiled to
              // nothing at all (verified: zero occurrences in the emitted CSS) and the field lost
              // its surface entirely at every width. The breakpoint therefore lives inside the
              // stylesheet, where it can also carry the dark-mode counterpart the prefixed
              // utilities were missing.
              asPersistent() ? 'bg-transparent border-transparent search-glass-sm' : 'search-glass',
              'focus-within:border-[rgba(var(--primary-rgb),0.35)] focus-within:shadow-[0_0_0_3px_rgba(var(--primary-rgb),0.12)]',
            )
          : cn(sz().collapsed, 'bg-transparent border-transparent'),
        props.class,
      )}
    >
      {/* Leading icon: the expand BUTTON while collapsed, inert decoration once expanded so a
          click inside the open field cannot re-trigger it. */}
      <button
        type="button"
        class={cn(
          'absolute left-0 top-0 aspect-square rounded-full flex items-center justify-center text-text-muted transition-colors',
          sz().box,
          open() ? 'sm:pointer-events-none' : 'hover:bg-white/40 hover:text-text-primary',
          /*
             `touch-44` while COLLAPSED — the state in which this button is the whole control.
             Skipped while expanded, where it is inert decoration and the extra area would sit
             inside the field. The utility's own note explains why it goes on the button and not on
             the wrapper: a grown region over a wrapper hits a `div` and does nothing.
          */
          !open() && 'touch-44',
        )}
        onMouseDown={(e) => e.preventDefault()}
        onClick={expand}
        tabindex={open() ? -1 : 0}
        aria-label={tr('ui.search', 'Search')}
        /* A STRING. v2 types the enumerated ARIA attributes as `'true' | 'false'` and rejects a
           boolean, which is worth more than it first appears: a `false` boolean tends to REMOVE
           the attribute, so the collapsed state announced as a plain button with no hint that a
           field is behind it. The compiler now refuses the shape that loses the announcement. */
        aria-expanded={open() ? 'true' : 'false'}
        title={tr('ui.search', 'Search')}
      >
        <Icon name="search" size="md" />
      </button>

      <input
        ref={inputRef}
        type="text"
        class={cn(
          'w-full bg-transparent border-none outline-hidden rounded-full',
          sz().box,
          props.size === 'md' ? 'pl-11 pr-11' : 'pl-9 pr-9',
          'text-sm text-text-primary placeholder-text-muted',
          'focus:outline-hidden focus:ring-0 transition-opacity duration-200',
          open() ? 'opacity-100' : 'opacity-0 pointer-events-none',
          /*
             …and while collapsed it has NO WIDTH and NO PADDING, which is not belt-and-braces on
             top of `opacity-0`.

             `w-full` plus `pl-11 pr-11` and `box-sizing: border-box` floors the used width at the
             padding: 88px inside a 44px wrapper, which the wrapper does not clip. Measured on
             `/collection` at iPhone width — the invisible input stuck 44px out of its circle and
             gave the PAGE 89px of horizontal scroll. The same arithmetic applies at `sm` (72px
             inside 36), so every collapsed `ExpandingSearch` was doing this wherever nothing else
             happened to clip it.

             `overflow-hidden` on the wrapper would also fix it and would clip the button's
             touch-target pseudo, trading a visible bug for an invisible one.
          */
          !open() && 'w-0 px-0',
          // Persistent at `sm` and up: the input is behind the icon on a phone in that mode…
          // except a phone is no longer in that mode. Kept width-scoped anyway, so the class
          // cannot outlive the branch that needs it.
          asPersistent() && 'max-sm:opacity-0 max-sm:pointer-events-none',
        )}
        placeholder={props.placeholder ?? tr('ui.searchPlaceholder', 'Search…')}
        value={props.value}
        tabindex={open() ? 0 : -1}
        /* `'true'` or ABSENT, rather than `'true'`/`'false'`. `aria-hidden="false"` is a valid
           value with a subtly different meaning ("explicitly not hidden"), and the platform
           advice is to omit the attribute instead; the ternary makes that explicit where v1's
           `aria-hidden={!open()}` relied on the boolean-to-absent coercion doing it silently. */
        aria-hidden={!open() ? 'true' : undefined}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') props.onSubmit?.(props.value);
          if (e.key === 'Escape') collapse();
        }}
        // Collapse on blur only when empty: clicking away from a typed query should leave it in
        // place, not silently throw the text away.
        onBlur={() => {
          if (!props.value) setExpanded(false);
        }}
      />

      {/* Persistent: a CLEAR button, only once there is something to clear — the field is always
          there, so there is nothing to collapse. Collapsible (including persistent on a phone):
          the standard two-step, clear then collapse. */}
      <Show when={asPersistent() ? !!props.value : open()}>
        <button
          type="button"
          class={cn(
            'absolute right-0 top-0 aspect-square rounded-full flex items-center justify-center text-text-muted hover:text-text-primary transition-colors',
            sz().box,
          )}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onTrailingClick}
          aria-label={props.value ? tr('ui.clearSearch', 'Clear search') : tr('ui.closeSearch', 'Close search')}
        >
          <Icon name="close" size="sm" />
        </button>
      </Show>
    </div>
  );
};
