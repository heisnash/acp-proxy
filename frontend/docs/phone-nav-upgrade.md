# The phone nav drawer, upgraded — from a pushing screen to the desktop's card

What changed below `md`, what deliberately did **not**, and what is left of the mechanism that was
removed. Read `glass_nv_bg.md` beside this for the material (the fill, the blur, the border) on its
own; this file is about the shape, the behaviour and the migration. §5 is the one section about
something that is NOT in the code: the `navOverlay` switch and the two overlays tried with it, all
removed after review, kept here so the next person proposing the same thing starts from what happened.

**The one-sentence version:** the phone's drawer IS the desktop's panel now — the same inset glass
card, floating over a page that keeps its toolbar — and its CONTENT is exactly what the pushing
drawer's was, settings glyph at the top and no tenant card at the foot.

---

## 1. The content is unchanged, and that is the point

This upgrade is about the panel's shape. Everything inside it is what the push drawer already had, so
a reader who used the old one finds nothing moved:

| | push drawer (before) | floating card (now) |
| --- | --- | --- |
| brand row | logo + wordmark, settings glyph at the trailing end | **identical** |
| **settings glyph, top-right** | present below `md` (`md:hidden`) | **present, same place, same 44px target** |
| primary nav | full width rows | identical |
| sections | the only scroller | identical |
| **tenant ("teams") card** | **hidden below `md`** (`max-md:hidden`) | **hidden below `md`** |
| **close button, at the foot** | **hidden below `md`** | **hidden below `md`** |
| nav rows dismiss the drawer | yes | yes |

The two removals in that table are the same decision they always were, and it is worth restating
because it looks like an omission: the CLOSE button has nothing to add on a phone, where the scrim
beside the panel is a dismiss target the width of the screen and the first thing a reader tries; and
the TENANT card is a two-line identity block whose destination a phone already reaches through
`/settings`, whose first card IS the account. What stands in for both is the settings glyph at the top
of the panel — the only thing that footer carries which a phone could not otherwise reach.

The glyph's SURFACE went bare for one round and came back: it is `glass-control glass-control-hover`
again, which is the class the phone bar's own circles and capsules are drawn with — so the panel's
control and the bar's are one material rather than two that resemble each other. Taking the class
matters beyond the look: its hover and press states are inside it, because it is emitted after
Tailwind's utilities and a `hover:bg-white/70` on the same element would lose on source order. The 44px
box never changed through any of it — a phone target is 44px whether or not it is painted.

## 2. What the shape does now

| | push drawer (before) | floating card (now) |
| --- | --- | --- |
| box | edge-to-edge, full height, no radius | inset **8px leading, 16px top and bottom**, `rounded-4xl` |
| at rest | off-canvas by its own width | **`display: none`** |
| surface (`md`–`lg`) | `.glass-panel` (fill + blur 20px + 4-sided border) | no fill, `backdrop-blur-[14px]`, 4-sided hairline, rightward shadow |
| surface (below `md`) | — | **nothing: `max-md:unglass`** — no fill, no blur, no border, no shadow; padding is inline-only, **8px leading / 16px trailing / 0 top and bottom** |
| what moves | the whole content column, **toolbar included**, by 280px | the PAGE only, by **289px**; the bar holds still |
| the toolbar while open | unchanged, travelling | **title, tools and the leading control all hidden** |
| scrim | 20% black | invisible below `md`, still there |
| open / close | CSS transition on the column | `@starting-style` in, `closing()` window out |

