import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { Card } from './Card';
import { Icon } from './Icon';
import { cn } from '@/lib/utils';

export interface StatItem {
  label: string;
  /** Pre-formatted — the caller owns locale formatting, not this component. */
  value: string;
  icon: string;
  /** Signed percentage, rendered with an arrow and a colour. */
  delta?: number;
  /** Free-form note under the value, instead of or beside a delta. */
  note?: string;
  /**
   * Invert the colour meaning, for a metric where DOWN is good — latency, cost, error rate.
   * Without this a 12% drop in p95 renders red, which is exactly backwards and the kind of thing
   * nobody notices until a review.
   */
  invertDelta?: boolean;
  tone?: 'primary' | 'success' | 'warning' | 'error';
}

/**
 * StatCard — the compact metric tile: label + icon on one line, then the number.
 *
 * The icon sits TOP-RIGHT rather than left of the value, and that is the whole design decision in
 * this component. With a leading icon the numbers start at different x positions whenever the
 * labels differ in length, so a row of four cards has four differently-indented figures and the
 * row stops reading as a set.
 *
 * It is also the subtle case in the no-call-site list: this runs on nearly every page, but only
 * ever through `StatRow` below it. Grepping for `<StatCard` outside this file finds nothing, which
 * is why `index.ts` records it explicitly.
 */
export const StatCard: Component<{ stat: StatItem }> = (props) => {
  const s = () => props.stat;

  /**
   * TWO independent questions, and conflating them was a live bug.
   *
   *   `rose`  which way did it MOVE — the arrow
   *   `good`  is that movement WELCOME — the colour
   *
   * Both used to come from `good`, so an inverted metric drew an arrow pointing the opposite way
   * to the number beside it. Visible on four cards across the two prototypes before this was
   * fixed: lakehouse's "SLA breach rate ↗ −2.4%" and "Avg resolution ↗ −4.1%", its "Repeat repair
   * rate ↘ +1.2%", and idaas' "Denied requests ↗ −12.4%".
   *
   * An arrow that disagrees with the figure it sits next to is not a styling choice, which is why
   * this was corrected in the prototypes despite their frozen look.
   */
  const rose = () => (s().delta ?? 0) > 0;
  const good = () => {
    const d = s().delta;
    if (d === undefined) return true;
    return s().invertDelta ? d < 0 : d > 0;
  };
  return (
    <Card class="flex flex-col gap-2">
      <div class="flex items-start justify-between gap-3">
        <p class="text-sm font-medium text-text-secondary leading-snug">{s().label}</p>
        <Icon name={s().icon} size="sm" class="text-text-muted shrink-0 mt-0.5" />
      </div>
      <p class="text-3xl font-bold text-text-primary tracking-tight">{s().value}</p>
      <Show when={s().delta !== undefined || s().note}>
        <div class="flex items-center gap-1.5">
          <Show when={s().delta !== undefined}>
            <Icon
              name={rose() ? 'trending_up' : 'trending_down'}
              size="sm"
              class={good() ? 'text-green-600' : 'text-red-600'}
            />
            <span class={cn('text-xs font-semibold tabular-nums', good() ? 'text-green-600' : 'text-red-600')}>
              {rose() ? '+' : ''}
              {s().delta}%
            </span>
          </Show>
          <Show when={s().note}>{(note) => <span class="text-xs text-text-muted truncate">{note()}</span>}</Show>
        </div>
      </Show>
    </Card>
  );
};

/**
 * The grid a row of stats sits on — exported because the SKELETON has to use the same one.
 *
 * They were two independent class strings and they disagreed on a phone: the skeleton for four
 * cards was already `grid-cols-2` while the loaded row was `grid-cols-1`, so the placeholders
 * arrived two-up and the data snapped to one-up underneath the reader. A loading state that
 * changes the layout it is standing in for is worse than no loading state.
 *
 * **Two-up from the smallest width**, which is the other half of that fix. One stat per row spends
 * ~130px of card on three words and a number: four of them filled a 393px screen before any
 * content, and the page's actual subject started below the fold. Two-up halves it and still leaves
 * 176px per card, which fits every label in either console.
 *
 * The breakpoints above `sm` are per column count rather than derived, because five cards want an
 * intermediate 3-up step that four do not: `sm:grid-cols-2` then straight to `xl:grid-cols-5`
 * leaves a 1024px viewport showing two full cards and half of a third.
 *
 * It stays a FUNCTION returning a string rather than a component with a `cols` prop, because the
 * skeleton needs the class without the cards. That also keeps every class name literal in the
 * source where Tailwind's scanner can read it — a `` `sm:grid-cols-${cols}` `` here would compile
 * to a class the sheet never emits, and the grid would silently stay one-up.
 */
export const statGridClass = (cols?: 3 | 4 | 5): string =>
  cn(
    'grid gap-4 grid-cols-2',
    cols === 3 ? 'sm:grid-cols-3' : cols === 5 ? 'lg:grid-cols-3 xl:grid-cols-5' : 'sm:grid-cols-2 xl:grid-cols-4',
  );

/**
 * StatRow — a row of `StatCard`s that reflows from `cols`-up to 2-up.
 *
 * `keyed={false}`, which is the v2 change here. A dashboard rebuilds its stat array whenever any
 * figure moves — the aggregates arrive in one response and the page maps them — so under v2's
 * default keyed `For` all four cards unmount and remount on every refresh: the cards flash, and
 * anything mid-transition inside them restarts. Unkeyed, the position owns the DOM and only the
 * numbers change, which is what a metric tile is.
 *
 * `stat={s()}` reads the accessor in JSX prop position, and Solid compiles props to getters — so
 * the prop stays reactive and `StatCard`'s own `s()` accessor keeps working unchanged.
 */
export const StatRow: Component<{ stats: StatItem[]; cols?: 3 | 4 | 5 }> = (props) => (
  <div class={statGridClass(props.cols)}>
    <For each={props.stats} keyed={false}>
      {(s) => <StatCard stat={s()} />}
    </For>
  </div>
);
