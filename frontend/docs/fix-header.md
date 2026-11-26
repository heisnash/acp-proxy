# `/cards` — the header, twice: an opaque status band and a card that covered the bar

Two defects reported together on 2026-08-23, both about the same 76px of screen:

1. **on an iPhone, tapping `left_panel_open` turned Safari's status bar from translucent to opaque**,
   while tapping a row on `/settings` — the same gesture, the same slide-in from the trailing edge —
   did not;
2. **the article column had to open at the BOTTOM of its content**, and at that resting position the
   card must not cover the toolbar; only scrolling away from it may grow the card over the bar. The
   same has to hold for an anchor at the top, and the anchor has to be switchable from `more_vert`.

They are unrelated in cause and share this file because they share a page. §1 is the iOS one and is
the transferable half — **fixed and confirmed on the device on 2026-08-23**; §2 took a second round
after the first attempt shipped, and the three defects that round found are §2.2.

Everything below was measured on the built bundle in Chromium at 393×852 with `--safe-top: 47px` and
at 1440×800. The iOS half cannot be reproduced in Chromium at all — see §1.5.

---

## 1 · The status band — **fixed, confirmed on hardware**

The operator confirmed on the iPhone after the deploy: tapping `left_panel_open` now leaves the status
band translucent, and the gesture reads the same as tapping a `/settings` row. What follows is the
whole method, because the *cause* is the transferable part and this is the third variant of it in the
repo (§1.3).

### 1.1 The two actions, side by side

Both gestures push a screen in from the trailing edge. What differed is what the arriving screen
does to the top of the viewport.

| | `/settings` row tap | `/cards` `left_panel_open` (before) |
| --- | --- | --- |
| what arrives | an in-flow `<div>` inside `<main>` | a `position: fixed` `<aside>` |
| its top edge | the shell bar's bottom — **123px** | the viewport's top — **0px** |
| pixels of chrome it covers | **0** | **123** — the 47px status band, the 76px bar, and the bar's 68px blur strip with them |
| what paints the top band | `body`'s six aurora gradients, blurred by the bar's `::after` strip | the panel's own `background: var(--aurora-gradient-2)` — one flat, opaque colour |
| the bar while it is open | still there: back arrow, the section's name | gone, covered |
| how the reader gets back | the bar's back arrow | a second back chevron inside the panel |

"Pixels of chrome it covers" is the number the report was really about. The status band is translucent
**because** something is painting a blurred gradient into it; a full-screen overlay with a flat fill is
not a bar that lost its transparency, it is a different surface entirely.

### 1.2 Where the code was

`src/routes/cards.tsx`, the companion `<aside>`:

```
fixed inset-y-0 right-0 z-40 …
bg-[var(--aurora-gradient-2,#e7f3f9)] px-4 pb-[calc(1rem+var(--safe-bottom))]
translate-x-full group-has-[[data-panel-lock]:checked]:translate-x-0
```

`inset-y-0` is the whole defect: top **0**, i.e. above the bar, above the notch. The panel's own header
row then paid the safe area and painted the same flat colour, because it had to — it was the top of the
screen:

```
sticky … max-lg:top-0 max-lg:-mx-4 max-lg:px-4
max-lg:pt-[calc(0.5rem+var(--safe-top))] max-lg:pb-3
max-lg:bg-[var(--aurora-gradient-2,#e7f3f9)]
```

And the bar it covered, `src/components/layout/Toolbar.tsx`:

- `:911` — `max-md:sticky max-md:top-[var(--safe-top)] max-md:z-20`
- `:950` — the strip: `max-md:after:absolute max-md:after:inset-x-0 max-md:after:-top-[68px] max-md:after:-bottom-3 max-md:after:-z-10`
- `:983` — `max-md:after:backdrop-blur-[14px]`
- `:986` — the one-ended mask, `linear-gradient(to_top,transparent_0,#000_37px)`

The strip reaches **68px above** the bar precisely so the status band is inside it. Cover the bar and
that is what gets covered.

### 1.3 The mechanism, stated once

A `backdrop-filter` shows the page **through** an element. It cannot survive something opaque being
painted on top of it — there is nothing subtle here, and on iOS it is worse than on a desktop because
the band under the notch is the one place a reader reads translucency as a property of the *browser*
rather than of the page. So:

