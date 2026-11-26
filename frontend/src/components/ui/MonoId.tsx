import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import { Badge } from './Badge';
import { cn } from '@/lib/utils';

/**
 * MonoId — a monospace identifier chip, for ids, audiences, hashes and versions.
 *
 * Monospace is doing real work here rather than decorating: an opaque token is compared
 * CHARACTER BY CHARACTER, and a proportional face makes `rn` and `m`, or `1` and `l`, hard to
 * tell apart at 11px. The pill background separates it from the prose around it so nobody reads
 * an id as part of a sentence.
 */
export const MonoId: Component<{ value: string; class?: string }> = (props) => (
  <code
    class={cn(
      'inline-flex items-center px-2 py-0.5 rounded-full bg-black/5 font-mono text-2xs text-text-secondary',
      props.class,
    )}
  >
    {props.value}
  </code>
);

/**
 * MaskedId — a secret with only its last four characters shown.
 *
 * Four is the convention (a card number, an API key in every console that does this well) and it
 * is enough to answer the only question a masked value can answer: is this the same one I have
 * elsewhere. Never render the full secret — the mask is the point, and a "reveal" affordance on a
 * client-side prototype would imply a security boundary that does not exist here.
 */
export const MaskedId: Component<{ value: string }> = (props) => (
  <span class="font-mono text-xs text-text-secondary">
    <span class="tracking-tighter">••••••••</span>
    {props.value.slice(-4)}
  </span>
);

/**
 * ScopePill — one permission scope. Struck through when the scope is REQUESTED but not granted.
 *
 * Struck-through-and-faded rather than hidden, because "asked for and refused" is a different
 * fact from "never asked for", and an audit surface has to be able to show the difference.
 */
export const ScopePill: Component<{
  scope: string;
  struck?: boolean;
  tone?: 'default' | 'success';
}> = (props) => (
  <span
    class={cn(
      'inline-flex items-center px-2.5 py-1 rounded-full font-mono text-2xs border',
      props.tone === 'success'
        ? 'bg-green-500/10 border-green-500/20 text-green-700'
        : 'bg-white/50 border-white/60 text-text-secondary',
      props.struck && 'line-through opacity-50',
    )}
  >
    {props.scope}
  </span>
);

/**
 * ScopeList — a wrapping row of `ScopePill`s, or an em dash when there are none.
 *
 * One of the exports with **no call site anywhere on purpose** (the measured list lives in
 * `index.ts`). The prototypes built from this template render scope lists constantly; the demo
 * pages have no OAuth domain to draw one for.
 *
 * The `For` stays KEYED — the default in v2, which hands the callback the raw row. A scope is a
 * string, so its identity IS its value: an unkeyed list would keep the DOM node and swap the
 * text, which for a set of independent chips gains nothing and loses the ability to animate one
 * in. `FilterTabs` goes the other way, and the reason there is that its rows are objects whose
 * counts change.
 */
export const ScopeList: Component<{
  scopes: string[];
  /** Which of `scopes` to strike through. */
  struck?: string[];
  align?: 'start' | 'end';
}> = (props) => (
  <Show when={props.scopes.length > 0} fallback={<span class="text-text-muted">—</span>}>
    <div class={cn('flex flex-wrap gap-1.5', props.align === 'end' ? 'justify-end' : 'justify-start')}>
      <For each={props.scopes}>{(s) => <ScopePill scope={s} struck={props.struck?.includes(s)} />}</For>
    </div>
  </Show>
);

/**
 * StatusBadge — a `Badge` whose TONE is derived from a status string.
 *
 * The map exists so "active" is green on every page without each one restating the pairing, and
 * so a status the map does not know renders as a neutral badge rather than throwing or rendering
 * nothing.
 *
 * Extend `TONES` when a new status appears; a page-local `Badge` with a hardcoded variant is how
 * the pairings drift apart.
 *
 * ── `label`, and why the wire value is not one ────────────────────────────────
 *
 * This used to render `props.status.replace(/_/g, ' ')`, which is the shape of defect that is
 * hardest to see: it is accidentally CORRECT in English, and it can never be anything else. A
 * Chinese console showed `in sync` and `blocked` in the middle of translated rows, and no gate
 * could catch it — the string is computed, so there is no key to be missing.
 *
 * It is also structurally unfixable from in here. This file is copied byte-identically into
 * consoles whose status enums have nothing in common, so there is no map this layer could
 * hold. The only place that knows what `in_sync` should read as is the caller, which has the
 * exhaustive `Record<Enum, MessageKey>` for its own domain.
 *
 * So the caller passes `label`. It stays OPTIONAL and falls back to the old behaviour, because
 * two sibling consoles have call sites that have not been migrated yet and a required prop would
 * break their builds — the fallback is the transitional state, not the intended one. A call site
 * with no `label` is a call site whose badge is still English.
 */
const TONES: Record<string, 'success' | 'warning' | 'error'> = {
  active: 'success',
  in_sync: 'success',
  approved: 'success',
  up: 'success',
  pending: 'warning',
  paused: 'warning',
  drift: 'warning',
  escalated: 'warning',
  idle: 'warning',
  blocked: 'error',
  denied: 'error',
  revoked: 'error',
  failure: 'error',
  down: 'error',
};

export const StatusBadge: Component<{
  /** The WIRE value. Decides the tone, and is never itself displayed once `label` is given. */
  status: string;
  /** What the reader sees. Pass `t('…')` — or `enumLabel(MAP, status)`, which falls back to the wire value. */
  label?: string;
}> = (props) => (
  <Badge variant={TONES[props.status] ?? 'default'} size="sm">
    {props.label ?? props.status.replace(/_/g, ' ')}
  </Badge>
);