**Below `md` the surface was taken off entirely, on instruction, and that row is newer than the rest of
this file.** No fill, no blur, no hairline, no shadow — the box keeps its insets and its
280px, and the nav's rows sit directly on the page's aurora. What separates the panel from the page is
no longer the panel's own material but the CONTRAST beside it: the page is pushed and put behind glass,
the strip under the nav is not. That is why the overlay's leading edge was moved to meet this box in the
same pass (§5's 273 + `ps-4` split) — with no border of its own, a gap between the two reads as a seam
rather than as air. It is also what makes the page's blur safe now: with no surface of its own, this
panel has nothing to sample and cannot frost the page's frost a second time, which is exactly how §5's
first overlay attempt failed.

`max-md:unglass` is the whole cancel and the only correct form of it: the two `backdrop-filter`
declarations have to land in ONE rule block, and two arbitrary-property utilities put them in two, which
`check-css` fails on purpose.

The padding is separate because it is not glass, and below `md` it is on the INLINE axis only:
`max-md:py-0!`, `max-md:ps-2!`, `max-md:pe-4!` — 0 on the block axis, 8px leading, 16px trailing.
**The asymmetry is the interesting part.** The box already sits 8px in from the screen's leading edge —
that is its inset — so 8px of padding on that side puts the nav's rows 16px from the SCREEN, while the
trailing side, with no inset to lean on, pays the full 16px itself. The leading figure is half because
the box has already paid the other half, and both sides therefore land 16px from the screen edge. Zero
on the block axis is unchanged, so the brand row starts at the box's own top edge; nothing lands under
the notch, because below `lg` the safe areas are paid by the insets (the `max()` on the vertical pair)
rather than by padding.

Three non-overlapping properties rather than a blanket cancel plus overrides: `py-*` sets
`padding-block` and `ps-*`/`pe-*` set the two `padding-inline` longhands, so nothing in the trio
competes with anything else in it. A shorthand cancel with two sides re-added beside it would be
shorthand against longhand at equal specificity with `!important` on both, decided by Tailwind's
emission order rather than by the class list. All three keep the `!` to beat the base's `pt-6 pb-3` and
the drawer band's own inline padding; an important declaration beats a normal one whatever the order,
which makes it robust rather than lucky. Logical properties throughout, matching everything else
directional in that file.

**The drawer's vertical rhythm below `md` is a PROP, not a constant.** `Sidebar` takes
`phoneGap?: 3 | 4 | 5 | 6` — scale steps, so 12/16/20/24px — and one number drives all three of the
panel's block-axis gaps: under the brand row, above the section scroller, and between sections. They are
one rhythm rather than three decisions, and a caller given three knobs can put the panel out of step with
itself.

Three things about the shape of it are the transferable part:

- **the default is 6, i.e. no step-down.** The desktop rail's own figure, so a consumer upgrading the
  template sees exactly what it saw before, and the app opts in. `Layout` passes 4 for this app;
- **it is a UNION, and the classes are a literal map.** Tailwind's scanner reads source TEXT and never
  runs the module, so a class assembled from the number at runtime is a class with no rule behind it —
  the attribute lands, the margin does not, the build is green. Every candidate is written out in a
  `Record` keyed by the union, which also makes an out-of-range step a compile error at the call site
  rather than a missing margin at runtime. `6` is written out too rather than mapped to an empty string,
  so the map has one shape and "no override" cannot be read as "override somebody forgot";
- **it is not forwarded from a route, and that is the shell rule.** Chrome that changes shape per page is
  the one thing a shell must not do; a nav whose rhythm differed between two screens would read as a
  rendering bug. One decision, made once, in `Layout`.

Three of the rows above need their reasoning kept, because each one was reverted at least once on the
way:

**The bar holds still, and the page moves.** The first attempt moved the whole column and was reported
against on the device: a desktop drawer floats over a page that stays where it is, header included, so
a card floating over a page it has also shoved sideways is a third behaviour matching neither. The
push therefore targets the page wrapper inside the column, not the column.

**289px = 8 + 280 + 1.** The card's leading inset, its width, and 1px between its trailing edge and the
content. It has been 16px of gap, then 8, then 1 — each on instruction, and each time only that term
moved. Anything below 288 puts the page under the card.

**That 289 is now paid in two parts: a 273px translate plus the box's own 16px `ps-4`.** The CONTENT
lands where it always did; what moved is the BOX, 16px further left than the text in it, so the frost and
the glass edge drawn on it meet the drawer instead of standing the shell's gutter off it. The padding is
gated on the open marker — ungated it would indent every phone screen 16px on one side at rest — and the
price of that is a reflow while the drawer is open, since the box keeps its width and the padding takes
16px from the content. Leaving the translate at 289 and moving only the pseudo (`after:-start-4`) lands
the same pixels with no reflow, and is the change to make if the re-wrap is ever visible enough to
matter.

**`display: none` needs a window at each end.** Off-canvas was already invisible, but an off-canvas box
is still a box: in the tab order, in the accessibility tree, and a `backdrop-filter` the compositor
accounts for. Hiding it on the same tick as the state change would delete the box before it could
travel, so the exit waits on `closing()` (320ms against a 300ms transition) and the entrance comes
from an `@starting-style`. Two traps live in that pair:

- **`starting:max-lg:…` does not compile; `max-lg:starting:…` does.** The variant order matters and the
  wrong one emits NOTHING — a silent no-op, which is the failure mode of every Tailwind class that
  does not exist;
- **the starting style MUST be media-scoped.** `@starting-style` also applies to an element's FIRST
  render, and the desktop rail has a `translate` transition at rest — unscoped, every desktop page load
  would slide the rail in from off-screen.

## 3. One attribute pair is the whole state

`Sidebar` writes `data-nav-shown` while the drawer is open and `data-nav-hiding` for the 320ms it
takes to leave. Everything else reads them:

- `Layout` — the page's 289px slide, and the transition, which exists **only** while one of the two is
  present. That is not tidiness: a transform-like transition at rest promotes the element to its own
  compositing layer, and a `backdrop-filter` inside a promoted layer samples the layer instead of the
  page. It cost the phone toolbar its translucent iOS status band once, and every glass card on the
  page sits inside the box that slides;
- `Toolbar` — the title, the trailing tools and the leading control, all through one constant
  (`HIDE_WITH_NAV`), because the selector has to reach up and across: the drawer is the previous
  SIBLING of the content column, and the bar is inside that column;
- `Sidebar` itself — `display: none`, through `closing()`.

**Why not a `group` on the shell row**, which would read better than a 60-character selector:
`group-has-*` matches ANY `.group` ancestor, so one at the shell level silently widens every page's own
`group-has-[…]` variants. This repo already has a defect on record from exactly that — a
`group-has-checked:` that matched a tab row.

**The cost, stated:** with the leading control hidden too, a phone has exactly ONE dismissal gesture —
tapping beside the panel. That target is the full width of the page and always present, but it is
invisible (the scrim is `max-md:bg-transparent`) and the panel's own close button is hidden with the
footer. If that proves too thin, the cheapest fix is dropping `HIDE_WITH_NAV` from the `menu` branch of
`Toolbar`'s leading control alone: a control that toggles is also a control that closes.

## 4. What was removed, and the one thing that was not

Removed from this app, with nothing left behind:

- `Sidebar` no longer writes `data-nav-open` / `data-nav-closing`, and no longer reads the shared
  drawer-width token;
- `styles/index.css` no longer carries the push — the `@media (width < 48rem)` rule pair keyed on those
  attributes, its `prefers-reduced-motion` cancel, and the `@theme` token are all gone. A banner
  comment stands where they were, saying what they did and where the write-up is;
- verified in the BUILT sheet rather than the source: `data-nav-open`, `data-nav-closing` and
  `nav-drawer-w` all count **0**, while `data-scroll-lock` (1), `data-panel-lock` (17),
  `data-nav-shown` (14) and `data-nav-hiding` (10) are untouched. Those first two are neighbouring
  mechanisms that live in the same part of the sheet and must survive the cut.

**`styles/index.css` is therefore byte-identical in all three apps again, and the rule is gone rather
than conditional.** `idaas` and `lakehouse` took this whole upgrade in the same pass: their `Sidebar`,
`stores/ui.ts` and (for idaas, which had no divergence of its own) `Layout` and `Toolbar` are the
template's files, lakehouse took the two deltas by hand because its copies carry ~130 lines each of
its own, and both had the push removed from their sheets.

One thing lakehouse inherits rather than chooses: it defaults `phoneShape` to `false`, so below `md`
its bar is the DESKTOP shape and the two phone branches never render. Of the four sites the blanking
class sits on, only the TITLE is reachable at that width — its search, notifications and avatar keep
their place while the drawer is open. The template has the same asymmetry on the one route that forces
the same shape (`/404`).

The trap the removal leaves behind, for whoever gives a console the old drawer back: the writer of
`data-nav-open` is in an app's own `Sidebar`, while the rule that reads it was here — so a blind
`cp design/src/styles/index.css prototype/<console>/src/styles/index.css` deletes that console's push
silently, with a green build and a green `check-css`. Migrate the drawer first and delete the rule
with it, or copy the other way. The check prints the WRITERS, so a comment mentioning the attribute
does not count:

```bash
grep -rln 'data-nav-open=' prototype/*/src --include='*.tsx'   # today: nothing
```

## 5. The `navOverlay` switch — tried, and REMOVED

**None of this section is in the code.** The switch, both overlays tried under it, and the scratch
route that hosted them (`/labs`, a copy of `/cards`) were all deleted once the experiment finished.
It is written down because the idea is an obvious one to have again — "open the drawer but leave the
page alone" — and because two of the three things it ran into are traps rather than opinions.

It was an opt-in second mode, one prop on `Layout`, passed by that one route and nothing else:

```tsx
// the whole of the opt-in, as it was
<Layout showHeader navOverlay …>
```

### What it changed, and it was exactly one thing

| | default | `navOverlay` |
| --- | --- | --- |
| the page while the drawer is open | slides **289px** right | **does not move** |
| the scrim | invisible below `md`, 20% black from `md` up | **identical** |
| anything drawn over the page | nothing | **nothing** |
| the card, its material, its insets, its animation | — | **identical** |
| the bar's title, tools and leading control | hidden | **hidden — identical** |

That last row is deliberate and was confirmed against the built sheet, because it is the one a reader
would expect to differ: the blanking rule is keyed on `data-nav-shown` ALONE and carries no `:not()`,
so it fires in both modes. Only the translate is excluded.

### The mechanism was one attribute and one `:not()`

- `Sidebar` takes `overlay?: boolean` and, when set, publishes **`data-nav-overlay`** beside the two
  markers it already writes. That attribute has no other reader;
- `Layout`'s push class gains a `:not([data-nav-overlay])` inside the same arbitrary variant, ahead of
  the `~ [data-shell-content] > &` it already carries. The translate utility itself is described rather
  than quoted here: Tailwind's scanner reads source TEXT and does not know prose from a class list, so a
  spelled-out distance in this file emits a rule for it — the figure has changed twice since, and each
  quote left behind is a dead rule in the shipped sheet.

So the two modes are **mutually exclusive in CSS rather than by agreement** — a page cannot end up
both frosted and shoved, and no JavaScript decides which. The transition rules are left keyed on the
markers alone: an element that never moves does not care that it is allowed to animate.

Retiring it was the three edits that shape predicted: the prop, the attribute and the `:not()`. The
check that it was complete is worth copying for any shell option — `Layout.tsx` went back to being
BYTE-IDENTICAL to `idaas`'s copy and `Sidebar.tsx` to differing only by its wordmark, so "the mode
is gone" is a `diff` rather than a claim. (Promoting it instead would have been the mirror: move the
flag into `Layout` and delete the `:not()`.)

