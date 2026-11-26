import type { Component } from 'solid-js';
import { Show, onSettled } from 'solid-js';
import { Icon } from './Icon';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';

/**
 * SearchInput — the single search field used across the app (page searches, tab filters,
 * dialog headers).
 *
 * The visual language is a `glass-input rounded-full` pill with a leading search icon and a
 * trailing clear button (shown when there's a value). Only the SIZE differs per usage —
 * shape, colours, focus ring and clear affordance are shared, so search feels identical
 * everywhere.
 *
 *   size="sm"  — compact (toolbars, dialog headers, dropdown filters)
 *   size="md"  — default (most page/tab searches)
 *   size="lg"  — hero search (a full-width search bar); 72px tall below `md`, where it IS the
 *                phone's full-screen search header
 *
 * `ExpandingSearch` wraps this for the phone toolbar, where the field collapses to a circle.
 */

export type SearchInputSize = 'sm' | 'md' | 'lg';

interface SearchInputProps {
  value: string;
  /**
   * Called with the field's VALUE, not the event.
   *
   * Every caller wants the string, and handing over the event made two of them reach for
   * `e.currentTarget.value` — which is `null` by the time a queued microtask reads it if the
   * event has been reused. Under v2 that matters more, not less: a handler that writes a
   * signal and then reads it back gets the pre-flush value, so the less a call site has to
   * unpack, the fewer places that mistake can live.
   */
  onInput: (value: string) => void;
  placeholder?: string;
  size?: SearchInputSize;
  autofocus?: boolean;
  /** Extra classes for the wrapper (e.g. width constraints like max-w-sm). */
  class?: string;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/*
 * Per-size geometry. Text/padding/icon scale together; the pill + glass styling is shared so
 * only the size visibly differs.
 *
 * Two of the three heights are DERIVED from their padding and text, which is right for a field
 * that sits in a row with other things. The phone's two search forms are not: Material fixes them
 * at **56** docked and **72** full-screen (`design/docs/design-language.md` §7), because a field
 * being typed into with a thumb is the screen's subject rather than one item on a line. So `lg` —
 * whose only caller in any app here is `/search`, i.e. the full-screen search destination — takes
 * `max-md:min-h-18` (72px), and `PhoneSearch` below applies the docked 56 to whichever size it
 * wraps.
 *
 * `min-height` rather than more padding, for two reasons: an `<input>` centres its single line of
 * text in its content box on its own, so the height needs no compensating padding change and the
 * absolutely-positioned icons (`top-1/2` of the wrapper) follow for free; and a height that is a
 * number from the platform should read as that number, not as arithmetic over two paddings and a
 * line-height that a `--text-*` retune can move.
 */
const SIZES: Record<
  SearchInputSize,
  { input: string; iconSize: 'sm' | 'md'; iconLeft: string; clearRight: string; clearSize: 'xs' | 'sm' | 'md' }
> = {
  sm: { input: 'pl-9 pr-9 py-2 text-sm', iconSize: 'sm', iconLeft: 'left-3', clearRight: 'right-3', clearSize: 'xs' },
  md: {
    input: 'pl-11 pr-10 py-2.5 text-15',
    iconSize: 'sm',
    iconLeft: 'left-3.5',
    clearRight: 'right-3.5',
    clearSize: 'sm',
  },
  lg: {
    /* `max-md:min-h-18` and nothing above it, deliberately: a second `min-h-*` naming the
       desktop's own derived 60px would be a SECOND declaration of one property at the same
       specificity, and the winner of that pair is whichever Tailwind emitted last rather than
       whichever the class list names last — the trap CLAUDE.md records for two `max-w-*`
       utilities. One declaration, scoped to the width that needs it. */
    input: 'max-md:min-h-18 pl-12 pr-12 py-4 text-lg',
    iconSize: 'md',
    iconLeft: 'left-4',
    clearRight: 'right-4',
    clearSize: 'md',
  },
};

export const SearchInput: Component<SearchInputProps> = (props) => {
  const sz = () => SIZES[props.size || 'md'];

  return (
    // The WRAPPER carries `glass-input` and therefore owns the single focus ring (via its
    // `:focus-within` rule). The inner <input> is fully transparent and borderless: putting
    // `glass-input` on the input itself made its :focus-within ring stack with a
    // `focus:ring-2` utility on the same element, which is what produced the doubled, offset
    // border on /search.
    <div class={cn('relative rounded-full glass-input', props.class)}>
      <Icon
        name="search"
        size={sz().iconSize}
        class={cn('absolute top-1/2 -translate-y-1/2 text-text-muted pointer-events-none', sz().iconLeft)}
      />
      <input
        type="search"
        /*
         * `type="search"` rather than v1's `type="text"`, with the platform's own clear
         * button suppressed in the stylesheet — iOS shows the keyboard's "Search" key for it,
         * and a screen reader announces the field as a search box rather than as a text
         * field. The custom clear button below stays, because WebKit's is unstyleable and
         * would sit on top of it.
         *
         * `autocomplete="off"` because a search box is not a form field to remember, and
         * Safari otherwise offers a dropdown of previous values over the results.
         */
        autocomplete="off"
        class={cn(
          'w-full rounded-full bg-transparent border-none text-text-primary placeholder-text-muted',
          // `outline-hidden` once, not also under `focus:` — see the note in `TextField.tsx`.
          'outline-hidden focus:ring-0',
          // Suppress WebKit's own decorations so only our clear button is drawn.
          '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
          sz().input,
        )}
        placeholder={props.placeholder || tr('ui.searchPlaceholder', 'Search…')}
        value={props.value}
        onInput={(e) => {
          props.onInput(e.currentTarget.value);
        }}
        onKeyDown={(e) => props.onKeyDown?.(e)}
        autofocus={props.autofocus}
      />
      <Show when={props.value}>
        <button
          type="button"
          class={cn(
            'absolute top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary transition-colors',
            sz().clearRight,
          )}
          onClick={() => {
            props.onInput('');
          }}
          /*
           * `tabindex={-1}` on purpose, and it is the one accessibility trade in this file.
           * A keyboard user clears the field by selecting its text, and `type="search"` adds
           * Chromium's and WebKit's native Escape-to-clear on top; putting a stop here would
           * add a Tab between the field and the results it filters, on every search box in
           * the app, for an affordance the keyboard already has. The label is still
           * translated, because a pointer user on a screen reader reaches it.
           */
          tabindex={-1}
          aria-label={tr('ui.clearSearch', 'Clear search')}
        >
          <Icon name="close" size={sz().clearSize} />
        </button>
      </Show>
    </div>
  );
};

/**
 * PhoneSearch — the full-width field a phone screen reveals in place of a toolbar search.
 *
 * ── What it replaces, and why it is not `ExpandingSearch` ─────────────────────
 *
 * On a desktop a list page carries `ExpandingSearch` in its toolbar: an icon that grows into a
 * 190–290px field beside the tab row and the primary action. Below the shell's phone breakpoint
 * that row does not exist any more — the search and the primary action have moved into the shell's
 * own top bar — so tapping the bar's magnifier reveals this instead, as the FIRST element of
 * `<main>`, at the full width of the content column.
 *
 * Full width is the point rather than a detail. A phone field is being typed into with a thumb
 * while the keyboard covers half the screen: it gets the whole column, on its own line, above the
 * list it filters. The 190px form exists only because a desktop toolbar has four things on one
 * line, and this one has one thing on one line.
 *
 * ── Focus is explicit, not `autofocus` ───────────────────────────────────────
 *
 * `autofocus` is honoured on the document's first parse; this element is inserted on a tap, long
 * after that, and Chromium's handling of the attribute on a dynamically inserted node is not
 * something to rely on for the one behaviour that makes the control usable (reveal the field →
 * raise the keyboard). `onSettled` runs after the first stable render, which is when the input
 * exists.
 *
 * `preventScroll` because the field sits at the top of the page and the browser would otherwise
 * "reveal" it by scrolling — on a screen whose bar is not pinned, that moves the bar off-screen at
 * the moment the reader tapped something in it.
 *
 * ── 56px and a 17px label, reached through the child ─────────────────────────
 *
 * This is Material's **docked** search bar — 56dp, against the 72 of the full-screen form on
 * `/search` (`design/docs/design-language.md` §7) — and 17px is the figure every phone-sized label
 * in this app already uses: the bar title, the menu row, the inset list. `md`'s 15px was the
 * desktop's, inherited because this control was born as a full-width `SearchInput` and never
 * given its own numbers.
 *
 * The two `[&_input]:` variants are the argument the `querySelector` above already makes, in CSS:
 * a fourth public `size` on a primitive with a dozen call sites is a bigger commitment than two
 * descendant selectors from the one component in this file that wraps it. What makes them safe
 * rather than merely short is specificity — `.[&_input]:text-17 input` is (0,1,1) against
 * `SIZES.md`'s own (0,1,0) `.text-15`, so the override wins on WEIGHT and not on Tailwind's
 * emission order; the pair above in `lg` had to avoid exactly that coin-flip.
 *
 * `min-h-14` on the input, not on this wrapper: the input is the wrapper's only in-flow child, so
 * the wrapper grows to match, whereas the reverse leaves a 56px pill holding a 42px field with its
 * text 7px above the icons that are centred on the box.
 */
export const PhoneSearch: Component<{
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  class?: string;
}> = (props) => {
  let host: HTMLDivElement | undefined;

  onSettled(() => {
    /* Into the child, rather than an `inputRef` prop on `SearchInput`: the input is that
       component's private business, and one `querySelector` here is a smaller commitment than a
       ref hole in a primitive with a dozen call sites. */
    host?.querySelector('input')?.focus({ preventScroll: true });
  });

  return (
    <div ref={host} class={props.class}>
      <SearchInput
        value={props.value}
        onInput={props.onInput}
        placeholder={props.placeholder}
        size="md"
        class="w-full [&_input]:min-h-14 [&_input]:text-17"
      />
    </div>
  );
};
