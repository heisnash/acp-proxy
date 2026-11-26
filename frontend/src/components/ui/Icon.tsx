import type { Component } from 'solid-js';
import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

interface IconProps extends JSX.HTMLAttributes<HTMLSpanElement> {
  /** A Material Symbols glyph name, or one of the BRAND_ICONS keys below. */
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  filled?: boolean;
}

const sizeMap = {
  xs: 'text-[14px]',
  sm: 'text-[16px]',
  md: 'text-[20px]',
  lg: 'text-[24px]',
  xl: 'text-[28px]',
};

// ── Brand icons ───────────────────────────────────────────────────────────────
// Material Symbols ships no GitHub/GitLab glyph, so these names resolve to the
// real brand marks in public/assets/icons/ instead of the icon font.
//
// They are painted as a CSS mask over `bg-current`, NOT as an <img>: an <img>
// cannot inherit `currentColor`, whereas a mask paints the surrounding text
// colour through the glyph — so a brand icon picks up `class="text-primary"`,
// hover states and light/dark automatically, exactly like a font icon.
// The SVGs are margin-free (viewBox trimmed to the glyph's bbox), so
// `mask-size: contain` fills the box edge-to-edge without distorting the mark.
//
// Add more brand marks by dropping an SVG in public/assets/icons/ and adding a
// line here — every call site (`<Icon name="…" />`) works unchanged.
const BRAND_ICONS: Record<string, string> = {
  // `BASE_URL`-prefixed, not a leading slash. A domain-absolute path 404s the moment
  // the app is served from a sub-path (GitHub Pages at `user.github.io/repo/`), and a
  // failed CSS mask fails SILENTLY: `background-color: currentColor` with no mask paints
  // a solid coloured square where the brand mark should be, which reads as a styling
  // bug rather than a missing file.
  github: `${import.meta.env.BASE_URL}assets/icons/github.svg`,
  gitlab: `${import.meta.env.BASE_URL}assets/icons/gitlab.svg`,
};

// Box sizes mirroring sizeMap's font sizes 1:1, so a brand icon lines up with a
// font icon of the same `size` when the two sit side by side in a row.
const brandSizeMap = {
  xs: 'size-[14px]',
  sm: 'size-[16px]',
  md: 'size-[20px]',
  lg: 'size-[24px]',
  xl: 'size-[28px]',
};

/**
 * The keys this component consumes, listed once.
 *
 * `omit()` replaces v1's `splitProps`, and the difference is worth stating because it
 * changes how every component in this directory is written. `splitProps` returned TWO
 * proxies and the component read its own props off the first one (`local.name`); `omit`
 * returns only the REST, so the component reads `props.name` directly and the list below
 * exists solely to keep consumed keys from being spread onto the DOM element. One less
 * indirection, and — the part that actually mattered here — no risk of reading a prop off
 * `local` that was never listed, which silently yields `undefined` rather than failing.
 *
 * `as const` so the tuple's literal types reach `omit`'s `K extends readonly (keyof T)[]`
 * and a key removed from `IconProps` becomes a compile error here rather than a no-op.
 */
const CONSUMED = ['name', 'size', 'filled', 'class'] as const;