### Two overlays were tried over the page, and both are gone

The mode arrived with a sheet of glass laid over the content, and neither version survived review:

1. **`.glass-panel` — the header's own glass**, white 45% over `blur(20px)`, from a flat 48px below the
   top (the nav card keeps its own 16px inset, so the sheet started 32px lower and left the status band
   and the bar's first row clear). Reported as **too white**, and the reason was mechanical rather than
   a matter of taste: the sheet was `z-30` and ran the full width UNDER the panel, the panel is `z-40`
   and is itself a `backdrop-filter` — so the panel was sampling the white sheet and frosting it a
   second time;
2. **transparent + `backdrop-blur-[14px]`, starting at `start-72`** (288px, the card's own trailing
   edge) so it only touched the area beside the nav. Closer, and still dropped: the ask settled on the
   page being left alone entirely.

What is left is the smaller thing, and the scrim went back to the single class list every app shares —
which is also why `Sidebar`'s scrim is once again byte-identical to the two consoles' copies.

**Two traps those attempts left on record**, both worth keeping because neither is visible in a diff:

- **`.glass-panel` is a plain class, so it takes no Tailwind variant.** `max-md:glass-panel` emits NO
  rule at all — silently — which is why the frost had to be gated by a JS media signal
  (`createWideShell()`, the same 48rem the shell switches on) exactly as `Toolbar` does for its `panel`
  prop. The first version was scoped `lg:hidden` like the scrim it replaced and so turned the TABLET
  drawer's deliberate 20% dim into a frost at 768–1023px — a behaviour nobody asked for;
- **`inset-x-0` is a shorthand.** Overriding one side of it with a longhand (`start-72`) is decided by
  Tailwind's emission order, not by the class list. The fix is not to override: put `end-0` in the base
  and set the inline start explicitly in each branch, so there is nothing to race.

### The scratch route's own article had to give way too, and that took measuring

With the mode on, `/labs`' own leading panel opened over an article that stayed VISIBLE, so the lower
half of the screen read as opaque prose behind frost — where `/cards` shows the bare page gradient.
The difference was NOT the card's material, and assuming it was would have sent the fix to the wrong
place: measured at 393px, both pages' article cards compute `background-color: rgba(0, 0, 0, 0)` and
`backdrop-filter: none`, and the middle column is pixel-identical between them (four samples down
x=200, Y/U/V equal to three decimals). What `/cards` had and `/labs` lacked was one class:

```
max-md:group-has-[[data-panel-start]:checked]:invisible
```

i.e. the article gives way to the LEADING panel exactly as it already did to the trailing one. Verified
live afterwards: on both routes the article goes `visible → hidden` when its panel opens, and beside
`/labs`' 288px panel the pixels are the page's own gradient (212–217) rather than prose. The cost is
stated in the file: that panel's blur now has only the gradient to work on, which is a thinner effect
than frosting text.

### A third treatment of the page DID land — it was a dim for one round, and it is a BLUR again now

"The page is left alone entirely" above was true for one round and is no longer, and this subsection has
now been wrong twice. The sequence: two glass overlays were rejected (above), a 20% black dim shipped in
their place, and the dim has since been replaced by a blur — **which is not a reversal of §5's
rejections, because it is not either of the things they rejected.**

Three differences, and they are the whole argument:

- **it is on the PAGE'S OWN BOX, not a separate sheet.** Both rejected attempts were an overlay element
  laid over the content. This is an `::after` on `Layout`'s content wrapper — the same box the translate
  is on — so there is no sheet to lay, nothing to position against the card, and no second element whose
  extent has to be kept in step with the push;
- **it travels with the push.** That is also why it is not the scrim ELEMENT: that one is `position:
  fixed`, so extending anything it paints below `md` would cover the 289px strip the page has just
  vacated — the canvas the drawer floats on, which is not the thing being put out of reach;
- **the drawer no longer samples it.** Rejection 1 failed mechanically rather than aesthetically: the
  sheet was `z-30` and ran the full width UNDER a `z-40` panel that is itself a `backdrop-filter`, so
  the panel frosted the sheet a second time and the result read as too white. That cannot happen now —
  the drawer's surface was removed below `md` in the same session (`unglass`: no fill, no blur, no
  border, no shadow, no radius, with inline-only padding beside it), so below `md` the panel is a bare
  list of rows with nothing to sample and nothing to double.

