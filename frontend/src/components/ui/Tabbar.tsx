import type { Component } from 'solid-js';
import { For, Show, untrack } from 'solid-js';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/translate';
import { Icon } from './Icon';
import { NotificationBadge } from './Badge';

/**
 * Tabbar — bottom-anchored NAVIGATION for a surface that has no sidebar.
 *
 * ── Read this first: it is not for the console shell ──────────────────────────
 *
 * Android states the ban twice, verbatim — "*Never use the navigation rail and navigation bar
 * simultaneously*" and "*Avoid using two navigation components on the same screen*" — with one
 * exception, a MODAL drawer, "because it is not present until it is summoned"
 * (`docs/design-language.md` §6.8).
 *
 * This shell already spends that budget: the phone drawer and the desktop rail are ONE component at
 * two widths, and `createWideShell()` returns one answer, so a bottom tab bar underneath them would be
 * a second simultaneous navigation affordance. **A `Tabbar` here is for a surface that has no
 * `Sidebar`** — a signed-out flow, a public or marketing surface, an embedded panel, a kiosk. Adding
 * one to a route that renders inside `Layout` is the mistake this paragraph exists to prevent, and no
 * gate can catch it.
 *
 * ── Navigation, not actions — and the TYPE says so ───────────────────────────
 *
 * Apple's prohibitions on the tab bar are unusually hard: **2–5 tabs**, avoid overflow, "**don't
 * disable or hide tab buttons**" ("if a section is empty, explain why"), and "**use a tab bar to
 * support navigation, not to provide actions**" (§5.4). Three of those are enforced here rather than
 * merely written down:
 *
 *   · `href` is REQUIRED on an item. There is no action-only form, so a page action cannot be put in
 *     this bar without inventing a destination for it — page actions stay in `Toolbar`'s
 *     `ButtonGroup`, which is where this repo's phone shape already puts them.
 *   · there is no `max`, no spill and no `more_horiz`. `ButtonGroup` has all three deliberately, and
 *     this component must not: overflowing a tab bar means hiding a destination, and a destination the
 *     reader cannot see is one they cannot know exists. Six items render as six items.
 *   · there is no `iconOnly` mode, for the same reason — a tab's label is not decoration, it is the
 *     name of the place.
 *
 * The 2–5 range is the one rule with no structural enforcement available, so it is a dev-only warning
 * below. `import.meta.env.DEV` is statically false in a production build, so the branch and its string
 * are dropped from the bundle.
 *
 * ── Why plain `<a href>` and not the router ──────────────────────────────────
 *
 * `components/ui/` may not import the router (CLAUDE.md's three layers), and it does not need to:
 * `@solidjs/router` intercepts clicks on same-origin anchors, so a plain `<a href>` navigates
 * client-side inside an app that has a router and works as an ordinary link in one that does not.
 * `components/layout/Sidebar.tsx` is written the same way, which is the precedent rather than a
 * coincidence. The caller passes `active` because only it can read the location; `onSelect` is beside
 * `href` for the things a caller may also want to do on the way out (dismiss an overlay, record the
 * choice), never as a substitute for it.
 *
 * ── The one place this file departs from §21's PureCSS-first rule ─────────────
 *
 * Selection here is driven from JS (`props.active === item.id`) rather than by a `:checked` selector,
 * and that is not the defect §21 describes. `SegmentedTabs` can be pure CSS because its state IS a
 * form control the browser holds; a tab bar's state is the URL, and there is no selector for "this
 * anchor is the current route". The framework cost the convention exists to avoid — an update held
 * until a pending async read settles — cannot bite either, because the thing that changed is the
 * route, and the whole page is arriving with it.
 *
 * ── One tree, two presentations, no media-query signal ───────────────────────
 *
 * Below `md` it is a floating capsule across the bottom of the screen; from `md` it is a vertical
 * capsule against the leading edge. Those are the same tree at two sizes — a `<nav>` of N anchors,
 * each an icon over a label — so the switch is `max-md:`/`md:` and not `createWideShell()`. The rule
 * this repo states for the choice is that JS is for two different TREES, and a flex direction is not
 * one.
 *
 * `md` is deliberate and it is this repo's number rather than the platform's: Android swaps bar for
 * rail at **600**, and §6.1 records that our chrome boundary is 168px later at 768 because that is
 * where `/settings`' layout changes and where the whole bar shape is decided. A new component asks
 * *which boundary am I crossing* rather than inventing a width — this one crosses the chrome
 * boundary, so it takes `md`.
 *
 * ── The three figures, all shipped constants ─────────────────────────────────
 *
 *   64px  the bar's height — Android's short `NavigationBar` (the older one is 80) [FP-src, §6.8]
 *   96px  the rail's width — Android's COLLAPSED rail, same section
 *   11px  the label — the nearest step on our scale (`text-2xs`) to Apple's tab label
 *
 * The bar is not full-bleed: it is inset 12px and `rounded-full`, which is iOS 26's own shape (a
 * capsule floating clear of the display edges with content peeking through) and is what lets it wear
 * `.glass-control` unaltered — that class draws a border on all four sides, which is right for a
 * floating capsule and wrong for a band welded to the bottom of the screen. `.glass-control` is also
 * the correct material rather than the nearest one: its own comment says it exists for a surface that
 * sits over PAGE CONTENT scrolling underneath it, which is exactly Apple's "items rest on a Liquid
 * Glass background that allows content beneath to peek through".
 *
 * ── The caller owes it one class ─────────────────────────────────────────────
 *
 * Both presentations are `position: fixed`, so the bar contributes no layout and content would scroll
 * under it — including the last row of a list, which is then unreachable. `TABBAR_INSET_CLASS` is the
 * padding that answers for it and is exported beside the component so the two figures cannot drift
 * apart; put it on the scrolling content, not on `<body>`.
 *
 * ── Deliberately not here ────────────────────────────────────────────────────
 *
 * **Minimize-on-scroll.** iOS 26 can shrink a tab bar to a pill on scroll and re-expand it on the
 * reverse, and it is **opt-in** there (`tabBarMinimizeBehavior`) rather than a default. §8 puts it
 * after this commit.
 *
 * **A filled glyph for the active tab**, which is how iOS draws selection. It is not available: the
 * pinned font is the package's **wght-only** build (750 kB against 4 MB for the axis-complete file,
 * and then cut to ~2% of that), so it carries no `FILL` axis — the stylesheet's `.filled` class sets
 * `font-variation-settings: 'FILL' 1` and, in these three apps, does nothing at all. Selection is
 * therefore a tint plus a wash. The substitute that IS available if the tint reads too weakly is the
 * `wght` axis, which the cut kept: an inline `font-variation-settings: 'wght' 600` on the active glyph.
 * It is not shipped because it has not been looked at on hardware.
 */