> **A phone overlay must not cover the shell's bar.** Whatever needs to slide in starts at the bar's
> bottom edge, and the bar keeps painting the top band for every screen in the app.

This is the third time this repo has met the same family of bug and the first time the cause was this
plain. The other two are worth knowing because they look identical from the device and are not:

- [`bug-fixes.md`](bug-fixes.md), the 2026-08-23 entry below this one — the backdrop CONTENT was moved
  into a promoted `position: fixed` layer, so the strip had nothing left to sample;
- `CLAUDE.md` §phone layouts — a `transition` on a transform-like property promoted the shell column,
  putting the strip itself inside a promoted layer.

All three end with a flat band on hardware and a correct band in Chromium.

### 1.4 The fix

Six changes, all in `src/routes/cards.tsx` except the token.

**a. the panel starts at the bar's bottom.** `inset-y-0` → `bottom-0` plus

```
top-[calc(var(--safe-top)+var(--phone-chrome-h))] md:top-0
```

`--phone-chrome-h` is new, in `src/styles/index.css`'s `:root` beside `--shell-chrome-h`:
`calc(2.75rem + 2rem)` = **76px**, and `calc(2.75rem + 2.5rem)` = 84px from `sm`, because the bar is
`py-4 sm:py-5`. It is the bar's own arithmetic — a 44px `ButtonGroup` row inside symmetric padding,
with `min-h-12` never biting.

The reason one length is enough at every scroll offset: the bar is `sticky top-[var(--safe-top)]` **and**
carries `-mt-3 sm:-mt-4`, which cancels the shell row's top padding. So its box starts at exactly
`var(--safe-top)` whether the document is scrolled or not. Measured at 393px: `barTop 47, barBottom
123, barH 76` in all four states (settings root, settings pushed, cards closed, cards open).

**b. it paints nothing below `md`.** `bg-…` → `md:bg-[var(--aurora-gradient-2,#e7f3f9)]`. Below `md` the
backdrop is `body`'s gradient — the same thing the strip samples, so the two agree by construction
rather than by matching two colour values.

**c. the article gives way**, since a transparent panel would otherwise have prose behind it:

```
max-md:group-has-[[data-panel-lock]:checked]:invisible
```

`invisible` rather than `hidden`: the row keeps its box so nothing reflows on the way in or out, and
`visibility: hidden` also takes the prose out of the accessibility tree.

**d. the bar becomes a pushed screen's bar.** A back arrow instead of the nav toggle, the companion's
name as the title, the article's actions gone, the overflow menu kept. Those are two different TREES
and a string, which CSS cannot express — so a signal MIRRORS the checkbox:

```tsx
const [panelOpen, setPanelOpen] = createSignal(false);
// on the input: onChange={(e) => setPanelOpen(e.currentTarget.checked)}
// for the bar's back control, which has to write the input as well:
const setPanel = (v: boolean) => { if (panelBox) panelBox.checked = v; setPanelOpen(v); };
```

The checkbox stays the source of truth and **every pixel of the panel is still pure CSS** — the
translate, the article giving way, the glyphs. The signal only feeds `Layout`'s `phoneBar`, which is
chrome outside this page. `phoneBar.back`'s handler calls `consumeBack()`, because `Toolbar` marks
every back control as a POP for the arrival animation and nothing navigates here; left unconsumed, the
next screen the reader opens would slide in backwards.

**e. no scrim below `md`.** `group-has-…:block` → `md:group-has-…:block`. With the article invisible
there is no page behind to dim, and a `bg-black/20` full-screen wash would tint the whole pushed
screen. `/settings` has no scrim either. It survives in exactly one band, `md`–`lg`, where the
companion really is a sheet over a visible page.

**f. nothing inside the panel is sticky or bleeding below `md`.** Every `max-lg:` on the panel's header
block became `md:max-lg:` — the pin, the `-mx-4 px-4` bleed, the canvas fill, the safe-area padding.
A sticky row needs an opaque fill, and an opaque fill inside a transparent panel is a band with a
seam. The tab row scrolls with the content instead, which is what a segmented control at the top of an
iOS list does. The panel's own `arrow_back_ios_new` (`md:hidden`) is deleted with them, and its row is
`max-md:hidden` rather than just its child — a zero-height flex item still collects the parent's
`gap-3`.