The material is the phone toolbar's own scroll-edge treatment: a `backdrop-filter` and nothing else, no
fill of any kind, far LIGHTER than the bar's strip — 4px against 14px.

**The brief for that figure is legibility, not depth, and it is the second value tried.** The covered
page should stay recognisable — its cards, its columns, its colours — while not a word of it can be read.
It took five values, and the last is the second. 24px first, one step the other way, on the reasoning that a whole page slab should
read as one layer further back than a single line of content passing under a pinned bar; that turned the
page into an unrecognisable wash, which is the opposite of what the push is for. Then 8px. Then 4px, asked
for as "twice as transparent" — which on this construction means half the radius, because there is no
separate opacity knob: with no fill, the perceived opacity IS the radius, so "more transparent" and "less
distorted" are one adjustment rather than two. Then 3px, chosen by looking at 4px on a screen — and then back to 4px, to be on the step. The push
says "there is a layer over this screen", the frost says "and you cannot use it", and neither has to say
"and you may not see it".

**It ended back ON the scale, at the bottom step.** 3px shipped for one round as a bracket — the blur
scale bottoms out at 4px, so below that the only choice is an arbitrary value — and then went back to the
step, because 1px of radius is not worth a value that needs a standing justification. (The size rule does
cost less here than it does for a width, and the reason is worth knowing rather than assuming: a
spacing-derived width has NEIGHBOURS and stops agreeing with them the next time the scale is retuned,
while a blur radius aligns with nothing. That is an argument for allowing a bracket when one is needed,
not for preferring it.) The trade the value accepts is worth stating so nobody reads it as a miss: at 4px
a heading is often still a guessable shape at this app's 14–17px sizes. The steps up are 8px, then 12px —
the last one before the bar's own value.

