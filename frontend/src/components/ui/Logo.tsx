import type { Component } from 'solid-js';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';

interface LogoProps {
  /** Rendered mark size in px. */
  size?: number;
  class?: string;
}

/**
 * Logo — the brand mark, drawn from `public/assets/icons/icon.svg`.
 *
 * **This is the per-project file.** It is the one component in this directory that is NOT
 * copied verbatim between projects: the mark and its accessible name are the brand, so a
 * prototype built from this template replaces the asset and the `tr()` default here and
 * changes nothing else.
 *
 * ── Why a CSS mask rather than an `<img>` ─────────────────────────────────────
 *
 * The same technique `Icon` uses for `github`/`gitlab` (see `BRAND_ICONS`): the SVG is a
 * mask over `bg-current`, so the mark takes its colour from `currentColor` and re-colours
 * on a theme switch with no per-theme asset. An `<img>` would paint the file's own ink and
 * sit inert while every other glyph followed the theme.
 *
 * This matters more here than it looks: `icon.svg` carries a literal `fill` rather than
 * `currentColor`, so an `<img>` would render it in that fixed grey on every theme. A mask
 * reads only the ALPHA channel, which makes the file's own colours irrelevant — the same
 * asset can therefore stay honest for the favicon (where its ink is what the browser
 * paints) while the app tints it.
 *
 * ── Why not route it through `Icon` ───────────────────────────────────────────
 *
 * `Icon`'s `size` prop maps onto a fixed set of Tailwind utilities, and the brand mark
 * needs an arbitrary pixel size per call site (28 in the landing nav, 32 in the sidebar, 56
 * on the Settings page). So the box size is set inline here.
 *
 * ── The favicon shares this file ─────────────────────────────────────────────
 *
 * `Document.tsx` points its `<link rel="icon">` at the same `assets/icons/icon.svg`, so the
 * tab icon and the in-app mark cannot drift apart. The favicon renders the file's own ink
 * because browser chrome composites it outside the page and can inherit nothing.
 *
 * ── `tr()`, never `t()` ──────────────────────────────────────────────────────
 *
 * Everything in `components/ui/` reaches its strings through `tr()`, which holds the
 * English inline and consults a catalogue only if one has been registered. That is what
 * lets this directory be copied into a project with no i18n layer — and in v2 it is also
 * what keeps it copyable at all, since `t()` is typed against THIS app's `MessageKey`.
 */
export const Logo: Component<LogoProps> = (props) => {
  const size = () => props.size || 32;

  // `BASE_URL`-prefixed, not a leading slash — see the note in `Icon.tsx`. A CSS mask that
  // 404s paints a solid `currentColor` square, so the brand mark becomes a coloured block
  // in the top-left of every page and nothing reports why.
  //
  // A module-level `const` would be equally correct (`BASE_URL` is a build-time constant),
  // but it is kept beside its use so the two mask-image lines below read as one thing.
  const url = `${import.meta.env.BASE_URL}assets/icons/icon.svg`;

  return (
    <span
      role="img"
      aria-label={tr('ui.console', 'acp-proxy')}
      class={cn('inline-block shrink-0 align-middle select-none bg-current text-primary', props.class)}
      style={{
        width: `${size()}px`,
        height: `${size()}px`,
        // `-webkit-` first, per the template's minifier note: a duplicate-value pair is
        // collapsed to the LAST one, so the standard property must come second to survive.
        // Written the other way round, WebKit keeps a prefixed property it then drops and
        // the mark renders as a solid block.
        '-webkit-mask-image': `url("${url}")`,
        'mask-image': `url("${url}")`,
        '-webkit-mask-repeat': 'no-repeat',
        'mask-repeat': 'no-repeat',
        '-webkit-mask-position': 'center',
        'mask-position': 'center',
        // `contain`, so the mark fills its box without distortion.
        '-webkit-mask-size': 'contain',
        'mask-size': 'contain',
      }}
    />
  );
};
