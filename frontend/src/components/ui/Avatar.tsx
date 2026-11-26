import type { Component } from 'solid-js';
import { omit, Show, createMemo, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';

/**
 * FNV-1a 32-bit hash. Order-sensitive (so "AB" and "BA" map to different colours, unlike a plain
 * charCode sum) and deterministic — the same name always renders the same colour across reloads and
 * across users seeing the same person.
 */
const fnv1a = (str: string): number => {
  let h = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193); // FNV prime; Math.imul wraps on overflow
  }
  return h >>> 0;
};

// Hue anchors for avatar fills, spread around the wheel.
const HUE_ANCHORS = [31, 343, 214, 167, 280, 10] as const;

// Per-hue lightness: a single L makes some hues too dark / too low-contrast.
const lightnessFor = (hue: number): number => {
  if (hue >= 150 && hue <= 200) return 40; // teal / mint band
  if (hue >= 15 && hue < 50) return 50; // warm orange band
  return 58; // red / pink / blue / violet
};

/** Map a name to a stable HSL fill colour. */
const getNameColor = (name: string): string => {
  if (!name) return 'hsl(0, 0%, 70%)';
  const hash = fnv1a(name);
  const anchor = HUE_ANCHORS[(hash >>> 16) % HUE_ANCHORS.length]!;
  const jitter = ((hash & 0xff) % 31) - 15; // -15..15
  const hue = (anchor + jitter + 360) % 360;
  return `hsl(${hue}, 62%, ${lightnessFor(hue)}%)`;
};

/**
 * Initials from a name.
 *  - CJK names: the last two characters
 *  - Latin names: the first letter of the first two words
 *
 * The CJK branch is not a nicety. A two-character surname+given name has no spaces to split on, so
 * the Latin path would return the first two characters — which for a three-character name is the
 * surname plus half the given name, i.e. the least identifying pair available. Taking the LAST
 * characters of the last two runs gets the given name, which is what the person is called.
 */
const getInitials = (name: string): string => {
  if (!name) return '?';

  let initials = '';
  if (/[一-龥]/.test(name)) {
    const cjk = name.match(/[一-龥]+/g);
    if (cjk && cjk.length > 1) {
      initials = cjk.at(-2)!.slice(-1) + cjk.at(-1)!.slice(-1);
    } else if (cjk && cjk.length === 1) {
      initials = cjk[0]!.slice(-2);
    }
  } else {
    const words = name.trim().split(/\s+/);
    initials = words.length > 1 ? words[0]!.charAt(0) + words[1]!.charAt(0) : name.slice(0, 2);
  }
  return initials.toUpperCase();
};

interface AvatarProps extends JSX.HTMLAttributes<HTMLSpanElement> {
  src?: string;
  alt?: string;
  /** Override the derived initials. */
  fallback?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Drives both the deterministic fill colour and the initials. */
  name?: string;
}

const sizeMap = {
  xs: 'size-6',
  sm: 'size-8',
  md: 'size-10',
  lg: 'size-12',
  xl: 'size-16',
};

const fontSizeMap = {
  xs: 'text-3xs',
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
  xl: 'text-lg',
};

/**
 * Avatar — an image with an initials fallback. The fallback fill is a deterministic FNV-1a
 * name→HSL colour, so the same person is always the same colour. The image is only shown once it
 * actually loads (and it falls back on error), so a broken or slow URL never leaves an empty box.
 */
export const Avatar: Component<AvatarProps> = (props) => {
  const rest = omit(props, 'src', 'alt', 'fallback', 'size', 'class', 'name');

  /**
   * Whether the CURRENT `src` has loaded — a writable derived signal, so a new `src` resets it by
   * construction and switching users cannot briefly show the previous person's photo under the new
   * one's initials. `onLoad`/`onError` still write it.
   *
   * `src` goes through a memo first. Solid 2 computations do not compare their inputs, so reading
   * `props.src` directly would reset on any change upstream of the prop's getter even when the URL
   * is the same — a parent re-render would flash the initials layer back in. The memo's `===`
   * absorbs that.
   *
   * This replaced an effect that wrote `false` back into a plain signal: the effect-syncs-a-signal
   * shape that `createSignal(fn)` exists to remove.
   */
  const src = createMemo(() => props.src);
  const [loaded, setLoaded] = createSignal<boolean>(() => {
    src();
    return false;
  });

  const displayName = () => props.name || props.alt || '';
  const initials = () => props.fallback || getInitials(displayName());
  const bgColor = () => (displayName() ? getNameColor(displayName()) : 'hsl(0, 0%, 70%)');

  return (
    <span
      class={cn(
        'relative inline-flex items-center justify-center shrink-0 overflow-hidden rounded-full',
        'border-2 border-white shadow-sm',
        sizeMap[props.size || 'md'],
        props.class,
      )}
      {...rest}
    >
      {/* Initials layer — always rendered underneath, revealed while the image is loading or if it
          fails. */}
      <span
        class={cn(
          'absolute inset-0 flex items-center justify-center text-white font-medium',
          fontSizeMap[props.size || 'md'],
        )}
        style={{ 'background-color': bgColor() }}
      >
        {initials()}
      </span>
      <Show when={props.src}>
        {(src) => (
          <img
            src={src()}
            alt={props.alt || tr('ui.avatar', 'Avatar')}
            class={cn(
              'absolute inset-0 size-full object-cover transition-opacity',
              loaded() ? 'opacity-100' : 'opacity-0',
            )}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(false)}
          />
        )}
      </Show>
    </span>
  );
};

interface AvatarWithStatusProps extends AvatarProps {
  status?: 'online' | 'offline' | 'busy' | 'away';
}

const statusColorMap = {
  online: 'bg-green-500',
  offline: 'bg-gray-400',
  busy: 'bg-red-500',
  away: 'bg-yellow-500',
};

/**
 * AvatarWithStatus — an `Avatar` with a presence dot in its bottom-right corner.
 *
 * One of the exports with **no call site anywhere on purpose** (see `index.ts`). The template has no
 * presence source to drive it; a console with one should not have to rediscover that the dot needs
 * `ring-2 ring-white` to stay legible against a photo.
 *
 * `omit(props, 'status')` hands everything else straight to `Avatar`, so the two components cannot
 * drift on sizes or names.
 */
export const AvatarWithStatus: Component<AvatarWithStatusProps> = (props) => {
  const rest = omit(props, 'status');

  return (
    <div class="relative inline-block">
      <Avatar {...rest} />
      <Show when={props.status}>
        {(status) => (
          <span class={cn('absolute bottom-0 right-0 size-2.5 rounded-full ring-2 ring-white', statusColorMap[status()])} />
        )}
      </Show>
    </div>
  );
};