```
max-md:after:absolute max-md:after:z-30 max-md:after:backdrop-blur-xs
max-md:after:inset-x-0 max-md:after:bottom-0 max-md:after:-top-24
max-md:after:border-s max-md:after:border-s-border
max-md:after:opacity-0                                /* → 100 on [data-nav-shown] */
```

Six things in that are load-bearing, and four of them are traps this repo has hit before:

- **there is no fill at all, and that is what makes it theme-proof.** A tint would need a dark-mode
  counterpart, and a low-alpha black applied through this pseudo is not one of the selectors the
  `html.dark` block lists — the block lists SELECTORS, so a pseudo-element variant is a different one
  from the bare class, which is the documented trap that made a hairline drawn that way invisible on dark
  cards. A filter tints nothing, so there is nothing to invert and no second appearance to keep in step;
  it is also why the background-clip reset the dim needed (to keep its fill out from under the 1px
  border) is gone with it. **Two measured defects point at a blur in this position, though — Chromium's
  mirrored backdrop resample on a full-viewport scrim, and WebKit's rule that a filter inside a promoted
  compositing layer samples the layer rather than the page, which this wrapper is while it carries a
  translate. `Layout.tsx` states both at length, including the symptom to look for and the honest note
  that neither has been re-checked on hardware since the change;**
