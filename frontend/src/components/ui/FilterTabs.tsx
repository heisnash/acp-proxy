import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { cn } from '@/lib/utils';

/**
 * FilterTabs — the one tab row that is NOT the segmented control.
 *
 * `SegmentedTabs` is the default for everything that switches a VIEW: one sliding indicator
 * inside a shared track, selection in pure CSS. These pills NARROW one view instead, and the
 * visual difference carries that meaning — unenclosed, no track, no travelling indicator, so
 * they read as a set of independent toggles rather than as one control with a position.
 *
 * Two components used to live beside this one and both are gone; the reasoning is kept here
 * because it is the rule this template applies to unused exports:
 *
 *   `Tabs`      a pill row with a track but no sliding indicator. No call site in any of the
 *               three projects, and it looked from the barrel like the obvious import for a
 *               page's tab row — so picking it would have silently reintroduced the jump-cut
 *               selection `SegmentedTabs` exists to remove. `SegmentedTabs variant="glass"` is
 *               what it was trying to be.
 *   `PillTabs`  a compact segmented control with its own sliding indicator, measured in JS. Its
 *               whole reason to exist was the `iconOnly` / `height` API for toolbar view
 *               switches; `SegmentedTabs` grew `iconOnly`, at which point this was a second
 *               implementation of one control's mechanics — two indicators with different code
 *               on the same toolbar.
 *
 * An unused component that merely lacks a call site is an OPTION; one that reimplements
 * something already here is a trap, because whoever reaches for it gets subtly different
 * mechanics and nothing warns them. That distinction is why this file holds two tab rows'
 * epitaphs and `index.ts` holds a list of eight exports that are deliberately uncalled.
 */

export interface FilterTab {
  id: string;
  label: string;
  /** Optional count shown beside the label. */
  count?: number;
}

export interface FilterTabsProps {
  tabs: FilterTab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  class?: string;
}

/**
 * FilterTabs — the "All / Unread / …" row used to narrow a list.
 *
 * It replaces three hand-written copies (Notifications, Search) that had drifted apart on the
 * count badge.
 *
 * ── `keyed={false}`, which is the v2 decision in this file ─────────────────────
 *
 * Solid 2's `For` defaults to `keyed`, so the child callback gets the RAW row and the list is
 * reconciled by identity — the same shape v1's `For` had. `keyed={false}` is the old `Index`:
 * the callback gets an accessor and the DOM node for a position is kept while its value
 * changes.
 *
 * That is the right mode here, and it is a real fix rather than a stylistic one. These tabs
 * carry live counts, and a parent that recomputes its tab array (`tabs={[{ id: 'all', count:
 * total() }, …]}`) hands over five new objects on every count change. Keyed, that unmounts and
 * remounts all five pills: the focus ring on the pill the reader just clicked is lost, any
 * transition restarts, and on a wrapped row the layout reflows. Unkeyed, five text nodes
 * update. The list is a fixed set of filters addressed by position, which is exactly what
 * `keyed={false}` is for — reach for it whenever the rows are stable and their CONTENTS are
 * what moves.
 *
 * Note the index is a plain `number` in this mode, not an accessor. Nothing here uses it, but
 * that asymmetry is the thing to remember: the two arguments swap reactivity together.
 */
export const FilterTabs: Component<FilterTabsProps> = (props) => (
  <div class={cn('flex items-center gap-2 flex-wrap', props.class)}>
    <For each={props.tabs} keyed={false}>
      {(tab) => {
        const isActive = () => props.activeTab === tab().id;
        return (
          <button
            type="button"
            class={cn(
              'px-4 py-2 rounded-full text-sm font-medium transition-colors inline-flex items-center gap-2',
              // The container wraps between pills; a pill must not wrap inside itself. Without
              // this a two-word filter label splits and the row grows a second line of ragged
              // pill heights.
              'shrink-0 whitespace-nowrap',
              // 36px pills, below the 44 minimum. The BOX grows below `sm` rather than the hit
              // area: this row is `flex-wrap`, so an invisible 44px region on a 36px pill would
              // reach 4px into the pills on the NEXT line and hand their taps to this one. That
              // is the pager's overlap defect in a wrapped row — and `.touch-44` lands on this
              // component's wrapper anyway, where it grows a region that hits a `div`.
              'max-sm:min-h-11',
              isActive() ? 'bg-primary/10 text-primary' : 'text-text-secondary hover:bg-white/40',
            )}
            onClick={() => props.onTabChange(tab().id)}
            /*
             * `'true'`/`'false'` STRINGS. v2 narrowed every enumerated ARIA attribute to its
             * literal values, so v1's `aria-pressed={isActive()}` is a compile error here — the
             * same change that caught `Toggle`'s `aria-checked`. Worth spelling out once per
             * pattern rather than per file: a boolean `false` on an ARIA attribute usually
             * REMOVES it, and a toggle button with no `aria-pressed` announces as a plain
             * button, so the reader is told nothing about which filter is on. The types are
             * pointing at a real defect, not asking for a cast.
             */
            aria-pressed={isActive() ? 'true' : 'false'}
          >
            <span class="capitalize">{tab().label}</span>
            <Show when={tab().count !== undefined}>
              <span class={cn('text-2xs font-bold tabular-nums', isActive() ? 'text-primary/70' : 'text-text-muted')}>
                {tab().count}
              </span>
            </Show>
          </button>
        );
      }}
    </For>
  </div>
);
