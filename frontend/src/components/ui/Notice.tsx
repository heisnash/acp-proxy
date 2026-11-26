import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Icon } from './Icon';
import { cn } from '@/lib/utils';

export type NoticeTone = 'info' | 'warning' | 'error' | 'planned' | 'simulated';

/**
 * The five tones, hoisted to module scope.
 *
 * v1 built this object literal INSIDE the component's `style()` accessor, so every read
 * allocated all five entries to use one — and `style()` is read four times per render. It
 * is a table of design values with no reactive input, which is the definition of something
 * that belongs at module scope. Hoisting it also makes the tone list greppable: a new tone
 * is one line here plus one in `NoticeTone`, and forgetting the second is a compile error
 * because the `Record` is keyed by the union.
 */
const TONES: Record<NoticeTone, { wrap: string; icon: string; fg: string }> = {
  info: { wrap: 'bg-primary/5 border-primary/20', icon: 'info', fg: 'text-primary' },
  warning: { wrap: 'bg-yellow-500/5 border-yellow-500/25', icon: 'warning', fg: 'text-yellow-600' },
  planned: { wrap: 'bg-black/[0.03] border-black/10', icon: 'schedule', fg: 'text-text-muted' },
  simulated: { wrap: 'bg-purple-500/5 border-purple-500/25', icon: 'science', fg: 'text-purple-600' },
  error: { wrap: 'bg-red-500/5 border-red-500/25', icon: 'error', fg: 'text-red-600' },
};

/**
 * Notice — an inline statement the page must make plainly.
 *
 * Not a toast and not an `EmptyState`: a toast is transient and this is part of the
 * document, to be read in place and still there on the next visit.
 *
 * ── The tones carry meaning; picking the wrong one is a bug ───────────────────
 *
 *   info      — context worth knowing
 *   warning   — a real problem, or a setting with a security consequence
 *   error     — something is broken RIGHT NOW
 *   planned   — not built here; says which layer would own it
 *   simulated — built, but the effect is faked in the browser
 *
 * `error` versus `warning` is the pair that gets confused, and it has been reported as a
 * page bug twice in the lakehouse console: a chart declining to render because its metric is
 * still a draft is the governance gate WORKING, and shipping that as a red `error` block
 * titled "cannot render" reads as a failure. The state is `warning` — "held" — and the copy
 * should lead with what unblocks it.
 *
 * `simulated` exists because a prototype's commonest state is neither wired up nor dead.
 * Without a tone of its own, an honest simulation and a genuine breakage get the same
 * treatment and the honest ones stop reading as honest.
 *
 * ── `bg-black/[0.03]` and `border-black/10` need dark counterparts ────────────
 *
 * The `planned` tone is the one written as alpha-black rather than as a theme variable, so
 * it depends on `styles/index.css`'s `html.dark` block listing those exact selectors. It
 * does. Anything added here with a new value+variant pair has to be checked against that
 * block, because the failure mode is an invisible panel with a green build.
 */
export const Notice: Component<{
  tone?: NoticeTone;
  title: string;
  children?: JSX.Element;
}> = (props) => {
  const style = () => TONES[props.tone ?? 'info'];

  return (
    /* `concentric-3xl` is the one call site that shows both halves of the utility at once: a notice
       dropped straight into a page keeps the full 24px (nothing published, so the standalone figure
       stands), and the same notice inside a `Card` draws 8px instead of a second 24px curve 16px
       inside the card's own. Neither figure is written here — see `styles/index.css`. */
    <div class={cn('flex items-start gap-3 concentric-3xl border p-4', style().wrap)}>
      <Icon name={style().icon} size="sm" class={cn('shrink-0 mt-0.5', style().fg)} />
      <div class="min-w-0 flex-1">
        <p class={cn('text-sm font-semibold', style().fg)}>{props.title}</p>
        <Show when={props.children}>
          <div class="text-sm text-text-secondary mt-1 leading-relaxed">{props.children}</div>
        </Show>
      </div>
    </div>
  );
};
