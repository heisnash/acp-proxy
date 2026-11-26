import type { Component } from 'solid-js';
import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'error' | 'outline';
type BadgeSize = 'sm' | 'md';

/**
 * Badge — a small uppercase pill for status and metadata.
 *
 * `variant`/`size` is the whole public surface. The tables below stay MODULE-PRIVATE for the
 * same reason the cva recipe they replace was never exported: a caller who can reach them
 * can assemble a badge's classes by hand and skip the component, which is the one thing
 * `Badge` exists to prevent.
 *
 * ── Two records, not a `cva` recipe ──────────────────────────────────────────
 *
 * This was `cva(base, { variants: { variant, size }, defaultVariants })`. The rewrite is
 * mechanical rather than a redesign: cva emits `base`, then one class per variant key in
 * DECLARATION order, then its compound variants, then the caller's `class`. Neither recipe
 * in this project used `compoundVariants`, so `cn(BADGE_BASE, VARIANTS[…], SIZES[…],
 * props.class)` builds the same string in the same order — and `cn` is what resolved a
 * caller's override before as well. The rendered class attribute is unchanged.
 *
 * Fifteen other components in this directory (`IconHolder`, `Button`, `Notice`, `Toast`,
 * `Avatar`, …) already spell this pattern as a plain `Record`, so the dependency bought two
 * lookups and a default and cost a package.
 *
 * `?? 'default'` is very slightly STRICTER than what it replaces: cva read an explicit
 * `null` as "apply no variant class at all" and `undefined` as "use the default". No call
 * site passes `null`, and `BadgeVariant` does not admit it.
 */
const BADGE_BASE = 'inline-flex items-center font-bold uppercase tracking-wider rounded-full';

const VARIANTS: Record<BadgeVariant, string> = {
  default: 'bg-white/40 text-text-secondary border border-white/30',
  primary: 'bg-primary/10 text-primary border border-primary/20',
  success: 'bg-green-500/10 text-green-600 border border-green-500/20',
  warning: 'bg-yellow-500/10 text-yellow-600 border border-yellow-500/20',
  error: 'bg-red-500/10 text-red-600 border border-red-500/20',
  outline: 'bg-transparent border border-white/50 text-text-muted',
};

const SIZES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-3xs',
  md: 'px-2.5 py-1 text-xs',
};

interface BadgeProps extends JSX.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
}

export const Badge: Component<BadgeProps> = (props) => {
  const rest = omit(props, 'variant', 'size', 'class', 'children');

  return (
    <span
      class={cn(BADGE_BASE, VARIANTS[props.variant ?? 'default'], SIZES[props.size ?? 'md'], props.class)}
      {...rest}
    >
      {props.children}
    </span>
  );
};

/**
 * NotificationBadge — the unread indicator on an icon button. A bare dot when no count is
 * given, otherwise a count pill capped at "99+". Absolutely positioned, so the trigger
 * must be `relative`.
 */
interface NotificationBadgeProps {
  show?: boolean;
  count?: number;
}

export const NotificationBadge: Component<NotificationBadgeProps> = (props) => {
  return (
    /*
     * `show !== false` rather than `show`, so the badge renders when the prop is absent.
     * The caller that has nothing to say passes nothing; `show={false}` is the explicit
     * "suppress it" — e.g. a header button that must not draw a dot while the count is
     * still in flight.
     */
    <Show when={props.show !== false}>
      <span class="absolute -top-0.5 -right-0.5 flex items-center justify-center">
        {/*
         * `when={props.count}`, not v1's `props.count && props.count > 0`. The conjunction
         * evaluated to a BOOLEAN, so `Show`'s accessor could not carry the number and the
         * body had to re-read `props.count!` with a non-null assertion — an assertion that
         * stops being true the moment someone reorders the guard. Handing `Show` the value
         * itself narrows `number | undefined` to `number` through the same truthiness test,
         * because `0` is falsy and therefore already takes the dot branch.
         */}
        <Show when={props.count} fallback={<span class="size-2 bg-primary rounded-full ring-2 ring-white/50" />}>
          {(count) => (
            <span class="min-w-[18px] h-[18px] px-1 bg-primary text-white text-3xs font-bold rounded-full flex items-center justify-center ring-2 ring-white/50">
              {count() > 99 ? '99+' : count()}
            </span>
          )}
        </Show>
      </span>
    </Show>
  );
};