- **`relative` is unconditional.** The pseudo needs a positioned ancestor; `max-md:relative` would give
  a page's stray absolute child one containing block on a phone and another on a desktop, i.e. a defect
  that exists at one width. `/landing` is the only route with page-level absolutes and it renders
  outside `Layout`, so nothing here changed;
- **`z-30` is a floor, not a flourish.** Page content reaches `z-20` (the `/settings` card that lets a
  `Select` escape its own `backdrop-filter` stacking context) and the drawer is `z-40`, so the frost
  covers one and stays under the other. `pointer-events-none` hands the tap to the transparent scrim
  below, which is what still closes the drawer;
- **the hairline is glass for free now.** The edge is 1px of `--color-border` — the same token the drawer
  card maps around its four sides — and while there was a fill it needed a background-clip reset, or the
  20% black composited through a 60%-white hairline and greyed it. A filter has nothing to composite
  through a border, so that reset is gone and the edge is unconditionally itself;
- **it overshoots the top by 96px**, because this wrapper starts BELOW the bar and an overlay clipped to
  it left a sharp strip across the top of an otherwise unreachable screen. 96px clears every phone bar here (the
  pinned shape is `min-h-12` plus its own padding), so the overshoot leaves the viewport instead of
  drawing a second edge, and `z-30` is what puts it over a pinned bar (`max-md:z-20`, whose own
  scroll-edge blur strip is `-z-10` under that) rather than beneath it. Two mechanics: the column's
  `overflow-x-clip` clips ONE axis, so upward overflow paints — `Toolbar`'s strip has always relied on
  that from the same box, at `-top-[68px]` — and the sides are written out rather than overriding
  `inset-0`, because a longhand beating a shorthand is decided by Tailwind's emission order (the
  `inset-x-0` / `start-72` trap two sections up);
- **the transition is gated on the marker pair** exactly as the translate's is, and `motion-reduce`
  needs its own `after:` twin: a variant list is a selector list, and the pseudo is not the element.

One consequence to know before judging it on a screenshot, and it is a per-width answer: the box's
leading edge is `gutter + 273`, so at `sm`–`md` it is exactly 289 — the 1px gap — and the hairline shows
in it, while below `sm` it is 285, i.e. 3px BEHIND the drawer's trailing edge at 288. There the overlay tucks
under the card and the hairline is hidden by it (`z-40` over the overlay's `z-30`), which is the "no lit
strip between the two" the split was made for. If the hairline should be visible at 393px as well, the
translate is 277 there rather than 273. The trailing side is still inset by the gutter and costs nothing,
being off-screen while the drawer is open.

---

## 6. Three traps this upgrade hit more than once

All three are the same shape — a build step that reads TEXT — and all three produced a green build:

1. **Tailwind's scanner does not know a comment from a class list.** Naming a deleted utility in prose
   keeps emitting its rule. It happened four times here (`-mt-[68px]`, `pt-[68px]`,
   `max-md:-translate-x-full!`, and a `width:var(--nav-drawer-w)` that outlived the token by one
   build). Describe a class in prose; do not spell it.
2. **A class that does not exist emits nothing at all.** No warning, no error — the element simply keeps
   whatever it had. Every claim in this document about a class was checked against
   `dist/client/assets/*.css`, not against the source.
3. **A wrong asset URL does not 404.** The SPA fallback answers `200` with `content-type: text/html`, so
   a grep over "the live JS" can come back empty because it searched an HTML page. Content-type-check
   every fetch, and keep a positive control in any such check: a control that comes back ABSENT means
   the harness is broken, not the code. That is how a CSS parser bug was caught here — an escaped
   apostrophe in `.after\:content-\[\'\'\]:after` swallowed the rest of the sheet, and two "ABSENT"
   results were vacuous.