The panel's gutter also went `px-4` → `px-3 sm:px-4`, the shell's own, so its text lands on the same
line as every other screen's.

### 1.5 What was measured after

At 393×852, `--safe-top: 47px`:

```
                      barTop barBottom  title      leading             aside.top  aside.bg      article
settings root            47      123    Settings   arrow_back…              —         —            —
settings pushed          47      123    Profile    arrow_back…              —         —            —
cards, panel closed      47      123    Cards      menu                    123     rgba(0,0,0,0) visible
cards, panel OPEN        47      123    Companion  arrow_back_ios_new      123     rgba(0,0,0,0) hidden
```

and in every one of those four states: `position: sticky`, `z-index: 20`, `::after` at `top: -68px`
with `backdrop-filter: blur(14px)`, `body` painting 6 gradient layers, `html` at
`rgb(231, 243, 249)`, **first content top 123**, `scrollWidth - clientWidth: 0`.

The pushed settings screen's first card and the companion's first control are both at **123**. That is
the parity claim, as a number.

**The honest limit:** none of this proves the iOS band, because Chromium composites the strip correctly
either way — it did before the fix too. What is proven is that the panel no longer touches the bar, the
strip, or the band, and that the top 123px of the screen are now byte-for-byte the same object on
`/cards` as on `/settings`. The remaining verification is a device.

### 1.6 What stays different from `/settings`, deliberately

- the panel scrolls **itself**; a settings screen scrolls the document (`data-panel-lock` freezes the
  document below `lg`, which is unchanged). With the bar pinned in both cases a reader sees the same
  thing, except that settings content scrolls *under* the bar and gets blurred by the strip while the
  panel's content stops at the bar's bottom edge;
- the panel is not a URL. `/settings` pushes a route; this is a checkbox, on purpose — see the note at
  the top of `cards.tsx` about what is deliberately not in the URL.

---

## 2 · The anchor: opening at either end, with the chrome where the reader is

### 2.1 What the effect is

`styles/index.css` names a scroll timeline on the article's own scroller (`.prose-timeline` →
`scroll-timeline: --prose block`) and drives two things from it: `.col-rise` on both columns (height
grows by `--shell-chrome-h`, `margin-top` goes negative by the same, so the top rises and **the foot
never moves**) and `bar-collapse` on the shell's `<header>` (translate up, fade out). The row is
exactly the space under the bar, so the document has nothing to scroll and everything scrolls inside
the two columns.

The requirement adds a second place the reader can arrive: the FOOT of the content. After two rounds
the rule that satisfies it is not about the anchor at all —

> **The chrome is present at either END of the content and gets out of the way in between.**

— so it is there wherever the reader arrives, it leaves as they scroll away from that end, and it comes
back as they reach the far one. "Scroll to the top, then scroll down" then behaves exactly like
arriving at the top, which is what was asked for, and there is ONE behaviour rather than one per
anchor. The `more_vert` option only chooses a scroll position; the stylesheet never learns which end
was chosen.

### 2.2 Round one shipped, and three things were wrong with it

The first version anchored a single 76px window at whichever end the page opened at (`data-rise-from`
on the driver, `animation-direction: reverse` and `fill: backwards` for the bottom). It measured
correctly on the two things I measured and was wrong on three things I did not:

| reported | cause |
| --- | --- |
| "the right card is almost invisible at the initial position" | at the range's end boundary NOTHING was filled (`backwards` fills the before phase only). For the bar and the article card an unfilled state is *indistinguishable from resting*, which is why the measurement passed; the companion's SLOT is `self-start` and its content is an absolutely positioned box, so with no `height` from the animation it collapsed to ~0 |
| "at the top, scrolling down should behave like Open at the top" | a single window at the far end leaves the near end with nothing — the columns sat grown and the bar stayed gone all the way to the top, so there was nothing left to scroll away |
| "when the right column cannot scroll, pulling should still move the header" | the effect has exactly one driver, the prose scroller. Scroll chaining reaches an ANCESTOR; these two scrollers are siblings, and the document has nothing to scroll — so a wheel over a short companion moved nothing at all |

The first is the one worth remembering: **an unfilled animation phase is not a neutral state, it is the
absence of every property the animation sets.** Measure the element that has nothing else giving it a
size.

### 2.3 Why "the last 76px" cannot be written naively — measured

