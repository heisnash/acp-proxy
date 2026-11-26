import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Card } from './Card';
import { IconHolder } from './IconHolder';
import { cn } from '@/lib/utils';

/**
 * ListRow — a borderless row: icon circle, title, detail, trailing slot.
 *
 * For homogeneous rows where a card each would be far too heavy — activity feeds, event streams,
 * scheduled reports. Between this and `EntityCard` the dividing line is whether the reader scans
 * DOWN one field (a row) or reads each object whole (a card).
 *
 * Not a `DataTable` either: these rows have no columns to align, so a table's heading band would
 * label nothing.
 *
 * ── It is a `<div>` with an `onClick`, and that is a known gap ─────────────────
 *
 * A clickable row here takes no keyboard focus and announces as nothing. It is left as v1 had it
 * for one reason: the row's TRAILING slot regularly holds a real control (a button, a badge with
 * its own menu), and nesting interactive content inside a `<button>` is invalid and breaks the
 * inner control's activation. The fix is per call site rather than here — either the row's title
 * is a link (`<A>`), or the row is presentational and the action lives in `trailing`. Do not
 * "improve" this by wrapping the whole row in a button.
 */
export const ListRow: Component<{
  icon: string;
  tone?: 'primary' | 'neutral' | 'success' | 'warning' | 'error' | 'info';
  title: JSX.Element;
  detail?: JSX.Element;
  trailing?: JSX.Element;
  onClick?: () => void;
}> = (props) => (
  <div
    class={cn(
      'flex items-start gap-3 px-5 py-3.5 transition-colors',
      props.onClick && 'hover:bg-white/40 cursor-pointer',
    )}
    onClick={props.onClick}
  >
    <IconHolder icon={props.icon} size="sm" tone={props.tone ?? 'primary'} />
    <div class="flex-1 min-w-0">
      <p class="text-sm font-medium text-text-primary truncate">{props.title}</p>
      <Show when={props.detail}>
        {(detail) => <p class="text-xs text-text-muted mt-0.5 truncate">{detail()}</p>}
      </Show>
    </div>
    <Show when={props.trailing}>{(trailing) => <div class="shrink-0 text-right">{trailing()}</div>}</Show>
  </div>
);

/**
 * ListCard — wraps `ListRow`s in a glass card with hairline dividers.
 *
 * `padding="none"` and `overflow-hidden` on the Card: the rows own their own padding so a divider
 * can run the full width of the panel. A divider that stops short of the edge reads as a mistake
 * rather than as inset styling.
 *
 * One of the exports with **no call site anywhere on purpose** — `Home` composes its own list
 * panels from `Card` + `ListRow` because it needs a tab strip in the header slot. The measured
 * list is in `index.ts`.
 */
export const ListCard: Component<{
  title?: string;
  subtitle?: string;
  /** Trailing action in the header, e.g. a "View all" button. */
  action?: JSX.Element;
  children: JSX.Element;
}> = (props) => (
  <Card padding="none" class="overflow-hidden">
    <Show when={props.title}>
      {(title) => (
        <div class="flex items-start justify-between gap-4 p-5 pb-3">
          <div class="min-w-0">
            <h2 class="text-lg font-bold text-text-primary">{title()}</h2>
            <Show when={props.subtitle}>{(subtitle) => <p class="text-sm text-text-muted mt-0.5">{subtitle()}</p>}</Show>
          </div>
          <Show when={props.action}>{(action) => <div class="shrink-0">{action()}</div>}</Show>
        </div>
      )}
    </Show>
    {/* `divide-y divide-black/5` — both halves are listed in the `html.dark` inversion block, and
        the divide utilities compile to a `> * + *` selector rather than to `.divide-black\/5`.
        Check that block before changing the alpha here, or the hairlines go to near-black on a
        dark panel with nothing failing. */}
    <div class="divide-y divide-black/5">{props.children}</div>
  </Card>
);

/**
 * MetaRow — one key/value row in a detail panel. Must sit inside a `MetaList`, which supplies the
 * `<dl>` these `<dt>`/`<dd>` pairs belong to.
 *
 * `mono` widens the value to `break-all`: an id or a hash has no spaces to wrap at, so without it
 * a long value either overflows the panel or forces it wider.
 */
export const MetaRow: Component<{ label: string; children: JSX.Element; mono?: boolean }> = (props) => (
  <div class="flex items-start justify-between gap-4 py-2.5">
    <dt class="text-sm text-text-muted shrink-0">{props.label}</dt>
    <dd
      class={cn(
        'text-sm text-text-primary text-right min-w-0',
        props.mono ? 'font-mono text-xs break-all' : 'font-medium',
      )}
    >
      {props.children}
    </dd>
  </div>
);

/** The `<dl>` for a group of `MetaRow`s, with hairlines between them. */
export const MetaList: Component<{ children: JSX.Element }> = (props) => (
  <dl class="divide-y divide-black/5">{props.children}</dl>
);
