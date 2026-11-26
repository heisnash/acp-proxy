# Bug fixes

One entry per defect that reached a deployed build, newest first. Each says what was **reported**,
what was **measured**, what the **fix** was, and the **commit** that carries it — so a reader can
`git show <id>` instead of reconstructing the change from the code.

What belongs here: a defect that shipped and was fixed, whose cause is not obvious from the diff.
What does not: a rule (those live in [`phone-adaptation.md`](phone-adaptation.md),
[`tailwind-v4-features.md`](tailwind-v4-features.md) and `CLAUDE.md`), or a fix whose reasoning is
already stated at the code it touches. When an entry produces a rule, put the rule in the file that
owns it and link to it from here — a defect explained in two places gets updated in one.

---

## 2026-08-25 — the dark canvas and the toolbar's dark-only band were both reverted, at the operator's instruction, and the status-band defect they were built to avoid is reopened

**Not a bug fix — the reverse.** Recorded here anyway because it undoes the two entries directly
below it and a reader following either of those forward needs to land here rather than think the
code still matches what they describe.

**The instruction.** Two changes: `html.dark .aurora` must not remove any background — no
`background-color: transparent`, no flattened `background-image` — it should paint a real
`background-color` and a real `background-image`, both resolving to dark's own canvas colour rather
than either being absent; and `Toolbar.tsx`'s phone bar must not carry a dark-only `z-index` or
background at all, so light and dark render the strip above the bar identically.

