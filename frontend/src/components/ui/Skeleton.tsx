import type { Component } from 'solid-js';
import { omit, Repeat } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { statGridClass } from './StatCard';

interface SkeletonProps {
  class?: string;
  style?: JSX.CSSProperties;
}

/**
 * Skeleton — a shimmering placeholder block. Compose these into a shape that MATCHES the eventual
 * content (see `SkeletonListItem` / `SkeletonTable` below): a loading state shaped like the real
 * layout reads as "loading", while a centred spinner reads as "nothing here yet".
 */
export const Skeleton: Component<SkeletonProps> = (props) => {
  const rest = omit(props, 'class', 'style');

  return (
    <div
      class={cn(
        'relative overflow-hidden rounded-full bg-black/10',
        // The travelling sheen. Its gradient lives in `.skel-sheen` rather than in `via-white/40`
        // utilities: gradient STOPS are the one utility family the `html.dark` block does not
        // invert, so a white sheen stayed white on the dark canvas — the brightest thing on the
        // screen, sliding.
        'skel-sheen',
        props.class,
      )}
      style={props.style}
      {...rest}
    />
  );
};

/**
 * ── The pure-CSS placeholders ─────────────────────────────────────────────────
 *
 * Everything below paints its grey bars as `background-image` gradients on ONE element rather than
 * building a node per bar. The classes live in `styles/index.css` under "Pure-CSS skeletons", with
 * the reasoning; the short version is that a skeleton's whole job is to be cheaper than the content
 * it stands in for, and a forty-node placeholder for a card grid is not.
 *
 * Measured: a placeholder for a 12,001-node panel is 7 nodes.
 *
 * These are shaped to match the real components they stand in for — `DataTable`'s heading band and
 * row rhythm, `Card`'s padding, a chart plate's height — because a mismatched skeleton produces a
 * layout shift at the moment the content arrives, which is strictly worse than a blank gap.
 *
 * ── `<Repeat>` replaces `Array.from({ length: n }).map(…)` ─────────────────────
 *
 * v2 has a primitive for "render N of these from a count", and the three grids below use it. It is
 * not cosmetic: `Array.from(…).map(…)` builds a plain array at render time, so the JSX holds a
 * FIXED number of children and a later change to `props.count` renders nothing new. Every call site
 * here passes a literal, which is why nobody noticed — but a panel that sizes its placeholder from
 * `pageSize()` is the obvious next call site, and it would have silently kept the first count
 * forever.
 *
 * `Repeat`'s child receives a plain `number` (not an accessor), so the staggered-opacity arithmetic
 * carries over unchanged.
 */

/** A heading: title line + two lines of prose. One node. */
export const SkeletonHeading: Component<{ class?: string }> = (props) => (
  <div class={cn('skel-heading skel-sheen h-[60px] w-full', props.class)} aria-hidden="true" />
);

/**
 * A `DataTable` placeholder: the glass panel, a heading band, then a repeating row rhythm. Two nodes
 * regardless of `rows`, because the rows are a repeating background rather than elements.
 */
export const SkeletonTable: Component<{ rows?: number; class?: string }> = (props) => (
  <div class={cn('glass-panel rounded-3xl overflow-hidden', props.class)} aria-hidden="true">
    {/* Heading band — `bg-white/30`, which the html.dark block inverts. */}
    <div class="h-9 bg-white/30 border-b border-black/5" />
    {/* The row bands are `SkeletonRows`, which `DataTable` also renders on its own while reloading.
        Shared so the two placeholders cannot drift to different heights and produce a jump when a
        first load becomes a reload. */}
    <SkeletonRows rows={props.rows} />
  </div>
);

/**
 * Just the row bands — no panel, no heading, no radius.
 *
 * This is the piece `SkeletonTable` draws INSIDE its panel, factored out because `DataTable` needs it
 * on its own: when a table is reloading, the panel, the toolbar and the pager are already on screen
 * and must stay there, so only the row area is replaced. Nesting a whole `SkeletonTable` there would
 * draw a second glass panel inside the first, with a doubled border and a radius that lines up with
 * nothing.
 *
 * 52px per band, the same rhythm `SkeletonTable` uses, so a table that starts as one placeholder and
 * reloads as the other does not change height between the two.
 */
export const SkeletonRows: Component<{ rows?: number; class?: string }> = (props) => (
  <div
    class={cn('skel-rows skel-sheen', props.class)}
    style={{ height: `${(props.rows ?? 6) * 52}px` }}
    aria-hidden="true"
  />
);