```
prose scroller, 1440x800:   resting  max = 506px
                            grown    max = 430px      (Δ = 76px = --shell-chrome-h)
```

The effect gives the scroller 76px more height, which takes 76px **off** its scrollable range — and 76px
is the width of the window the effect is measured over. So a window at the far end annihilates itself:
complete the effect and the 76px it is measured over no longer exists. It settles into the degenerate
fixed point where the true bottom lands exactly ON the window's start, i.e. grown, at every offset.

The tell, from `getAnimations()` at a `scrollTop` that WAS the maximum:

```
progress: 1,  timeline.currentTime: 84.9802%   // 430 of a range the timeline still thinks is 506
```

`index.css` already warned about this in the forward direction — "growing a column shortens what its
body has left to scroll, so a percentage range would feed back into its own progress". This is that
warning, arrived at from the other end.

### 2.4 `prose-tail`: give the scroller back exactly what the growth takes

Not a workaround — arithmetic. A spacer at the end of the prose animates from 0 to the same
`--shell-chrome-h` on the same timeline, so `scrollHeight` and `clientHeight` grow together:

```
max = scrollHeight - clientHeight = (content + 76g) - (692 + 76g) = content - 692     ∀ g ∈ [0,1]
```

The scrollable range is **constant at every point of the effect** (measured: 506 in every state), so a
percentage range has nothing to feed back into. And because the tail is 0 at *both* ends and 76px only
in the middle, the reader never sees blank space under the last paragraph — by the time the foot is on
screen the tail has shrunk to nothing.

```tsx
<div aria-hidden="true" class="prose-tail h-0 -mt-4 shrink-0" />
```

Three things about that one line, each of which was a wrong version first:

- **`-mt-4` cancels the box's own `gap-4`.** A zero-height flex child still collects the gap;
- **`shrink-0` is load-bearing and it was measured.** Without it the animation reported `progress: 1`
  while `getComputedStyle(tail).height` was `0px`. The prose box is a flex COLUMN whose content
  overflows it, so the free space is negative and every item that can shrink does; a paragraph is
  floored by its min-content height, an empty spacer's is zero, so the tail absorbed the entire
  deficit on every frame, perfectly;
- **the element belongs to the page, the travel to the stylesheet.** Both figures the tail has to agree
  with — the flex gap and the resting height — are the page's.

### 2.5 Two windows, and the phase arithmetic that makes them behave

One animation per end, on the same timeline, on each of the three subjects (`.col-rise`, the shell's
`<header>`, `.prose-tail`):

```css
.col-rise {
  height: 100%;                                    /* the resting value, as a real declaration */
  animation: col-rise linear forwards, col-rise linear forwards;
  animation-timeline: --prose, --prose;
  animation-range: 0 var(--shell-chrome-h), calc(100% - var(--shell-chrome-h)) 100%;
  animation-direction: normal, reverse;
}
```

Both set the same properties, so where both are in effect the LATER one wins — which is why the order
matters and why **both are `forwards`**:

| where the reader is | window A (top) | window B (bottom, reversed) | result |
| --- | --- | --- | --- |
| first 76px | active, resting → grown | before phase; `forwards` does not fill it, so it contributes nothing | A interpolates |
| the middle | past its range, `forwards` holds GROWN | still before → nothing | grown |
| last 76px | holding grown | **active**, grown → resting, and later in the list | B interpolates |
| exactly at the end | holding grown | after phase → `forwards` fills with the keyframe it *started* from, which under `reverse` is RESTING | B wins → resting |

That last row is the fix for §2.2's first defect: `backwards` filled nothing there, so no animation
applied at all.

**`height: 100%` as a plain declaration** is the belt to that braces. It is the resting keyframe
written as a real value, so no phase, no unfilled boundary and no INACTIVE timeline can leave a column
without a height — the article cleared means its body has nothing to scroll, the timeline is inactive,
and an animation with no resolved time produces no effect at all. Verified: cleared article + empty
companion → both columns 692px, bar visible.

Two things this design does NOT need any more, both deleted: the `data-rise-from` attribute and the
`html:has(…)` override block that read it. The behaviour is identical for both anchors.

One known edge, stated rather than fixed: if the prose has less than 2 × 76px of scroll the two windows
overlap and the changeover is a step rather than a crossfade. This page's fixture has 506px; a copy
with three paragraphs would want `min()`/`max()` on the two range values.