export const Icon: Component<IconProps> = (props) => {
  const rest = omit(props, ...CONSUMED);

  const brandUrl = () => BRAND_ICONS[props.name];

  /**
   * Does the caller give this icon an accessible name?
   *
   * If so it is MEANINGFUL — the only thing conveying something, like a bare `⋮` button —
   * and must stay in the accessibility tree. If not it is DECORATIVE, sitting beside text
   * that already says the same thing, and must be hidden.
   *
   * Read off `props` rather than declared as a prop so that `aria-labelledby` and a
   * caller's own `role` work too, and so no existing call site has to change. In v1 this
   * had to read the `rest` proxy, because `splitProps` was the only thing holding the
   * unconsumed keys; `props` carries everything, so the indirection is gone.
   */
  const named = () => props['aria-label'] !== undefined || props['aria-labelledby'] !== undefined;

  return (
    <Show
      when={brandUrl()}
      fallback={
        /*
         * ── The glyph NAME is the text content, and that is unavoidable ────────────
         *
         * Material Symbols resolves `inventory_2` to a glyph through a font LIGATURE, so
         * the name has to be in the element's text. It cannot be moved to an attribute
         * without switching every call site to codepoints.
         *
         * What that costs, and what is done about each:
         *
         *   · **A screen reader would announce "inventory 2".** `aria-hidden` when the icon
         *     is decorative — which is almost always, since it nearly always sits beside
         *     text saying the same thing. A caller that gives the icon an `aria-label`
         *     (a bare `⋮` button) is declaring it meaningful, so it stays exposed and gets
         *     `role="img"` instead.
         *   · **`translate="no"`.** Chrome's page translation happily rewrites `inventory_2`
         *     into another language, which does not match any ligature — so the glyph
         *     silently becomes literal text mid-sentence. This is a real failure on a
         *     console that ships a Chinese locale and will be auto-translated by visitors
         *     who do not know it has one.
         *   · **`innerText` still contains the name.** `aria-hidden` does not remove text
         *     from `innerText`, which respects CSS visibility only. So a test that scrapes
         *     `document.body.innerText` will keep seeing glyph names; that is a property of
         *     the font, not a defect, and assertions should select elements rather than
         *     scrape text.
         *
         * ── And the name is invisible to the icon SUBSETTER, for the same reason ────
         *
         * A glyph name written in TypeScript cannot be found by a tool that scans markup —
         * the same shape as a `` `px-${n}` `` class Tailwind never emits. This app ships the
         * whole wght-only font rather than a per-route subset, so nothing breaks here; if a
         * subset is ever cut, the names have to come from somewhere the scanner reads.
         */
        <span
          aria-hidden={named() ? undefined : 'true'}
          role={named() ? 'img' : undefined}
          translate="no"
          /*
           * The glyph name is a TEXT CHILD, which is how Material Symbols is meant to be
           * used — and this is the second answer to the same question.
           *
           * ── What the attribute version was for, and why it went ────────────────────
           *
           * It was `data-icon={name}` with `content: attr(data-icon)` on a `::before`,
           * to keep the name out of `innerText`, out of selections and out of the
           * clipboard: dragging across the sidebar used to copy
           *
           *     home | Overview | forum | Ask | table_rows | Explore
           *
           * Generated content is excluded from `innerText` by specification, so that
           * worked — in Chromium. **Ligature substitution inside CSS generated content is
           * not reliable across engines**: WebKit and Gecko have long histories of not
           * applying font features to `content` strings, and the icons were reported
           * rendering as their literal names on Safari. A glyph system that depends on an
           * unspecified corner of `content` is a glyph system that breaks on one browser
           * and looks fine in every screenshot taken on another.
           *
           * The text child forms the ligature in a real text run, which every engine does
           * support, and Google's own documentation shows it this way.
           *
           * ── What that costs, and what still guards it ──────────────────────────────
           *
           * `innerText` carries the name again. The clipboard mostly does not:
           * `select-none` below keeps the span out of a dragged selection in Chromium and
           * WebKit, which was the complaint that started this. `aria-hidden` keeps it out
           * of the accessibility tree (or `role="img"` names it properly when the caller
           * gave a label), and `translate="no"` keeps Chrome's page translator from
           * turning `search` into `busca`.
           *
           * A test that scrapes `document.body.innerText` will see glyph names. That is a
           * property of an icon FONT, and the fix belongs in the assertion — select
           * elements, not text.
           */
          class={cn(
            'material-symbols-outlined select-none',
            sizeMap[props.size || 'md'],
            props.filled && '[font-variation-settings:"FILL"_1]',
            props.class,
          )}
          {...rest}
        >
          {props.name}
        </span>
      }
    >
      {(url) => (
        <span
          /*
           * A mask has no text content, so the two hazards above do not apply — but the
           * accessible NAME does. This used to hard-code `aria-label={name}`, which
           * announced "github" on every decorative brand mark and, worse, IGNORED a
           * caller's own `aria-label` because `{...rest}` spread it before this line in
           * source order. Now the caller wins, and an unnamed brand icon is hidden like
           * any other decoration.
           */
          role={named() ? 'img' : undefined}
          aria-hidden={named() ? undefined : 'true'}
          class={cn(
            'inline-block shrink-0 align-middle select-none bg-current',
            brandSizeMap[props.size || 'md'],
            props.class,
          )}
          style={{
            // `-webkit-` first for each pair: the minifier collapses two declarations of
            // the same property-value shape and keeps the LAST one, so the standard
            // property must come second to survive. See `Logo.tsx` and the CSS notes in
            // CLAUDE.md — written the other way round, the mask is dropped and the mark
            // renders as a solid `currentColor` block.
            '-webkit-mask-image': `url("${url()}")`,
            'mask-image': `url("${url()}")`,
            '-webkit-mask-repeat': 'no-repeat',
            'mask-repeat': 'no-repeat',
            '-webkit-mask-position': 'center',
            'mask-position': 'center',
            '-webkit-mask-size': 'contain',
            'mask-size': 'contain',
          }}
          {...rest}
        />
      )}
    </Show>
  );
};
