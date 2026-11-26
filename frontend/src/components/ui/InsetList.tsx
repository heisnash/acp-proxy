import type { Component } from 'solid-js';
import { Show, Switch, Match } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

/**
 * The inset-grouped list — what `/settings` looks like on a phone.
 *
 * The BAR that used to live at the bottom of this file is the shell's own top bar now, and it is
 * every route's bar rather than this list's: the sticky offset, the blur strip and the collapsing
 * title were general from the start and `/settings` was merely the only page that had them.
 * This file is the list and nothing else.
 *
 * ── It lives in `components/ui/`, and why ─────────────────────────────────────
 *
 * It was page-local under `components/settings/` in v1, on the grounds that neither
 * prototype had a settings page shaped like this, so paying the verbatim-copy cost bought
 * nothing. Both prototypes have one now. The three copies would drift the moment one of
 * them was tuned, and `md5sum` across `components/ui/` is the only mechanism this repo has
 * for noticing that — so the cost is worth paying and the folder is gone.
 *
 * ── What it is a port of ──────────────────────────────────────────────────────
 *
 * design-lite's `/settings` on a phone, which is iOS 26's `insetGrouped` list. The
 * metrics below were measured off that screen rather than chosen, and the ones that look
 * arbitrary are the ones that matter:
 *
 *   · 3.25rem (52px) minimum row height, growing for a second line;
 *   · a 40px gap between cards WITH a heading and 18px WITHOUT — which is one rule, not
 *     two: the heading's own `my-[0.7rem]` plus its line box IS the larger gap, so a card
 *     with no heading has to pay the 18px itself;
 *   · 1.125rem (18px) card radius, `bg-white/70`, and 16px of inset from the screen edge —
 *     which the shell's own `p-3` pays 12px of, so the root adds the last 4. The radius is
 *     a deliberate exception to this project's "only panels take the large radii" rule,
 *     since every other card here is `rounded-3xl`;
 *   · a hairline between rows, inset past the icon so it starts under the label;
 *   · 14px group headings, 13px captions under a card, 12px in the page footer.
 *
 * Those came off the deployed reference with `getComputedStyle`, and two of them were
 * wrong when they came off an earlier screenshot instead: the radius read as 10px and the
 * caption as 11px. Measure the live thing.
 *
 * This is a PHONE layout and only that: the page renders it below Tailwind's `sm` (640px)
 * and the rail-and-cards layout at every width above, so none of these numbers has to hold
 * at a width it was not measured at. Which is why there is no `sm:` anywhere in this file.
 *
 * ── Every alpha used here has a dark counterpart ──────────────────────────────
 *
 * `styles/index.css` inverts a FIXED SET of Tailwind white/black alpha utilities for
 * `html.dark`, and it lists them BY EXACT SELECTOR — `.bg-black\/5` and
 * `.hover\:bg-black\/5:hover` are two separate entries. So a surface here may only use an
 * alpha already in that set, in the variant it is listed for. `bg-white/70`,
 * `border-white/40` and `hover:bg-black/[0.03]` qualify; `active:bg-black/5` and
 * `before:bg-black/5` do not, and the second of those shipped an invisible separator in
 * dark mode before it was measured. The two escapes are a theme colour
 * (`bg-primary/[0.06]` for the press wash, correct in both modes) and a `color-mix()` off
 * `--text-primary` for the separator, which is what the shared stylesheet's own table
 * rules do.
 */

export const InsetGroup: Component<{
  /** The light heading above the card. Its absence is what earns the 18px top gap. */
  heading?: string;
  /** The caption under the card — the one place a paragraph of consequence belongs. */
  foot?: JSX.Element;
  class?: string;
  children: JSX.Element;
}> = (props) => (
  <section class={cn(!props.heading && 'mt-[1.125rem]', props.class)}>
    <Show when={props.heading}>
      {/*
        `font-bold` at 14px, which is a deliberate step AWAY from the reference's 400. The
        reference gets away with a quiet heading because its groups are short and obvious;
        these carry a tenant's vocabulary — "People & access", "Tenant information" — and a
        bold one gives the eye a place to land when scanning past nine cards. It still
        cannot compete with the row labels, which are 17px.

        No horizontal padding of its own. The heading's text aligns with the CARD'S LEFT
        EDGE, which is what the reference does and what makes a column of cards, headings
        and captions read as one margin instead of three.
      */}
      <h2 class="my-[0.7rem] text-sm font-bold leading-tight text-text-muted">{props.heading}</h2>
    </Show>

    <div class="overflow-hidden rounded-[1.125rem] bg-white/70 backdrop-blur-xl">{props.children}</div>

    <Show when={props.foot}>
      <p class="mt-[0.6rem] text-13 leading-relaxed text-text-muted">{props.foot}</p>
    </Show>
  </section>
);