/**
 * A `StatRow` placeholder — one card per stat, at the real card's height.
 *
 * `cols` mirrors `StatRow`'s own prop rather than being derived from `count`, because the two
 * disagree on purpose at some breakpoints: four stats in a 4-column grid is one row on a wide
 * viewport and two rows on a narrow one, and a placeholder that assumes one row is 96px short on a
 * phone.
 */
export const SkeletonStatRow: Component<{ count?: number; cols?: 3 | 4 | 5; class?: string }> = (props) => (
  <div
    /*
     * The SAME grid `StatRow` renders, imported rather than restated. These were two class strings
     * maintained apart and they had already drifted: the four-card skeleton was two-up on a phone
     * while the loaded row was one-up, so the placeholders were replaced by a differently-shaped
     * grid. One function now, and `cols` is the same union as `StatRow`'s so a caller cannot pass a
     * value only one of them understands.
     */
    class={cn(statGridClass(props.cols), props.class)}
    aria-hidden="true"
  >
    <Repeat count={props.count ?? 4}>
      {(i) => (
        <div class="skel-card skel-sheen glass-panel rounded-4xl h-[104px] w-full" style={{ opacity: `${1 - i * 0.06}` }} />
      )}
    </Repeat>
  </div>
);

/** A `ListCard` placeholder: header, then hairline-divided rows. */
export const SkeletonListCard: Component<{ rows?: number; class?: string }> = (props) => (
  <div class={cn('glass-panel rounded-4xl overflow-hidden', props.class)} aria-hidden="true">
    <div class="skel-heading skel-sheen h-[58px] mx-5 mt-4" />
    <div class="skel-rows skel-sheen mt-2" style={{ height: `${(props.rows ?? 5) * 52}px` }} />
  </div>
);

/** A grid of card placeholders. One node per card. */
export const SkeletonCardGrid: Component<{ count?: number; class?: string }> = (props) => (
  <div
    class={cn(
      'grid grid-cols-1 sm:[grid-template-columns:repeat(auto-fill,minmax(280px,1fr))] 2xl:[grid-template-columns:repeat(auto-fill,minmax(360px,1fr))] gap-4',
      props.class,
    )}
    aria-hidden="true"
  >
    <Repeat count={props.count ?? 8}>
      {(i) => (
        <div class="skel-card skel-sheen glass-panel rounded-4xl h-[140px] w-full" style={{ opacity: `${1 - i * 0.06}` }} />
      )}
    </Repeat>
  </div>
);

/**
 * Cards whose body is a chart plate — for chart-bearing panels, where a card grid of short text cards
 * would be the wrong height by several hundred pixels.
 */
export const SkeletonChartGrid: Component<{ count?: number; cols?: 1 | 2; class?: string }> = (props) => (
  <div
    class={cn('grid gap-4', (props.cols ?? 2) === 2 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1', props.class)}
    aria-hidden="true"
  >
    <Repeat count={props.count ?? 4}>
      {(i) => <div class="skel-chart skel-sheen glass-panel rounded-4xl h-[248px]" style={{ opacity: `${1 - i * 0.08}` }} />}
    </Repeat>
  </div>
);

/** A row of: icon + title + subtitle. Mirrors the sidebar/list item shape. */
export const SkeletonListItem: Component<{ class?: string }> = (props) => (
  <div class={cn('flex items-center gap-3 p-2.5 px-3', props.class)} aria-hidden="true">
    <Skeleton class="size-5 rounded-full shrink-0" />
    {/* `rounded-sm`, which is v4's name for the radius v1 got from the BARE utility. v4 gave
        every step in the radius, shadow and blur scales a name and shifted the old ones down
        (the bare name and `-sm` now mean what `-sm` and `-xs` used to); the unnamed spellings
        still resolve, so they survive a port as the only two legacy radii in the project. Same
        value, current name. */}
    <div class="flex-1 min-w-0 space-y-1.5">
      <Skeleton class="h-3.5 w-3/4 rounded-sm" />
      <Skeleton class="h-2.5 w-1/3 rounded-sm" />
    </div>
  </div>
);

/**
 * A stack of list rows with a staggered fade, for a sidebar section.
 *
 * One of the exports with **no call site anywhere on purpose** (see `index.ts`) — the sidebar's nav
 * is static here, so nothing in the template loads a list of rows into a rail. A console whose nav
 * comes from an API needs exactly this.
 */
export const SkeletonList: Component<{ count?: number }> = (props) => (
  <div class="flex flex-col gap-1">
    <Repeat count={props.count ?? 3}>
      {(i) => (
        <div style={{ opacity: `${1 - i * 0.15}` }}>
          <SkeletonListItem />
        </div>
      )}
    </Repeat>
  </div>
);
