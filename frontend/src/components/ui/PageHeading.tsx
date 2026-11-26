import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

/**
 * PageTitle — a page's own title block, for pages that do NOT use the shell header's title.
 *
 * Both prototypes' tabbed sections hide `Layout`'s header title (the tab row is the identity
 * at that point) and name themselves with this instead: large, tight tracking, one sentence
 * under it. §15 — display text gets negative tracking as it grows, which `tracking-tight`
 * supplies.
 *
 * Prefer `Layout`'s `headerTitle`/`headerSubtitle` where the shell header is visible. Two
 * titles on one screen is one too many.
 *
 * **No call site in this template**, and kept — see the measured list in `index.ts`.
 */
export const PageTitle: Component<{
  title: string;
  subtitle?: string;
  /** Trailing actions, kept on the title's baseline. */
  children?: JSX.Element;
}> = (props) => (
  <div class="flex items-end justify-between gap-4 flex-wrap">
    <div class="min-w-0">
      <h1 class="text-2xl sm:text-3xl font-bold text-text-primary tracking-tight">{props.title}</h1>
      <Show when={props.subtitle}>
        <p class="text-sm text-text-muted mt-1 max-w-[65ch]">{props.subtitle}</p>
      </Show>
    </div>
    <Show when={props.children}>
      <div class="shrink-0">{props.children}</div>
    </Show>
  </div>
);

/**
 * SectionLabel — the small uppercase heading over a band inside a page.
 *
 * Eleven pixels, bold, wide tracking. The tracking is the point: §15 says small text wants
 * slightly POSITIVE tracking to stay legible, and uppercase at 11px without it reads as a
 * smear.
 *
 * `text-2xs` is one of the five sizes `lib/utils.ts` teaches `tailwind-merge` about, so a
 * caller's `class="text-xs"` correctly REPLACES it rather than landing beside it. Without
 * that extension the two would both survive and the winner would be stylesheet order.
 */
export const SectionLabel: Component<{ children: JSX.Element; class?: string }> = (props) => (
  <p class={cn('text-2xs font-bold uppercase tracking-wider text-text-muted', props.class)}>{props.children}</p>
);