/**
 * One row. Four shapes, and which one you get is decided by the props:
 *
 *   · `href`/`onClick` → tappable, with a chevron;
 *   · `control`        → holds a switch, and does not navigate;
 *   · `value` alone    → read-only, no chevron, no press feedback;
 *   · `value` + `href` → the common case, and the reason this component exists.
 *
 * That last one is the rule for this page: **if the setting has one current value, that
 * value belongs on the first screen.** A row reading `Language  English ›` answers the
 * question without a tap; a row reading `Language ›` makes the reader open a screen to find
 * out what they already chose. The detail screen is then for changing it, not for
 * discovering it.
 *
 * ── The link is a plain `<a>`, and that is a v2 change, not a downgrade ───────
 *
 * v1 rendered `<A>` from `@solidjs/router`. Router v2 has no `A` export at all: the router
 * intercepts clicks on ordinary in-app anchors, and gives each one `aria-current`,
 * `data-active` and `data-pending` as the navigation runs. So a link is `<a href>` and its
 * states are CSS (`data-[active]:…`) rather than the `activeClass` prop v1 threaded
 * through. `useLinkState()` is the programmatic form for a component that needs the
 * booleans rather than the styling.
 *
 * This row uses none of the three — a settings row's "active" state is the screen you are
 * already on, and it is not rendered — but the same rewrite is what every nav link in
 * `components/layout/` goes through, and getting it wrong is silent: `<a>` still navigates
 * with a full page load if the router is not there to intercept it, which looks like a slow
 * app rather than a broken one.
 */