### 2.6 The second column controls the CHROME, not the article

The row is exactly the space under the bar, so the document has nothing to scroll — and that is what
left the second column stranded. Its body is its own scroller; when it has nothing to scroll, or sits
at one of its limits, a wheel over it moved NOTHING, not even the chrome, because scroll chaining only
ever goes to an ANCESTOR and these two scrollers are siblings. Reported as the page feeling stuck on
the `Short` and `Empty` tabs.

**Two wrong answers came first, and both are worth keeping** — each was a reasonable reading of "let
the companion reach the chrome", and each was reported:

| attempt | what it did | why it was wrong |
| --- | --- | --- |
| forward the whole wheel delta to the prose | three notches over the `Short` tab took the prose from 506 to 146 | it dragged the ARTICLE's reading position. Not that column's business |
| forward it, CLAMPED to the chrome's 76px window | at the ends it worked; in the middle it did nothing | from the middle of a long article there is no nearby end to scroll to, so a hidden toolbar could not be brought BACK at all — a no-op exactly where the reader wanted something |

What both share is the assumption that this column has to move the prose. It does not: what it wants
is the CHROME, so it asks for the chrome directly and the prose is left alone. `pinChrome` writes one
attribute on the prose box and the stylesheet pins the columns, the bar and the tail to that state:

```
down over the second column  →  data-chrome-pin="present"   the header comes back, wherever the article is
up over the second column    →  data-chrome-pin="away"      it goes away again
any gesture over the article  →  the attribute is deleted    the two windows own the chrome again
```

One line: **the second column may put the chrome away and bring it back, wherever the article is
sitting, and it never moves the article by a pixel.** The pin is an OVERRIDE, not a mode — the first
`wheel`, `touchmove` or key over the prose hands the chrome back to the scroll (`takeOver`), so the two
can never disagree for longer than the reader's next gesture.

Five things in those lines:

- **`!important` in the stylesheet, and it is not decoration.** An animation in effect beats every
  NORMAL declaration, so a pin without it changes nothing at all. This is the case the flag exists for
  rather than a way around specificity;
- **the pin covers the TAIL as well**, which is what keeps the scroll range invariant: pinning the
  columns to resting gives the scroller back 76px of height, and that would otherwise add 76px to what
  it has left to scroll. Pinned together, `scrollHeight` and `clientHeight` move as one — measured,
  `max` is 2445 in every pinned and unpinned state;
- **three cases, not two**, and the middle one was measured missing: a gesture the box can only
  PARTLY use has to pin too. A single 900px wheel notch on the `Long` tab with 92px of room left was
  treated as fully consumable, so a reader pushing hard past the end reached nothing. A real gesture is
  a stream of events and the next one would have pinned — which is exactly how that hides;
- **`{ passive: false }` + `preventDefault` only on the gesture it cannot use at all**, because that is
  the one where the browser would otherwise hand the delta to a document that cannot move. A partly
  usable one is left alone so the box still scrolls;
- **`lg` only, and that guard is not a formality**: below it this box is not a scroller at all (the
  `aside` is, because the panel is a sheet or a pushed screen), so every wheel would look unconsumable
  — and a `preventDefault` there would freeze the sheet. Verified after the guard: the 900px sheet
  still scrolls (`scrollTop 0 → 300` on a 300px wheel), and so does the 393px pushed screen.

The one cost, stated because it is visible: the pin does not animate. A transition cannot help here —
for `present` the DECLARED value of `height` does not change (both are `100%`), so nothing fires, and a
transition that ran in one direction only would be worse than neither. It is a toggle answering a
deliberate gesture rather than a scroll being tracked, which is the shape a snap suits.

Nothing renders and no signal changes: JS toggles one attribute and CSS owns every pixel, which is the
same bargain the nav drawer makes.

### 2.7 The initial position itself

`scrollTop = scrollHeight` is trivial; *when* it runs is the whole problem. A ref callback fires before
the element is in the document, Solid 2 has no `onMount`, and `onSettled` is once-per-owner. A
`ResizeObserver` is the hook — its first delivery lands after layout and **before paint**, so the wrong
end of the article is never painted — and it re-fires when the box changes, which is exactly when the
anchor has to be re-applied. `document.fonts.ready` re-anchors once, because a webfont swap moves "the
bottom" under a scroller already sitting on it.

