import type { Component } from 'solid-js';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

export type IconHolderSize = 'sm' | 'md' | 'lg' | 'xl';
export type IconHolderTone =
  | 'primary'
  | 'neutral'
  | 'glass'
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'solid';

interface IconHolderProps {
  /** Material Symbols glyph (or a brand icon name — see Icon). */
  icon: string;
  size?: IconHolderSize;
  /** Fill + foreground pairing. */
  tone?: IconHolderTone;
  /** Adds a faint ring in the tone's colour. */
  bordered?: boolean;
  class?: string;
}

const SIZES: Record<IconHolderSize, { box: string; icon: 'sm' | 'md' | 'lg' }> = {
  sm: { box: 'size-9', icon: 'sm' },
  md: { box: 'size-10', icon: 'md' },
  lg: { box: 'size-11', icon: 'md' },
  xl: { box: 'size-12', icon: 'lg' },
};

const TONES: Record<IconHolderTone, string> = {
  primary: 'bg-primary/10 text-primary',
  neutral: 'bg-black/5 text-text-secondary',
  glass: 'glass-panel text-text-secondary',
  success: 'bg-green-500/15 text-green-600',
  warning: 'bg-amber-500/15 text-amber-600',
  error: 'bg-red-500/15 text-red-600',
  info: 'bg-blue-500/15 text-blue-600',
  solid: 'bg-primary text-white shadow-lg shadow-primary/30',
};

const BORDERS: Record<IconHolderTone, string> = {
  primary: 'border border-primary/20',
  neutral: 'border border-black/10',
  glass: '',
  success: 'border border-green-500/20',
  warning: 'border border-amber-500/20',
  error: 'border border-red-500/20',
  info: 'border border-blue-500/20',
  solid: '',
};

/**
 * IconHolder — the tinted circle behind a leading icon, used on cards, list rows,
 * stat tiles and section headers.
 *
 * Always a full circle. The design language is circles and pill shapes only, so
 * `rounded-2xl`-style squircles are deliberately not offered — this component exists so
 * that rule is enforced in one place instead of depending on ten hand-written copies
 * staying in agreement.
 *
 * ── Why the two records are separate, and why `bordered` is a boolean ─────────
 *
 * A tone is a FILL and a foreground; a border is an optional ring in the same hue. Keeping
 * them apart means eight tones × two border states is eight entries plus eight, not
 * sixteen — and `glass`/`solid` map to `''` because a glass panel already draws its own
 * hairline and a solid fill has nothing to ring. Copied from v1 unchanged: this is a table
 * of design values, and the migration's rule is that CSS is carried over verbatim.
 *
 * ── `bg-black/5` needs a dark counterpart, and it has one ─────────────────────
 *
 * `neutral` is the one tone here written as an alpha-black fill rather than a themed
 * variable, so it depends on the `html.dark` inversion block in `styles/index.css` listing
 * `.bg-black\/5` — which it does. A new tone added with a value+variant pair that is NOT
 * in that block renders as near-invisible ink on a dark card, with a green build. Prefer a
 * `color-mix(in oklab, var(--text-primary) …)` fill for anything new.
 */
export const IconHolder: Component<IconHolderProps> = (props) => {
  const sz = () => SIZES[props.size || 'md'];
  const tone = () => props.tone || 'primary';

  return (
    <div
      class={cn(
        'rounded-full flex items-center justify-center shrink-0',
        sz().box,
        TONES[tone()],
        props.bordered && BORDERS[tone()],
        props.class,
      )}
    >
      <Icon name={props.icon} size={sz().icon} />
    </div>
  );
};