export const InsetRow: Component<{
  icon?: string;
  /**
   * Leading content in place of `icon` — an avatar, a swatch, a brand mark.
   *
   * A slot rather than a wider `icon` union, because the caller owns the SIZE: the account row
   * carries a 40px avatar where a row glyph is 22px, and a component that has to guess which of
   * those it was handed will guess wrong on the third case. `icon` stays for the common one so
   * nine cards out of ten pass a string.
   *
   * It does NOT move the separator's inset — see `rowClass` below, which keys that off `icon`
   * for a stated reason.
   */
  leading?: JSX.Element;
  label: string;
  /** A second line under the label — state, not a description. */
  caption?: string;
  /** The current value, on the trailing edge. */
  value?: JSX.Element;
  /** A control that lives IN the row (a `Toggle`). Excludes `href`/`onClick`. */
  control?: JSX.Element;
  href?: string;
  /**
   * Marks `href` as leaving the application: `target="_blank" rel="noreferrer"`.
   *
   * A boolean rather than a `target` passthrough, because there are exactly two cases and the
   * second one is a mistake — a settings row that opens a same-tab navigation to another origin
   * discards whatever the reader has open here. `rel="noreferrer"` travels with it rather than
   * being the caller's to remember; it also implies `noopener`, so the new document cannot reach
   * back through `window.opener`.
   */
  external?: boolean;
  onClick?: () => void;
  /**
   * What the trailing edge promises, which is not always "a screen":
   *
   *   · `push`  — a chevron. Opens a screen you come back from. The default for any row
   *     that is tappable at all;
   *   · `sheet` — the platform's popup-button glyph. Opens a sheet in place, so the reader
   *     does not leave and there is nothing to come back from;
   *   · `none`  — for a row that opens a dialog, or destroys something. A chevron there
   *     promises a screen and delivers a decision.
   */
  affordance?: 'push' | 'sheet' | 'none';
  /** Renders the label red. For the one row on the page that destroys something. */
  danger?: boolean;
  /** Anchors a sub-screen's back link, so returning lands on the row you left. */
  id?: string;
}> = (props) => {
  const tappable = () => !!props.href || !!props.onClick;
  const affordance = () => props.affordance ?? (tappable() ? 'push' : 'none');

  /*
   * A FUNCTION, where v1 held the same JSX in a `const`.
   *
   * JSX is eager in Solid: `const body = (<>…</>)` builds those DOM nodes at setup time,
   * for every row, whichever branch below ends up rendering — and the three branches share
   * one node set, so the element is silently moved rather than re-created if the row ever
   * changes shape. Calling it inside the branch that wins builds it once, where it is used.
   */
  const body = () => (
    <>
      <Show when={props.leading}>
        <span class="shrink-0">{props.leading}</span>
      </Show>

      <Show when={props.icon}>
        {(icon) => (
          /*
            Inline `font-size`, because `.material-symbols-outlined` sets 24px and wins over
            the utility `size` emits — a documented property of this icon system, and `Logo`
            sets its size inline for exactly the same reason. 22px is the reference's row
            glyph.

            The accessor also removes v1's `props.icon!`: the non-null assertion was there
            only because `Show`'s narrowing did not reach the child, which the callback form
            fixes properly.
          */
          <Icon
            name={icon()}
            class={cn('shrink-0', props.danger ? 'text-red-500' : 'text-text-muted')}
            style={{ 'font-size': '22px' }}
          />
        )}
      </Show>

      <span class="min-w-0 flex-1">
        <span class={cn('block truncate text-17 leading-tight', props.danger ? 'text-red-500' : 'text-text-primary')}>
          {props.label}
        </span>
        <Show when={props.caption}>
          <span class="mt-0.5 block truncate text-xs text-text-muted">{props.caption}</span>
        </Show>
      </span>

      {/*
        `shrink-0` AND a max width. Without `shrink-0` the value is the first thing to
        collapse and a two-word setting renders as "3 d…"; with it and no cap, a long value
        pushes the chevron off the row instead. The cap is a percentage of the ROW's content
        box — not of the viewport — which is the part that bites: 45% here measured 139px on
        a 320px screen and truncated a value that fit.
      */}
      <Show when={props.value}>
        <span class="max-w-[60%] shrink-0 truncate text-15 text-text-muted">{props.value}</span>
      </Show>

      <Show when={props.control}>
        <span class="shrink-0">{props.control}</span>
      </Show>

      <Show when={affordance() !== 'none'}>
        <Icon
          name={affordance() === 'sheet' ? 'unfold_more' : 'chevron_right'}
          class="-me-1.5 shrink-0 text-text-muted opacity-50"
          style={{ 'font-size': '20px' }}
        />
      </Show>
    </>
  );

  /*
   * The separator is a `::before` hairline, not a `border-t` and not the card's `divide-y`.
   * Both of those draw edge to edge, and this one has to START AT THE LABEL — the inset is
   * what makes a column of rows read as one list instead of a stack of slabs, and it is the
   * single most recognisable thing about the reference. `first:before:hidden` rather than a
   * border on every row but the last, so a group can be composed conditionally without the
   * caller tracking which row ended up first.
   */
  const rowClass = () =>
    cn(
      'relative flex w-full items-center gap-3 px-4 py-2 min-h-13 text-start transition-colors',
      'before:absolute before:top-0 before:end-0 before:h-px first:before:hidden',
      // Mixed from the THEME's own text colour, not `before:bg-black/5`.
      //
      // `styles/index.css` inverts a fixed set of black/white alpha utilities for
      // `html.dark`, and it lists them by exact selector — `.bg-black\/5` and
      // `.hover\:bg-black\/5:hover` are two entries, so `before:bg-black/5` compiles to a
      // third selector that matches neither. Measured: `oklab(0 0 0 / 0.05)` on a dark
      // card, i.e. an invisible separator, with nothing to catch it. Deriving from
      // `--text-primary` inverts with the theme for free and is what `.table th` in that
      // same stylesheet already does.
      'before:bg-[color-mix(in_oklab,var(--text-primary)_8%,transparent)]',
      // 50px = the row's 16px padding + a 22px glyph + the 12px gap, i.e. exactly where the
      // label starts. Not a round number, and it should not be one.
      //
      // A `leading` slot gets the plain inset instead of a second measurement. Its width is the
      // caller's (an avatar is 40px, a swatch 16), so there is no figure this file could name
      // that would be right — and a row with custom leading content is the row that opens a
      // group, where the separator above it is hidden anyway.
      props.icon && !props.leading ? 'before:start-[3.125rem]' : 'before:start-4',
      tappable() && 'hover:bg-black/[0.03] active:bg-primary/[0.06]',
    );

  /*
   * `Switch`, where v1 nested two `Show`s with fallbacks. Three mutually exclusive shapes
   * are what `Switch` is for, and the nesting had already made the read order backwards —
   * the innermost fallback was the DEFAULT case. Same output, and the fourth shape (a
   * tappable row that both navigates and calls back) is now visibly not supported rather
   * than accidentally resolved by nesting order.
   */
  return (
    <Switch
      fallback={
        <div id={props.id} class={rowClass()}>
          {body()}
        </div>
      }
    >
      <Match when={props.href}>
        {(href) => (
          <a
            id={props.id}
            href={href()}
            /* `undefined`, not `''`/`false`: an empty `target` attribute is still an attribute,
               and `target=""` is treated as `_self` by some engines rather than ignored. */
            target={props.external ? '_blank' : undefined}
            rel={props.external ? 'noreferrer' : undefined}
            class={rowClass()}
          >
            {body()}
          </a>
        )}
      </Match>
      <Match when={props.onClick}>
        {(onClick) => (
          <button id={props.id} type="button" class={rowClass()} onClick={() => onClick()()}>
            {body()}
          </button>
        )}
      </Match>
    </Switch>
  );
};