/**
 * The padding a `Tabbar`'s content owes it, since both presentations are `fixed`.
 *
 * 88px below `md` (64 bar + 12 inset + 12 clearance) plus the home-indicator inset, and 120px of
 * inline-start padding from `md` (96 rail + the same two 12s). Exported as a const in the manner of
 * `DataTable`'s `ACTIONS_COLUMN_CLASS`: a class STRING rather than a wrapper component, because a
 * wrapper would put the caller's list inside a component's children — and CLAUDE.md records that a
 * `<For>` passed as a component's children does not track reliably under Solid 2, measured, on three
 * routes.
 *
 * The inline-start half assumes the content it is applied to spans the viewport, which is true of the
 * surfaces this component is for (they have no sidebar — that is the premise). A surface with its own
 * leading column should place the rail itself instead of using this.
 */
export const TABBAR_INSET_CLASS = 'max-md:pb-[calc(5.5rem+var(--safe-bottom))] md:ps-30';

export type TabbarItem = {
  /** Matched against `active`. Not rendered — the label is what the reader sees. */
  id: string;
  /** Always visible. A tab bar has no icon-only mode, because a label is the name of a place. */
  label: string;
  icon: string;
  /**
   * Required, and the requirement is the point: an item with no destination would be an action, and a
   * bottom bar carrying actions is a toolbar. See the header.
   */
  href: string;
  /** Beside the navigation, never instead of it — dismiss an overlay, record the choice. */
  onSelect?: (event: MouseEvent) => void;
  /** An unread count on a destination. `0` and `undefined` both draw nothing. */
  badge?: number;
};

