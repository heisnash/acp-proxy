import type { Component } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

export interface FormActionsProps {
  children: JSX.Element;
  /**
   * Where the row sits on a DESKTOP. `'end'` (the default) is the confirm case: the button
   * shrinks into the card's bottom-right corner, which is where a reader who has just filled
   * the fields is looking.
   *
   * `'start'` is for a card whose action is not a confirmation of the fields above it — a
   * destructive action, or a pair of independent operations. Those read as belonging to the
   * card's TEXT, so they stay under it on the left.
   */
  align?: 'end' | 'start';
  class?: string;
}

/**
 * FormActions — a card form's footer, in the two shapes a form footer has.
 *
 * This file is CSS only, and it is the clearest example of what the migration's second rule
 * buys: there is no JavaScript here to re-derive, so v2's copy differs from v1's by an import
 * path. A component whose entire behaviour is a class list cannot break on a framework
 * upgrade — which is the argument for pushing mechanism into CSS wherever it will go.
 *
 * ── One declaration, two presentations ────────────────────────────────────────
 *
 * The caller writes its buttons once, at whatever size the desktop wants, and this decides
 * the shape:
 *
 *   below `sm`   one action per row, each filling the card's content width at 44px — the
 *                platform form footer. A phone reader's thumb is at the bottom of the screen
 *                and the card's width is the biggest target available, so a 32px pill
 *                floating at the right edge is both the hardest thing to hit on the card and
 *                the easiest to miss.
 *   from `sm`    a right-aligned row of natural-size buttons in the card's bottom-right
 *                corner. Unchanged from what every card here already shipped, which is the
 *                point: this component was introduced to fix the phone without touching a
 *                desktop whose appearance is frozen in both consoles.
 *
 * ── Why `*:` rather than a size prop ──────────────────────────────────────────
 *
 * The two presentations differ in SIZE as well as width, and a `size` prop would have to come
 * from a media-query signal — which this repo avoids when the tree is identical at both widths
 * (see `lib/useMediaQuery.ts`). The variants below reach the children from here, so the caller
 * keeps `size="sm"` and no page branches on width.
 *
 * The overrides are `w-full`, `h-11` and `text-sm`. Height rather than padding, because
 * `Button`'s sizes are expressed as `py-*` and a phone needs a floor, not more padding: `sm`
 * is 32px and `md` is 40px, so neither reaches 44 on its own. Do NOT reach for `.touch-44`
 * here — that grows an invisible region around a small box, which is right for a toolbar glyph
 * and wrong for the one control a form exists to press. Here the button should BE big.
 *
 * **`[&_button]`, a DESCENDANT, not `*:` — for two independent reasons.** A destructive action
 * that can be denied is wrapped in a `<span title="why">`, because a disabled button fires no
 * hover events and so cannot carry its own tooltip; `*:` would style the span and leave the
 * button 32px inside a full-width wrapper. And a descendant selector is (0,1,1) against a
 * utility's (0,1,0), so it wins on SPECIFICITY rather than on source order — `*:` resolves to
 * `:is(.cls > *)`, which ties with `Button`'s own `text-xs`/`px-3` and is decided by which the
 * sheet emits last. A tie that Tailwind's sort order happens to win today is not something to
 * build a form footer on.
 *
 * `*:w-full` stays for the wrapper itself. A `<span>` here is a flex ITEM, so it is blockified
 * and a width applies to it — which is what lets the button inside fill the row.
 *
 * ── Order matters below `sm` ──────────────────────────────────────────────────
 *
 * Pass the primary action LAST. Stacked, the last child is the lowest on screen and therefore
 * the closest to the thumb; on a desktop the same order reads left-to-right as "cancel, then
 * confirm". One markup order is correct for both, so there is nothing to branch on — but it
 * does mean a card that lists its confirm button first will put it in the wrong place on a
 * phone, silently.
 */
export const FormActions: Component<FormActionsProps> = (props) => (
  <div
    class={cn(
      'flex flex-col gap-2',
      'max-sm:[&_button]:w-full max-sm:[&_button]:h-11 max-sm:[&_button]:text-sm',
      'max-sm:*:w-full',
      props.align === 'start'
        ? 'sm:flex-row sm:flex-wrap sm:justify-start sm:items-center'
        : 'sm:flex-row sm:flex-wrap sm:justify-end sm:items-center',
      props.class,
    )}
  >
    {props.children}
  </div>
);
