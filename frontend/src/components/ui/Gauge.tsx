import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { cn } from '@/lib/utils';

/** The four fixed tones, hoisted out of the accessor that used to allocate them per read. */
const TONE_FILL = {
  primary: 'bg-primary',
  success: 'bg-green-500',
  warning: 'bg-amber-500',
  error: 'bg-red-500',
} as const;

/**
 * ProgressBar — a pill track with a pill fill.
 *
 * The shape rule is circles and pills only, and a progress bar is where it most often gets broken:
 * both the track AND the fill need `rounded-full`, or the fill's leading edge is square inside a
 * rounded track.
 *
 * ── The thresholds are the reason this is a component ─────────────────────────
 *
 * `warnAt` / `dangerAt` cross the fill to amber then red. A bare percentage makes the reader do the
 * comparison themselves, which on a panel showing four of them is four comparisons; the colour
 * answers "is this a problem" at a glance. The defaults (80 / 95) are the values both prototypes had
 * arrived at independently.
 *
 * Pass `tone` to opt out entirely — for a bar measuring something with no bad direction, where amber
 * would invent a problem.
 *
 * The warn colour is `amber-500` where the prototypes' own bars used `yellow-500`. Checked before
 * changing it: the highest `QuotaBar` value across all twelve prototype call sites is 76%
 * (lakehouse's compute budget, 4,564/6,000), so no existing bar reaches either threshold and none of
 * them changes colour. Amber reads as a warning where yellow reads as a highlight.
 */
export const ProgressBar: Component<{
  /** 0–100. Clamped, because a caller's arithmetic can exceed the limit. */
  percent: number;
  /** Track height. `sm` (6px) inside a dense row, `md` (8px) standing alone. */
  size?: 'sm' | 'md';
  warnAt?: number;
  dangerAt?: number;
  /** Fixed colour, overriding the thresholds. */
  tone?: 'primary' | 'success' | 'warning' | 'error';
  class?: string;
}> = (props) => {
  const pct = () => Math.max(0, Math.min(100, props.percent));
  const fill = () => {
    const tone = props.tone;
    if (tone) return TONE_FILL[tone];
    if (pct() >= (props.dangerAt ?? 95)) return 'bg-red-500';
    if (pct() >= (props.warnAt ?? 80)) return 'bg-amber-500';
    return 'bg-primary';
  };

  return (
    <div
      class={cn('rounded-full bg-black/10 overflow-hidden', props.size === 'sm' ? 'h-1.5' : 'h-2', props.class)}
      role="progressbar"
      /* Rounded for the ANNOUNCEMENT only — the fill below keeps the fractional width. A screen
         reader reading "seventy-six point zero six six seven percent" is the same defect as an
         unrounded readout, in a channel nobody screenshots. */
      aria-valuenow={Math.round(pct())}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {/* `transition-[width]`, not `transition-all`. `all` also animates `background-color`, so a bar
          crossing a threshold would fade through a muddy intermediate rather than changing tone with
          the value.

          `duration-150` matches what the prototypes' own bars already had — `transition-all` at
          Tailwind's default. This component replaced twelve of those call sites and their motion is
          frozen, so the duration is theirs rather than a number chosen here; measured local against
          live to confirm the two now agree. */}
      <div
        class={cn('h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none', fill())}
        style={{ width: `${pct()}%` }}
      />
    </div>
  );
};

/**
 * QuotaBar — a labelled `ProgressBar` with a used/limit readout.
 *
 * The readout is `used / limit`, not a percentage, because the two answer different questions: 95% is
 * alarming until you learn the limit is 20 seats and one of them is free.
 *
 * ── Why the readout has no `tabular-nums` ────────────────────────────────────
 *
 * It looks like an oversight and is not. This component's markup is what both prototypes already ship
 * at twelve call sites, and their appearance is frozen — `tabular-nums` swaps in different digit
 * glyphs, so adding it here would shift those readouts by a pixel or two apiece. The figures are
 * static, so lining up digit columns buys nothing anyway: uniform widths matter for numbers that
 * CHANGE in place, like a counter or a live p95.
 *
 * A page that wants tabular figures should compose `ProgressBar` with its own readout rather than
 * widening this API — `routes/RecordsPage.tsx` does exactly that, and gets a per-row unit out of it
 * too.
 */