export const Tabbar: Component<{
  items: TabbarItem[];
  /** The active item's `id`. The caller reads the location; this layer may not. */
  active: string;
  /** The `<nav>`'s accessible name. Two navigation landmarks with one name are indistinguishable. */
  label?: string;
  class?: string;
}> = (props) => {
  if (import.meta.env.DEV) {
    /*
     * `untrack`, because this is a DIAGNOSTIC and not a subscription.
     *
     * Reading a reactive prop in the component body is exactly what Solid 2's `[STRICT_READ_UNTRACKED]`
     * warning is for, and this line was emitting it — six times on one page, from a caller whose `items` are
     * built with `.map()` over translated labels.
     *
     * Worth recording what the warning does NOT mean, because it was reported to me as "those labels will not
     * re-render on a language change" and that is false: the render path is `<For each={props.items}>`, which
     * tracks, so the map re-runs and the labels update. The stale read is confined to this count check, whose
     * answer nobody stores and which is about the SHAPE of a call site rather than about a value on screen —
     * a component handed a different number of tabs has been rewritten, not re-rendered.
     *
     * So the fix is to say that, rather than to make the diagnostic reactive. A `createEffect` here would
     * re-warn on every unrelated change to the array's contents, which is a console that cries wolf.
     */
    const n = untrack(() => props.items.length);
    if (n < 2 || n > 5) {
      console.warn(
        `Tabbar: ${n} items. Apple's range is 2–5 — one tab is not a choice, and more than five ` +
          `cannot be reached with a thumb. Every item still renders: hiding a destination is the one ` +
          `thing this component refuses to do.`,
      );
    }
  }

  return (
    <nav
      aria-label={props.label ?? tr('tabbar.label', 'Sections')}
      class={cn(
        'fixed z-40 flex rounded-full glass-control p-1',
        /* The phone capsule: inset 12px on three sides, clear of the home indicator. */
        'max-md:inset-x-3 max-md:bottom-[calc(0.75rem+var(--safe-bottom))] max-md:h-16',
        /* The rail. `inset-y-3` + `h-fit` + `my-auto` centres a fixed box with NO transform — which
           matters here rather than being tidiness: this element carries the `backdrop-filter`, and a
           transform-like transition on a box holding one is what cost the phone bar its translucent
           status band on iOS (CLAUDE.md). There is no transition on it either way; using auto margins
           means there is not even a static transform for the next reader to wonder about. */
        'md:start-3 md:inset-y-3 md:my-auto md:h-fit md:w-24 md:flex-col md:py-2',
        props.class,
      )}
    >
      <For each={props.items}>
        {(item) => {
          const selected = () => item.id === props.active;
          return (
            <a
              href={item.href}
              onClick={(event) => item.onSelect?.(event)}
              /* `page`, not `true`: `aria-current="page"` is the value for a link to the document you
                 are already on, and it is what makes the tint legible to a reader who cannot see it. */
              aria-current={selected() ? 'page' : undefined}
              class={cn(
                /* `min-h-11` is the 44px floor even though the bar is 64 tall: the floor has to be on
                   the element that RECEIVES the tap, or it is a claim about a container. `flex-1` with
                   a zero basis divides the bar evenly in the row form and does nothing in the column
                   form, where the height is the content's. */
                'relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1',
                'transition-colors duration-150 motion-reduce:transition-none',
                selected()
                  ? /* A wash, not a bordered container: `IconHolder` inside a shared capsule is
                       Apple's bordered-symbol defect (a tinted circle drawing a container inside a
                       container), and the same argument applies to a tinted circle inside this one. It
                       is the accent rather than `bg-black/5` because a black alpha would need an entry
                       in the stylesheet's `html.dark` block to invert, and an unlisted variant there
                       measures as invisible with a green build.
                       Any alpha step is safe here now. This comment used to warn that only 10, 15 and
                       20 followed the theme and a neighbouring step would silently pin the wash to
                       blue; the five tokens the theme store owns are declared `@theme inline` in the
                       stylesheet, so every step and every variant reads `var(--primary)`. The one
                       remaining difference between 10 and, say, 8 is which mix produces it — the
                       hand-written exception block still owns 10/15/20 in sRGB, while everything else
                       is Tailwind's oklab `color-mix()`. Indistinguishable at a 10% wash. */
                    'bg-primary/10 text-primary'
                  : /* NOT `text-text-secondary hover:text-text-primary`, and the reason is now ONE
                       thing rather than two. `.text-text-*` carries the theme crossfade as a
                       `transition` SHORTHAND, unlayered and therefore beating `@layer utilities`
                       outright — so wearing one of those classes would reset the `transition-colors
                       duration-150` above to `color 0.3s`. That is the `TextField` trap CLAUDE.md
                       records, and it is still live.
                       The other half is fixed and the note is kept because the fix is recent: the
                       variant form used to compile to `var(--color-text-primary)`, a static #0f172a in
                       every theme and on every background — near-black text hovering on a dark page —
                       because the block pointing those utilities at the runtime tokens listed BARE
                       selectors. `@theme inline` covers the variants now, so `hover:text-text-primary`
                       would be the right COLOUR and the wrong transition. Reading the runtime token
                       directly is what CLAUDE.md prescribes for the same problem in SVG text, and it
                       still dodges the one that is left: no `.text-text-*` class to match. */
                    'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              {/* `relative` for the badge, which positions itself at `-top-0.5 -right-0.5`. The glyph
                  takes no `font-size`: 24px is what `.material-symbols-outlined` already declares, and
                  24 is the figure both platforms use for a tab icon — the one place in this repo where
                  that override is the wanted value rather than a nuisance. */}
              <span class="relative grid place-items-center">
                <Icon name={item.icon} />
                <Show when={item.badge}>
                  <NotificationBadge count={item.badge} />
                </Show>
              </span>
              {/* `text-2xs` is 11px. Not `truncate`: a clipped destination name is the "hidden tab"
                  prohibition arriving through typography, so a long label wraps and the bar grows. */}
              <span class={cn('text-2xs leading-tight text-center', selected() && 'font-semibold')}>
                {item.label}
              </span>
            </a>
          );
        }}
      </For>
    </nav>
  );
};