`armed` is cleared by the reader's first `wheel` / `touchmove` / `keydown`, and deliberately **not** by
`scroll`: the anchor scrolls the box itself and would disarm on its own move.

`lg` only. Below it the prose is not a scroller at all — the document is — and scrolling the document
to the foot of an article on arrival is the shell's decision, not a page's.

A pleasant consequence of the two-window design: both ends are resting, so there is no longer any
window in which the pre-anchor frame could show collapsed chrome. The first version had a possible
one-frame flash; this one cannot.

### 2.8 The option, and where it lives

`more_vert` (the desktop `Dropdown` and the phone bar's overflow are one array) gained two rows —
`Open at the top` / `Open at the bottom`, each disabled when it is already in force, the same shape as
the clear/restore pair above them. New keys `columns.startTop` / `columns.startBottom` in `en.ts` and
`zh.json`. The choice persists in the page's one `localStorage` object (`cards-demo`, now
`{ cleared, tab, startAt }`, validated on read), and **`bottom` is the default** — it is the case the
machinery exists for.

### 2.9 What was measured after

The article is rendered **three times** now (`ARTICLE_PASSES` in `cards.tsx`) — a fixture, not content.
Eight paragraphs gave 506px of travel, which is enough to prove the effect and not enough to feel it;
three passes give **2445px**, so the two 76px windows are far apart and there is a long middle where the
chrome stays away. Objects with ids rather than the bare keys repeated, because `<For>` in v2 is keyed
by VALUE and three passes over eight strings would hand it duplicate keys.

1440×800, the eight-paragraph fixture, prose range **506px in every state, both anchors**, with `card`,
`slot` and `aside` heights equal throughout:

```
scrollTop   card  slot  aside   margin-top   bar opacity  bar translate  tail
      506    692   692    692         0px          1.00         0px        0px    ← bottom anchor arrives
        0    692   692    692         0px          1.00         0px        0px    ← top anchor arrives
       40    732   732    732       -40px          0.47       -40px       40px
       76    768   768    768       -76px          0.00       -76px       76px
      250    768   768    768       -76px          0.00       -76px       76px
      430    768   768    768       -76px          0.00       -76px       76px
      470    728   728    728       -36px          0.53       -36px       36px
      506    692   692    692         0px          1.00         0px        0px
```

Identical for `startAt: 'top'` and `startAt: 'bottom'` — the only difference is which row the page
arrives on.

The CLAMPED forwarder that this replaced is gone; what the second column does now is pin the chrome.
Real wheels over the companion, tripled fixture (`max` 2445), bottom anchor:

```
                                    pin        prose   card  slot   bar    tail
arrival                             —           2445    692   692   1.00    0px
article scrolled up 1500 (middle)   —            945    768   768   0.00   76px   ← header hidden
wheel DOWN over column 2            present      945    692   692   1.00    0px   ← the header comes BACK
wheel DOWN again                    present      945    692   692   1.00    0px
wheel UP over column 2              away         945    768   768   0.00   76px
one wheel over the ARTICLE          —            825    768   768   0.00   76px   ← pin dropped, scroll owns it

at the foot, wheel UP               away        2445    768   768   0.00   76px
at the foot, wheel DOWN             present     2445    692   692   1.00    0px

Long tab, wheel down 300            —           2445    692   692   1.00    0px   ← aside 0 → 300 of 392
Long tab, wheel down 900 past it    present     2445    692   692   1.00    0px   ← partial use pins too
```

`prose` never moves on a gesture over the second column — 945 stays 945, 2445 stays 2445 — and `max`
is 2445 in every row, pinned or not, which is the tail invariant holding. Cleared article + empty
companion: prose `0/0` (inactive timeline), both columns **692**, bar visible.

One thing this design deliberately does NOT do: on the `Long` tab, a gesture the companion can use
entirely leaves the chrome alone — it pins only when the gesture reaches or overruns a limit. If "any
scroll over the second column should move the chrome" turns out to be the ask, the change is one line:
call `pinChrome` before the fully-consumable early return.

---

## 3 · Files, and the copy that has to follow

