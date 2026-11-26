# The nav drawer's glass — the background and border that were signed off

The phone nav drawer's surface. It was arrived at by iteration on a scratch route — `/labs`, since
deleted, whose write-up is [`phone-nav-upgrade.md`](phone-nav-upgrade.md) §5 — and every one of its
five declarations is load-bearing in a way the class list does not show, which is why it is written
down rather than left to be re-derived.

**Where it lives:** `src/components/layout/Sidebar.tsx`, on the `<nav>`, scoped `max-md:` — i.e. below
768px. From `md` to `lg` the same panel keeps `.glass-panel`'s own card material; from `lg` it is the
rail in the flow. This file describes the PHONE surface only.

---

## The declarations

```
max-md:bg-transparent!               /* no fill at all */
max-md:backdrop-blur-[14px]!         /* the whole surface */
max-md:border!                       /* 1px, all four sides */
max-md:border-border!                /* …in --color-border */
max-md:shadow-[8px_0_24px_rgba(var(--primary-rgb),0.1)]!
```

plus the geometry it sits in, which is the DESKTOP card's and is not `max-md:` at all:

```
max-lg:left-2                                    /* 8px from the leading edge */
max-lg:top-[max(1rem,var(--safe-top))]           /* 16px, or the notch, whichever is larger */
max-lg:bottom-[max(1rem,var(--safe-bottom))]     /* 16px, or the home indicator */
max-lg:w-[280px] max-lg:rounded-4xl max-lg:px-4 max-lg:h-auto
```

## Why each one is what it is

**`bg-transparent!` — no fill.** The panel is a sheet of glass over the page, not a card with a
translucent lining. Everything the reader sees through it is the page's own background and content,
blurred. This is the one declaration that makes the material read as glass rather than as a lighter
panel, and it is why the blur has to be strong (below).

**`backdrop-blur-[14px]!` — and 14 is not a taste.** It is byte-for-byte the phone toolbar's
scroll-edge strip (`Toolbar.tsx`, `max-md:after:backdrop-blur-[14px]`), which is now the only other
surface carrying it — the third, a slide-over on the deleted `/labs`, is where the figure was settled.
The two frost the page identically because they share the number, not because two numbers agree. Plain `blur()` with no `saturate`/`brightness`: the glass tokens in
`styles/index.css` (`--glass-control-blur`, `--glass-dropdown-blur`) are a different material —
saturated and brightened — and they do not match the strip.

What is deliberately NOT copied from the strip is its one-ended `mask-image`. That mask exists to fade
a 68px band above a pinned bar; on a full-height panel it fades the blur away down its own height.
`mask-image` + `backdrop-filter` on one element is also thin ice in WebKit — a value it declines to
parse drops the mask and filters the whole box, which is a defect `Toolbar.tsx` records at length.

**`border!` + `border-border!` — one hairline, mapped around the box.** `--color-border` is the
semantic token whose own comment in `styles/index.css` says it matches `.glass-panel`'s edge, and
`html.dark` redefines it (0.6 → 0.12 white). So ONE declaration is correct in both themes, where a
`border-white/40` would only be correct because the dark block happens to list that exact variant.

**The shadow is cast along the INLINE axis.** The colour is `.glass-panel`'s own —
`rgba(var(--primary-rgb), 0.1)` — so it follows the palette rather than being a grey literal. Only
the geometry differs: `8px 0 24px` instead of `0 2px 4px`, because a panel that arrives from the
leading edge is lit from that side. This is the one figure in the set that has no step on the scale to
take: every step on Tailwind's shadow scale is biased downward, which is the case the size rule leaves
to a bracket.

**Every one of the five needs `!`.** `.glass-panel` is a plain class emitted AFTER Tailwind's
utilities, so a variant cannot beat it on source order — that is the same reason `@utility unglass`
exists and carries `!important` on all six of its declarations.

---

## Two ordering traps, both measured in the built sheet

Equal-specificity `!important` declarations are decided by EMISSION order, and Tailwind's order is not
the class list's. Both of these produced a green build and a wrong surface:

1. **`shadow-none!` beside the arbitrary shadow cancels it.** The pair was written as "cancel the
   card's shadow, then set ours"; the built sheet emits the arbitrary value at ~90898 and
   `shadow-none` at ~91194, so the panel shipped with no shadow at all. There is no cancel now: one
   `!important` shadow replaces `.glass-panel`'s non-important one, which is all that was needed.
2. **A trailing-only border needs `border-0!` to be emitted before `border-e!`.** It was (~90066 then
   ~90157), so the edge survived — but nothing in the source says so. That arrangement is gone now
   that the border is four-sided, which removes the dependency rather than documenting it.

The check that catches both, run against the BUILT sheet rather than the source:

```bash
npx vite build
python3 - <<'PY'
import glob
src = open(glob.glob('dist/client/assets/*.css')[0]).read()
for sel in [r'.max-md\:border\!{', r'.max-md\:border-border\!{', r'.max-md\:bg-transparent\!{',
            r'.max-md\:backdrop-blur-\[14px\]\!{']:
    print(f'{sel:38} @{src.find(sel)}')
PY
```

A `-1` is the failure to look for: a Tailwind class that does not compile emits NO rule, and the panel
then simply keeps `.glass-panel`'s card material with a green build and a green `check-css`.

---

## The scrim behind it

Below `md` the scrim is `max-md:bg-transparent` — invisible, but still there. The element is not
deleted because the fill is the least of what it does: it carries `data-scroll-lock` (the document
cannot scroll behind an open drawer) and it is what a tap outside the panel lands on. It keeps its 20%
black from `md` up, where the drawer is a tablet's card over a page it should read as sitting above.

## What a closed panel must clear

With the card inset from the leading edge and a shadow reaching ~32px past its trailing edge, the
closed transform has to travel further than the panel is wide. Minus-its-own-width is exactly the
width, which leaves the inset ON SCREEN as a strip of blurred glass with a hairline down it — reported
as "an extra glass nav div on the left" when the inset was 16px. The closed value is
`-translate-x-[calc(100%+3rem)]`: 280 + 48 clears the 8px inset and the shadow's reach with room, and
it stays correct if the inset moves again (it has, three times).

## Two things left open

- **the two vertical insets are `max(1rem, …)`, not a flat 16px.** On a viewport with no safe area they
  ARE 16px; on an iPhone they are the safe area, because a flat 16 tucks the card's corner under the
  clock (a `fixed` box does not inherit the safe-area padding `body` pays). The desktop card this is
  copied from uses the same expression. The leading inset needs no such guard and is a plain 8px —
  `--safe-left` is 0 in portrait, the only orientation this drawer has. The figures went 16/16/16 →
  8/12/16 → 8/16/16 over three rounds of review, each time on instruction;
- **the shadow is one-sided while the border is four-sided.** Consistent with a panel that arrives
  from the left, and arguably wrong for a card. Deleting the `shadow-[…]!` line restores
  `.glass-panel`'s own even `0 2px 4px` and is the whole change.