export const QuotaBar: Component<{
  label: string;
  used: number;
  limit: number;
  size?: 'sm' | 'md';
}> = (props) => {
  /**
   * ROUNDED to a whole percent, which `ProgressBar` on its own does not do.
   *
   * This matters and it was caught by pixel-diffing this component against the bars it replaced.
   * Lakehouse's compute-budget quota is 4,564 of 6,000 — 76.0667% — and the bar it replaced rendered
   * `width: 76%`. Passing the unrounded value shifted that bar's rounded right cap by a subpixel,
   * which showed up as a three-pixel difference at the cap's antialiased edge. Every other quota in
   * both prototypes divides evenly, so this one bar was the only evidence.
   *
   * `ProgressBar` deliberately does NOT round, because a caller animating a live figure wants the
   * fractional value; the rounding belongs to this component, whose readout is whole numbers anyway.
   */
  const pct = () => (props.limit === 0 ? 0 : Math.round((props.used / props.limit) * 100));
  return (
    <div>
      <div class="flex items-center justify-between mb-1.5">
        <span class="text-sm text-text-secondary">{props.label}</span>
        <span class="text-xs font-medium text-text-muted">
          {props.used.toLocaleString()} / {props.limit.toLocaleString()}
        </span>
      </div>
      <ProgressBar percent={pct()} size={props.size} />
    </div>
  );
};

/** Ring geometry. `C` is derived so the dash array cannot fall out of step with the radius. */
const R = 54;
const C = 2 * Math.PI * R;

const RING_STROKE = {
  primary: 'stroke-primary',
  warning: 'stroke-yellow-500',
  error: 'stroke-red-500',
} as const;

/**
 * RingGauge — one number in a ring.
 *
 * Pure SVG with a `stroke-dashoffset`, so it needs no chart dependency for a single figure and
 * inherits the theme's colours instead of shipping a palette. It has 21 render sites across the
 * prototypes; an early version of the no-call-site list in `index.ts` named it as dead code, which is
 * one of the three ways that measurement has gone wrong.
 *
 * The `-rotate-90` on the `<svg>` is what puts 0% at twelve o'clock; SVG arcs start at three.
 * `stroke-linecap: round` keeps the shape rule at the arc's ends.
 *
 * Note the label is plain HTML in an overlay, NOT `<text>` inside the SVG. Tailwind's
 * `fill-text-primary` compiles to a literal colour and does not follow the `--text-*` variables
 * `html.dark` redefines, so SVG text stays light-mode-coloured on a dark background. This sidesteps
 * that entirely — and the sidestep is the recommendation, not the workaround: anything that draws its
 * own SVG here either overlays HTML or reads the variable directly
 * (`style={{ fill: 'var(--text-primary, #0f172a)' }}`).
 */
export const RingGauge: Component<{
  value: number;
  max?: number;
  label?: string;
  tone?: 'primary' | 'warning' | 'error';
}> = (props) => {
  const max = () => props.max ?? 100;
  const pct = () => Math.max(0, Math.min(1, props.value / max()));
  const stroke = () => RING_STROKE[props.tone ?? 'primary'];

  return (
    <div class="relative size-[140px] shrink-0">
      <svg viewBox="0 0 130 130" class="size-full -rotate-90">
        <circle cx="65" cy="65" r={R} fill="none" stroke-width="12" class="stroke-black/10" />
        <circle
          cx="65"
          cy="65"
          r={R}
          fill="none"
          stroke-width="12"
          stroke-linecap="round"
          class={cn(stroke(), 'transition-[stroke-dashoffset] duration-700')}
          style={{ 'stroke-dasharray': `${C}`, 'stroke-dashoffset': `${C * (1 - pct())}` }}
        />
      </svg>
      <div class="absolute inset-0 flex flex-col items-center justify-center">
        <span class="text-3xl font-bold text-text-primary tracking-tight">{props.value}</span>
        <Show when={props.label}>{(label) => <span class="text-xs text-text-muted mt-0.5">{label()}</span>}</Show>
      </div>
    </div>
  );
};

/** A status dot, for uptime and health readouts. */
export const HealthDot: Component<{ state: 'up' | 'degraded' | 'down' }> = (props) => (
  <span
    class={cn(
      'size-2 rounded-full shrink-0',
      props.state === 'up' ? 'bg-green-500' : props.state === 'degraded' ? 'bg-yellow-500' : 'bg-red-500',
    )}
  />
);
