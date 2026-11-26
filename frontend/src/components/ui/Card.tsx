import type { Component } from 'solid-js';
import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

type CardVariant = 'glass' | 'solid' | 'outline';
type CardPadding = 'none' | 'sm' | 'md' | 'lg';

/**
 * Card — the rounded surface every page section sits on.
 *
 * `rounded-3xl` on every variant, and that is the design rule rather than a default: the
 * liquid-glass language gives large radii to PANELS and full circles to controls, so a card
 * is never `rounded-xl` and a button is never anything but `rounded-full`.
 *
 * ── `glass-panel` sets `backdrop-filter`, which creates a stacking context ────
 *
 * That is the single most expensive thing to forget about this component. A popup inside a
 * card cannot escape the card, however large its `z-index`, so the next card down covers
 * it. The fix is on the CARD (`relative z-20` on the one holding the control), where the
 * two contexts are siblings — never on the popup.
 *
 * ── Two records, not a `cva` recipe ──────────────────────────────────────────
 *
 * See the same note in `Badge.tsx` for the argument; this file is the other half of the
 * same removal. The rewrite is order-preserving — cva emitted `base`, then one class per
 * variant key in declaration order, then the caller's `class`, and neither recipe used
 * `compoundVariants`.
 *
 * `padding="none"` has to be a NAMED choice rather than an omission, because `md` is the
 * default and there would otherwise be no way to ask for a card with no padding at all. Eight
 * call sites do. Its entry used to be the empty string and is now the published token alone —
 * "no padding" is a figure a concentric child needs to be told, not an absence.
 *
 * ── It PUBLISHES its two figures, and therefore may not be concentric itself ──
 *
 * A card is the surface `concentric-*` derives from (`styles/index.css`), so it declares the
 * radius and the padding a child needs in order to draw a corner inside this one instead of a
 * second 24px curve 16px away from it — the flared corner iOS 26's shape system exists to
 * remove. `SettingRow`, `ChoiceCards`' options and `Notice` read them.
 *
 * What it must NOT do is wear `concentric-3xl` as well. A custom property declared on an
 * element is visible to that element's own declarations, so a publishing card that also
 * derived would compute its radius from its own published figure and shrink itself — 8px for
 * a top-level card at `md`. That is the whole reason the utility's contract says an element is
 * a publisher or a child and never both, and it is why a NESTED card is still flared: the
 * inner one publishes over the outer one's figures. One level is the limit CSS allows (a
 * custom property cannot reference itself), so a card inside a card is a page-level decision
 * that has to pick its own smaller radius.
 */
const CARD_BASE = 'rounded-3xl [--surface-radius:var(--radius-3xl)]';

const VARIANTS: Record<CardVariant, string> = {
  glass: 'glass-panel',
  solid: 'bg-white shadow-md',
  outline: 'bg-transparent border border-white/50',
};

/**
 * The padding, and the same figure published for a concentric child. They are one record so the
 * two can never disagree — the whole value of the token is that it is the card's REAL inset.
 *
 * `calc(var(--spacing)*N)` rather than a literal: that is exactly what `p-N` compiles to, so the
 * number appears once per row and follows `--spacing` if it is ever retuned. `none` publishes
 * `0px` and not `0` — `calc(24px - 0)` mixes a length with a number, is invalid, and would take
 * the child's whole `border-radius` declaration with it. A child flush to the corner correctly
 * inherits the card's own radius.
 */
const PADDINGS: Record<CardPadding, string> = {
  none: '[--surface-pad:0px]',
  sm: 'p-3 [--surface-pad:calc(var(--spacing)*3)]',
  md: 'p-4 [--surface-pad:calc(var(--spacing)*4)]',
  lg: 'p-6 [--surface-pad:calc(var(--spacing)*6)]',
};

interface CardProps extends JSX.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
}

export const Card: Component<CardProps> = (props) => {
  const rest = omit(props, 'variant', 'padding', 'class', 'children');

  return (
    <div
      class={cn(CARD_BASE, VARIANTS[props.variant ?? 'glass'], PADDINGS[props.padding ?? 'md'], props.class)}
      {...rest}
    >
      {props.children}
    </div>
  );
};

interface CardHeaderProps extends JSX.HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
  /** Right-aligned actions (buttons, menus). */
  action?: JSX.Element;
}

/**
 * CardHeader — title, optional subtitle, optional trailing actions.
 *
 * **No call site in this template, deliberately.** It is one of the measured no-call-site
 * exports listed in `index.ts`: a template should ship more than its demo pages use, and a
 * card header is the first thing a new page needs. Do not delete it as dead code.
 */
export const CardHeader: Component<CardHeaderProps> = (props) => {
  const rest = omit(props, 'title', 'subtitle', 'action', 'class');

  return (
    <div class={cn('flex items-center justify-between mb-4', props.class)} {...rest}>
      <div>
        <h3 class="text-text-primary font-semibold text-lg">{props.title}</h3>
        <Show when={props.subtitle}>
          <p class="text-text-muted text-sm mt-0.5">{props.subtitle}</p>
        </Show>
      </div>
      <Show when={props.action}>{props.action}</Show>
    </div>
  );
};