**The change.** `html.dark .aurora` now sets `background-color: var(--page-canvas)` (opaque, not
`transparent`) and `background-image: linear-gradient(var(--page-canvas) 0%, var(--page-canvas)
100%)` (an explicit two-stop flat gradient, not `none` — the file already computed to this value
via an unpositioned two-argument `linear-gradient()`, so the visible result is unchanged, only the
rule's own emptiness is). `Toolbar.tsx` loses the `max-md:dark:before:*` pseudo-element entirely —
the solid band, its `28px` fade and its `z-index: -1` all went with it. Dark's phone bar now shares
the same `::after` blur strip as light, unmodified.

**What this reopens, in the operator's own words: "总之深色模式下,不应该移除任何背景."** Both
reverted pieces were the fix for one real, hardware-reported defect (2026-08-24, directly below):
`backdrop-filter` cannot sample a `background-attachment: fixed` layer, and a masked element's own
backdrop is empty and composites black — so with a real, opaque fill behind it and nothing else,
the phone toolbar's scroll-edge strip rendered the status band as a hard black edge instead of a
blur. That investigation is not wrong; it is superseded here by instruction, not by a new finding.
The mechanism it documents is still true of this configuration.

**Not yet measured — this is the thing to check on a device before trusting either change.**
Chromium rendered every configuration in the 2026-08-24 investigation identically regardless of
whether the defect was present, so a Chromium screenshot after this entry proves nothing either
way. If the status band is hard-edged in dark mode again, that is this entry's mechanism doing
exactly what it is documented to do, and the next move is not a sixth background value — it is
deciding whether the earlier fix comes back, or whether the defect is accepted as the cost of a
background that is never removed.

---

## Where this session's three changes live

A file map, because two of the three are spread across files that are copied verbatim into the
consoles and one of them landed under a commit message that does not name it:

| what | files | commit |
| --- | --- | --- |
| dark status band | `src/components/layout/Toolbar.tsx` — the `max-md:dark:before:*` entries in the `<header>`'s class array | `139b617`, corrected by `1f254ce` |
| tabs pill offset | `src/components/ui/SegmentedTabs.tsx` (`fills` reads `--seg-fills`) **and** `src/styles/index.css` (three rules set it) | `c0bb5cd` |
| phone nav | `Sidebar.tsx` (`unglass`, the inline-only padding, `SidebarPhoneGap` + `PHONE_GAP`), `Layout.tsx` (the slab's classes, `<Sidebar phoneGap={4} />`), `Toolbar.tsx` (`HIDE_WITH_NAV`), `styles/index.css` (the three `@custom-variant`s, `--slab-edge-*`) | `8e18292` |

Two things that map does not say and a reader needs:

- **the tabs fix is TWO files and they must travel together.** `SegmentedTabs.tsx` without the
  stylesheet falls back to the old media-query path, i.e. to this same defect, silently;
- **`8e18292` is called `chore: add new sidebar`** and also carries unrelated `design-lite` work,
  `CLAUDE.md` and three docs. The phone-nav batch is in it, but `git log --oneline` will not tell you
  that. `git log -S'SidebarPhoneGap'` will.

Neither the dark band nor the tabs fix nor the phone nav has been copied into `prototype/idaas` or
`prototype/lakehouse` yet. `Toolbar.tsx`, `Sidebar.tsx` and `Layout.tsx` are hand-copied per app;
`SegmentedTabs.tsx` and `styles/index.css` are verbatim.

---

## 2026-08-24 — the dark theme's phone bar could not blur the status band, and four fixes missed

**Commit** — `139b617`, with `1f254ce` correcting its z-index one deploy later. Refuted attempts kept
on the record: `94e9cf3`, `619d017`, and `3c7e44f` (shipped, made light mode worse, reverted in
`c146235`).

**Reported.** On a phone, scrolling up, the light theme's toolbar blur reaches over the status bar as
intended. The dark theme showed a hard-edged band whose top was the bar's own edge, with sharp content
above it, sliding under the clock.

**Measured**, on an iOS simulator through Safari's Web Inspector, after four source-level guesses had
failed. Three probes, each eliminating one class of cause:

- painting the strip's pseudo solid red proved the BOX was right — it reached past the status bar to
  the top of the screen. So neither the 68px nor an ancestor clip was ever at fault, and the
  `overflow-x: clip` theory (which this repo's own comment asserted was safe, unverified on WebKit)
  was wrong for a different reason than expected;
- re-enabling the blur with the MASK REMOVED left the region above the bar sharp while the bar's own
  segment blurred. Then adding the mask back — on the element, and again split across a wrapper and a
  child — rendered the whole band BLACK. An element with a mask, or any ancestor with one, creates a
  Backdrop Root, and a `backdrop-filter` inside it can only sample what was painted within that root.
  That is nothing, so it composites black. **Splitting the two properties is the obvious fix and it
  does not work;**
- four stacked, mask-free blur bands still rendered the status band black, while a real element with
  an ordinary background behind them removed it. So a `background-attachment: fixed` background is not
  sampled either — which is what the four earlier attempts were all quietly relying on.

Also measured: a blur band at a z-index high enough to sample the page frosts the bar's own title and
controls, and one low enough to sit under them samples nothing. There is no value between the two.

**Fix — a downgrade, on the operator's call.** Dark paints `var(--page-canvas)` solid from the top of
the screen to `var(--safe-top)` on the header's `::before`, then fades to transparent over 28px into
the blur that does work over the bar's own box. The light path is untouched byte for byte. The colour
is the token the root's own background reads, so band and canvas cannot disagree; `--safe-top` decides
where solid ends, so a notched device and a flat one each get their own band.

**Then it shipped harsh, and the cause was one digit.** The band went out at `-z-10` where the browser
probe had verified `-1`. The blur strip on the same element's `::after` is itself at `-10`, and two
pseudos at one z-index paint in tree order — so `::after` painted over `::before` and put back the hard
edge the band exists to remove. `1f254ce`. **A number is only correct relative to the one beside it**,
which is the same shape as the icon-scale defect `CLAUDE.md` records.

**The rule it produced.** A comment claiming a value is "known to render correctly on hardware" is
worth nothing unless it says what was measured. The mask's comment said exactly that, recorded only
that a *two-ended* mask had been worse, and cost four rounds — because every reader, including four
agents, treated the mask as the one part not to question.

---

## 2026-08-24 — the collapsed tab pill sat left of its segment, growing with the index

**Commit** — `c0bb5cd`. Two files, and they must travel together.

**Reported.** At 1100px, in `/cards`' companion panel, the selection pill was narrower than the active
segment and offset to its left, so the label overflowed its trailing edge. The page's other two tab
presentations were fine.

**Measured.** `measure()`'s collapsed branch needs one boolean: does the row SPAN its container, so
each unselected glyph is a *share* of the free space, or does it shrink-wrap, so each is one glyph
width? It derived that from the viewport — `!matchMedia('(min-width: 48rem)')` — which names only one
of the two rules that make a collapsed track fill. `fill` also emits `w-full`, which spans at every
width. So JS used the shrink-wrap stride under a filled layout, and the error is
`i × (share − collapsedW)`: zero at slot 0 and growing with the index. On the real page, container
content box 286, `inner` 260: the browser laid out 84.25 / 91.48 / 84.27 while JS wrote slot 1 at 64.02
against a real 96.25 (−32.23px) and slot 2 at 120.03 against 178.30 (−58.27px).

The pill's WIDTH was never wrong — the checked label is `flex: 0 0 auto` and does not stretch, measured
`dw = 0.00` for all three. It only looked narrow because it was drawn at the right width in the wrong
place, which is why the screenshot read as two defects.

**Fix.** CSS owns the fact and JS reads it back: `--seg-fills` is set by three rules in
`styles/index.css` (including a new one for the `w-full` case), and `fills` reads it off the live
declaration. An unset flag falls back to the old query, so a tree that takes the primitive without the
stylesheet degrades to this defect rather than also losing the phone case.

**The rule it produced**, and it generalises past this component: JS must not re-derive a fact the
stylesheet already decides. One rule set answered "does this row fill", and the JS reconstructed it
from half of that rule set — which is a duplicate that can drift, not a computation.

---

## 2026-08-23 — `/cards`' phone panel covered the bar, so the iOS status band went opaque

**Commit** — see `git log -- design/src/routes/cards.tsx`. Long form:
[`fix-header.md`](fix-header.md) §1, which also carries the second defect in the same commit (an
anchor at the bottom of a scroller that annihilated its own animation range — §2).

**Reported.** On an iPhone, tapping `left_panel_open` on `/cards` turned Safari's status bar from
translucent to opaque; tapping a row on `/settings` — the same slide-in from the trailing edge — did
not. The ask was to make the two gestures identical, top pixels included.

**Measured.** At 393×852 with `--safe-top: 47px`, the difference was one number: a `/settings` section
screen starts at the shell bar's bottom (**123px**) and covers **0px** of chrome, while the companion
was `fixed inset-y-0`, i.e. it started at **0** and covered all 123 — the 47px status band, the 76px
bar, and the bar's 68px `backdrop-blur(14px)` strip with them — painting `var(--aurora-gradient-2)`
over the lot. A `backdrop-filter` shows the page through an element; something opaque on top of it is
not a bar that lost its transparency.

**Fix.** The panel starts at `calc(var(--safe-top) + var(--phone-chrome-h))` (a new token: the bar's own
76px / 84px at `sm`), paints nothing below `md`, and the article takes `invisible` while it is open so
the page's own gradient is the backdrop — the same thing the strip samples. The bar becomes a pushed
screen's bar (back arrow, the companion's name) through a signal that MIRRORS the checkbox; every pixel
of the panel is still pure CSS. After: `barTop 47, barBottom 123, first content 123` and an identical
strip, `body` and `html` on settings-root, settings-pushed, cards-closed and cards-open alike.

**The rule it produced**, in [`phone-adaptation.md`](phone-adaptation.md): a phone overlay must not
cover the shell's bar. It is the third defect in this family and the first whose cause was this
plain — the other two moved the strip's backdrop, or the strip, into a promoted compositing layer.

## 2026-08-23 — the iOS status band went opaque, because the backdrop had moved into its own layer

**Commit** `ebee090`. It is a deletion: `git show ebee090 --stat`.

**Reported.** From an iPhone, on a console built from this template: the header's overall layout looked
different from the template's, and *because of that* the status bar in iOS Safari was not transparent
enough. The ask was to make `/landing` and `/settings` at phone width — header, layout, body theme —
identical to the template's.

**Measured.** The header was not the difference. Every file in the phone bar's paint path, against
the template:

| file | result |
| --- | --- |
| `components/layout/Toolbar.tsx` | byte-identical |
| `styles/index.css` | byte-identical in every app here |
| `stores/theme.ts`, `stores/ui.ts` | byte-identical |
| `components/layout/Layout.tsx` | 11 lines, all comment |
| `Document.tsx` | 6 lines: a comment and `<title>`. Same `viewport-fit=cover`, same `theme-color` `#e7f3f9`/`#262629`, same pre-paint theme script |
| `routes/settings/…` | same shell config; only the subtitle KEY differs |
| `routes/landing.tsx` | no `Layout` in either app; same `.aurora-page` structure |

One file was left: a 241-line app-local stylesheet, the only one this repo has ever had. It reached
both routes because it reached `body`.

**Cause.** That file moved the backdrop — six radial gradients plus two hue-cycling glow blobs — onto
`.aurora-glow`, an element at `position: fixed; inset: 0; z-index: -1`, blanked `body`'s
`background-image`, and gave `body` `z-index: 0` to host it. `Toolbar`'s phone strip is a 68px
`backdrop-filter: blur(14px)`, and a filter samples its **backdrop root**: what is painted beneath it
in its own compositing context. On iOS a `position: fixed` element is promoted to its own compositing
layer, and a promoted layer is not in that root — so the strip had none of the backdrop to sample and
composited over `html`'s flat opaque `--aurora-gradient-2`. A solid band where the template shows the
gradient through.

This is the rule `CLAUDE.md` already carries — *a `backdrop-filter` inside a promoted compositing layer
samples the layer, not the page* — met from the other direction. It is equally fatal for the backdrop
CONTENT to be the thing in the separate layer, and that half was not written down.

**Fix.** Delete the stylesheet and the element. Nothing else: `index.css` already paints the backdrop
on `body`, and it was byte-identical there. Two things were given up on purpose and were named in
`App.tsx` beside where the element had been: the glow is buried under body's gradients again (so the
periodic magenta that arrangement bought is gone rather than reproduced — 12 units of frame-average
R−G swing buried against 35 on top), and `.aurora` is back on `background-attachment: fixed`,
reverting an unconfirmed attempt at a different device report.

**Verified** at 393px: no stray layer, six `radial-gradient`s on `body`, all six layers
fixed-attachment, `body` `z-index: auto`, the template glow running `hue` at `rgb(147,197,253)`, `html`
`rgb(231,243,249)`. One assertion is worth copying if this is ever guarded again:
`background-attachment` resolves per layer, so a `=== 'fixed'` test against the shorthand fails on
correct CSS.

**Honest limit.** iOS-only; Chromium does not reproduce it. What is proved is that the backdrop is the
template's and that the only iOS-specific mechanism in the path is gone. The band needs the device.

---

## 2026-08-22 — the page scrolled 24px further than its content, so the nav rail overshot the last card

**Commit** `2604a3f` — *"fix: the shell owns the bottom gutter — align the rail with the last card"*.
That commit also carries the session's shell work (its message lists it); `git show 2604a3f --
'*/routes/*' '*/components/layout/Layout.tsx'` is the fix itself.

**Reported.** On https://design.nx.run/records/data, scrolled to the very bottom, the last card
and the left nav's bottom edge did not line up, and the page seemed to scroll past its own content.
A screenshot showed the rail's rounded corner ending clearly below the card beside it.

**Measured**, at 1280×800 with the document scrolled to its end:

| | before | after |
| --- | --- | --- |
| `document.scrollHeight` | 997 | 973 |
| rail bottom (`nav`) | 981 | 957 |
| last card bottom | 957 | 957 |
| rail − card | **24px** | **0** |
| document below the rail | 16 | 16 |

So the rail was right and the CONTENT was 24px short: the column's box ended at 981 while its last
card ended at 957, and the extra 24px was scrollable emptiness under the card.

**Cause.** The shell's row pays the gutter on all four sides — `py-3 sm:py-4` on the row,
`px-3 sm:px-4` on the content column — and the sidebar's sticky height is derived from the same
figure (`calc(100dvh - 2rem - var(--safe-top) - var(--safe-bottom))`). That derivation is what makes
the rail's bottom edge and the content's last card land on the same line at the end of a long page.
Every route then added `pb-6` to its own content wrapper, which moved ONE side of that pair: the
content's bottom inset became 16 + 24 = 40px while the rail's stayed 16px. Two insets for one edge,
and the page grew by exactly the difference.

It was not one page's typo. **28 wrappers across the three apps carried it** — 9 in `design`,
11 in `idaas` and 8 in `lakehouse` (including the shared `components/lakehouse/TabShell.tsx`,
which covers its tabbed routes) — because the first page was copied into the next. The defect was
therefore visible at the foot of every long page in every app, which is also why nobody reported it
as a page bug.

**Fix.** Delete the page-level `pb-6` at every site and leave the bottom inset to the row, then
state the coupling where the padding lives (`components/layout/Layout.tsx`, above the row) so the
next page cannot reintroduce it as taste. The note names the rail's `calc()` explicitly, because the
two figures being the same number is the whole mechanism.

**Verified.** `railVsCard` 24 → 0 on `/records/data`, `/inbox` and `/`, with `scrollHeight` ending
exactly 16px below both boxes; at 393px the last card keeps the shell's 12px and no route gained
horizontal overflow. Two measurements that look like failures and are not: `/notifications` at 1280
does not scroll at all (its content is shorter than the viewport, so the viewport-tall rail ends
174px below the last card — there is nothing to align), and the phone `/settings` list ends 28px
below its last card because its colophon carries `mb-4`, which is the page's own spacing rather than
a wrapper's padding.

**The rule this produced** is in [`phone-adaptation.md`](phone-adaptation.md) §6: the shell owns the
gutter on all four sides; a page that adds its own bottom padding is moving one side of a derived
pair. The general form is worth more than the instance — any figure the shell derives another figure
from cannot be adjusted at one end only.