| file | what changed |
| --- | --- |
| `design/src/routes/cards.tsx` | §1.4 a–f, §2.4 (the tail), §2.6 (`chainToProse` + `pinChrome` + `takeOver`), §2.7 (the anchor), §2.8 (the menu), §2.9 (`ARTICLE_PASSES`). `data-rise-from` removed |
| `design/src/styles/index.css` | `--phone-chrome-h` (+ its `sm` override), `@keyframes prose-tail`, the second window on all three subjects, `height: 100%` on `.col-rise`, the `[data-chrome-pin]` block, `@property --shell-chrome-h`. The `[data-rise-from='end']` override is gone |
| `design/src/locales/en.ts`, `public/assets/locales/zh.json` | `columns.startTop`, `columns.startBottom` |

`styles/index.css` is **shared verbatim** with `lakehouse` and `idaas`, so it was
copied to both in the same commit and the loop in `CLAUDE.md` §The consoles re-run: it reports
only the documented exemptions (`ui/index.ts`, `ui/Logo.tsx`, `ui/TabPanel.tsx`,
`lib/streamClient.ts`), with `styles/` byte-identical in all three apps again. Nothing in the CONSOLES
uses `--phone-chrome-h` or `.prose-tail` yet — the change is additive — though `design`'s own
`/settings` is a second reader of the token (§5), and
`--phone-chrome-h` is the token any of them should reach for the next time an overlay is tempted to
start at `top: 0`.

## 4 · Re-verifying

Gates: `npx tsc --noEmit`, `npx vite build`, `node scripts/check-locales.mjs`,
`node scripts/check-css.mjs` — all four green on this change.

For the numbers above, drive `playwright-core` directly against a real build rather than through the
shared browser (`CLAUDE.md` explains why a private session name isolates nothing):

```js
import { chromium } from '<global>/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '~/.cache/ms-playwright/chromium-1208/chrome-linux/chrome' });
const p = await b.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
await p.goto('http://localhost:<port>/cards', { waitUntil: 'load' });
await p.addStyleTag({ content: ':root { --safe-top: 47px !important; --safe-bottom: 34px !important; }' });
```

`--safe-top` is a variable rather than a bare `env()` for exactly this reason — a notch can be
emulated, which is the only way to check this layout without an iPhone in hand.

Four things to read rather than look at, each of which cost a round here:

- **the SLOT's height, not the card's.** The article card is a stretched flex item and the bar's resting
  state is its own default, so both look right when the animation is not applying at all. The
  companion's slot is `self-start` with an absolutely positioned child — it is the only element on the
  page that reports the difference, and it reports it as `~0px`. Read `.col-rise` at index 1, or the
  `aside`'s own `getBoundingClientRect().height`;
- `getComputedStyle(tail).height` **and** `tail.getAnimations()[0].effect.getComputedTiming().progress`.
  A progress of 1 next to a height of 0 is the flex-shrink trap in §2.4, and a screenshot cannot tell
  you which of the two is wrong;
- `prose.scrollHeight - prose.clientHeight` in BOTH states. If that number changes when the columns
  grow, the end window is annihilating itself again;
- **the ends, not just the middle.** Sample `scrollTop` at 0, 40, 76, the middle, `max - 76`, `max - 36`
  and `max`. The first version of this was measured at three offsets, all of them in the first window,
  and shipped with both ends wrong.

---

## 5 · The same shape on `/settings`, and the two traps it walked into

Asked for after §1 shipped and was confirmed: make the phone `/settings` section screen behave the way
`/cards`' companion does, keep the header treatment untouched, and — the reason for asking — **leave the
root list where the reader left it**, so coming back does not lose their place in a long list.

The four properties of §1.4 carried over unchanged, and the third one is what buys the requirement:

| property | mechanism |
| --- | --- |
| starts at the bar's bottom | `fixed inset-x-0 bottom-0 top-[calc(var(--safe-top)+var(--phone-chrome-h))]`, no `z-index` — so the bar's `z-20` and its `::after` strip still paint above the screen's top edge |
| paints nothing below `md` | no background token in the narrow branch at all. Measured `background-image: none`, `background-color: rgba(0,0,0,0)` |
| the list gives way with `invisible` | `!atRoot() && 'invisible'`. `display: none` would lose the scroll position; `visibility: hidden` keeps it AND leaves the accessibility tree — measured 0 of 25 `Tab` presses landing in the list while a screen is open |
| the document is locked | `data-scroll-lock` fed into the existing `html:has([data-scroll-lock])`. A real 600px wheel over the open screen moves the document 0px |

