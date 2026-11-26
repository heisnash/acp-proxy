import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Card } from './Card';
import { Icon } from './Icon';
import { IconHolder } from './IconHolder';
import { SectionLabel } from './PageHeading';
import { cn } from '@/lib/utils';

export interface EntityMeta {
  label: string;
  value: JSX.Element;
  /** Render the value as monospace — for ids, hashes and versions. */
  mono?: boolean;
}

/**
 * EntityCard — the card shape for one rich object in a grid of them.
 *
 * ── When a card beats a table ─────────────────────────────────────────────────
 *
 * Use this for a handful of objects whose useful fields are HETEROGENEOUS — an application with a
 * masked client id, an agent with a charter sentence, a connection with a freshness stamp. A table
 * forces those into columns that are empty for half the rows.
 *
 * Use `DataTable` for the opposite case: many rows of the same few fields, read by scanning one
 * column at a time. Both prototypes learned this the expensive way — their screens were originally
 * all tables.
 *
 * ── The `mt-auto` block ──────────────────────────────────────────────────────
 *
 * Everything from the meta rows down is pinned to the card's bottom, so a row of cards keeps its
 * meta rows on a shared baseline even when one card's subtitle wraps to a second line. The WRAPPER
 * owns `mt-auto` rather than the meta block, because `children` renders after the meta rows and
 * would otherwise be what got pushed down.
 */
export const EntityCard: Component<{
  icon: string;
  title: string;
  subtitle?: string;
  /** Rendered top-right, usually a status `Badge`. */
  status?: JSX.Element;
  meta?: EntityMeta[];
  tone?: 'primary' | 'neutral' | 'success' | 'warning' | 'error' | 'info';
  onClick?: () => void;
  /** Extra content below the meta rows. */
  children?: JSX.Element;
  class?: string;
}> = (props) => (
  <Card
    class={cn(
      'flex flex-col gap-4 h-full',
      props.onClick && 'cursor-pointer hover:shadow-md transition-shadow',
      props.class,
    )}
    onClick={props.onClick}
  >
    <div class="flex items-start justify-between gap-3">
      <IconHolder icon={props.icon} size="lg" tone={props.tone ?? 'primary'} />
      {/* No `Show` around the status slot. `props.status` is `undefined` when absent and Solid
          renders nothing for it, so the guard only added a second reactive scope around a value
          that already handles the empty case — `Show` earns its place where a WRAPPER element
          would otherwise render empty (see `children` below, which has none either, for the same
          reason `justify-between` needs no filler). */}
      {props.status}
    </div>

    <div class="min-w-0">
      <h3 class="text-base font-bold text-text-primary truncate">{props.title}</h3>
      <Show when={props.subtitle}>
        {(subtitle) => <p class="text-sm text-text-muted mt-0.5 line-clamp-2">{subtitle()}</p>}
      </Show>
    </div>

    <div class="mt-auto flex flex-col gap-3">
      {/* The guard is on `length`, not on `meta` — an empty array is truthy, and it would draw the
          `border-t` hairline above nothing. */}
      <Show when={props.meta?.length}>
        <div class="pt-3 border-t border-black/5 flex flex-col gap-2">
          {/* `keyed={false}`: a card's meta rows are fixed slots whose VALUES move (a freshness
              stamp, a request count), so the position owns the DOM and only the text updates.
              Keyed, a parent that rebuilds its meta array — which every page does, because
              `value` is JSX and cannot be memoised per row — would remount every row on each
              refresh. */}
          <For each={props.meta} keyed={false}>
            {(m) => (
              <div class="flex items-center justify-between gap-3">
                <SectionLabel>{m().label}</SectionLabel>
                <div
                  class={cn(
                    'text-sm text-text-primary min-w-0 truncate text-right',
                    m().mono ? 'font-mono text-xs' : 'font-medium',
                  )}
                >
                  {m().value}
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>

      {props.children}
    </div>
  </Card>
);

/**
 * AddCard — the dashed "add another" tile that closes a card grid.
 *
 * Giving the create action a slot IN the grid means the empty state and the populated state are the
 * same layout, so a grid holding one item does not look broken and a grid holding none still shows
 * the way forward. The alternative — a button above the grid plus a separate `EmptyState` — is two
 * layouts to keep in agreement and one more thing to forget.
 *
 * It has nine render sites. Worth saying because an early version of the no-call-site list in
 * `index.ts` named this file's second export as dead code: the list is a measurement, and it has
 * been wrong three times.
 */
export const AddCard: Component<{ label: string; onClick: () => void }> = (props) => (
  <button
    type="button"
    onClick={props.onClick}
    class={cn(
      'flex flex-col items-center justify-center gap-3 min-h-[180px] w-full',
      'rounded-3xl border-2 border-dashed border-black/10 hover:border-primary/40',
      'bg-white/20 hover:bg-white/40 transition-colors group',
    )}
  >
    <span class="size-12 rounded-full bg-primary/10 text-primary flex items-center justify-center group-hover:scale-105 transition-transform">
      <Icon name="add" />
    </span>
    <span class="text-sm font-medium text-text-secondary">{props.label}</span>
  </button>
);