Measured at 393×852 with `--safe-top: 47px`, on the built bundle:

```
                              at the root   screen open   after back
documentElement.scrollTop        1328          1328          1328     ← first === third, the ask
bar rect top / bottom            47 / 123      47 / 123      47 / 123 ← the header is untouched
the screen's own top             —             123           —
scrollWidth - clientWidth        0             0             0
html overflow                    visible       hidden        visible
bar <h1>                         Settings      About         Settings
```

A cold deep link to `/settings/general/profile` presents without animating (translate `0px` on all 25
sampled frames, 0 running transitions), and the wide layout is byte-identical at 768/1024/1280/1440 —
verified by measuring HEAD and the change in two builds rather than by reading the diff.

**It animates in BOTH directions with no `closing` flag**, which `/cards`' checkbox needed and this did
not: because the screen is mounted at every depth, its position is a plain two-state transition
(`translate-x-full` ↔ `translate-x-0`). `visibility` rides in the same transition list
(`transition-[translate,visibility]`) — it interpolates with a step, so it flips to visible at once on
the way in and waits for the slide on the way out, which is what keeps an off-screen screen out of the
tab order without killing its exit. Measured: `100% → 16.1% → 0px` in, `0px → 74.5% → 100%` out.

### 5.1 The two traps, both of which cost a round

**`overflow: clip` paint-clips a `position: fixed` descendant.** `<main>` carried an unconditional
`overflow-x-clip` and sits inside the shell's `px-3`, so a fixed screen kept there was cut 12px in on
both edges. It is `md:overflow-x-clip` now; `[data-shell-content]`, which is the full viewport width,
still backstops the axis. This is the same trap `CLAUDE.md` records for this page's own blur strip, met
from the other side — and it is the reason the bar is a SIBLING of `<main>` rather than a child.

**A scroll lock does not survive a router PUSH, because the router zeroes the offset.**
`@solidjs/router`'s history adapter calls `scrollToHash(hash, scroll)` on every push, which with no hash
is `window.scrollTo(0, 0)`; its scroll *restoration* only runs for a history traversal (`onPop`), and a
phone `/settings` PUSHES — its back control is an `<a href>`. First measurement: 640 before opening a
section, **0** while open. The fix is a capture-phase handler on the list (it runs before the router's
document-level one) plus a re-assert after each settings navigation — and the re-assert has to be in a
`queueMicrotask`, because Solid 2 flushed that update **synchronously inside the click handler**, so a
direct `scrollTo` landed before the router's zero and was overwritten (`scrollTo(0, 1328)` then
`scrollTo(0, 0)`, in that order, one task). That is a counter-example to "v2 batches to a microtask" as
a rule of thumb, and it is now recorded in [`solidjs-v2-features.md`](solidjs-v2-features.md) §10.5
along with the other trap that pass found: **the compiler does not implement JSX fragments** — `<>…</>`
typechecks and then fails `vite build` with *"Fragments and spread children are not implemented in the
AST-native milestone yet"*.

### 5.2 Open, and deliberately not fixed

- **a programmatic `window.scrollTo` still moves a locked document.** The lock stops gestures, not
  scripts (verified: `scrollTo(0, 500)` on the locked root landed at 500). It does not matter here
  because the next navigation re-asserts the offset, but "the lock holds the offset" is only true
  against the reader;
- **`pb-6` on this page's content wrapper is the defect `Layout` warns about** — 42 such wrappers were
  removed across the consoles because they double-count the shell's bottom inset. It is `md:pb-6` now
  so the phone screen can pay its own safe-area inset; the wide number was left alone rather than
  changed by a pass nobody asked to change it;
- **a `Select` listbox on a phone section screen is clipped by that screen's scroller** rather than
  extending into the document. It contributes to the scroller's overflow so it stays reachable, and
  `/cards`' companion has the same property — but it is a behaviour change;
- **not carried to the two consoles.** Their `/settings` pages are their own files (`nav.ts`,
  `Sidebar`, the settings route and the dictionary are per-app; see `CLAUDE.md` §The consoles), and the
  shared layer was not touched by this pass.
