# The design language: iOS 26 atoms, Android adaptive layout

This is the reference for **what a control looks like** and **what happens to a layout as the
viewport widens**, and it is deliberately two references rather than one, because the two questions
have different best answers:

- **atomic components** — a button, a checkbox, a radio, a switch, a sheet, a popup, a toolbar, a
  search field, a toast, a tab bar — follow **iOS 26**;
- **responsive layout** — breakpoints, how many panes are on screen, which navigation affordance
  appears at which width, what a bottom sheet becomes on a wide screen — follows **Android's
  adaptive guidance**;
- **the framework already here is kept.** Liquid glass, `rounded-full` on every interactive control,
  large radii for panels only, 44px targets, a scrolling document, four themes. This is a
  re-reference, not a rewrite.

The reason for the split is that Apple's responsive guidance effectively stops at "use a split
view", which does not specify a console that has to work from 393px to 1440px, while Google's size
classes and canonical layouts specify exactly that. And the reason for re-referencing the atoms at
all is that the previous metric reference — Konsta UI's iOS theme, named in `README.md` and mapped in
`design-lite/README.md` — predates iOS 26.

**Everything new is designed at phone width first and then widened.** That rule is older than this
document (CLAUDE.md's "Building a new component or page: phone first",
[`phone-adaptation.md`](phone-adaptation.md)) and this document does not soften it: the unprefixed
utility is the phone form, and every `md:`/`lg:` prefix is the widening.

---

## 1. What is not up for renegotiation

These are the invariants a new reference cannot quietly overwrite, each of which was paid for.

| invariant | where it is enforced | what breaks if it is dropped |
| --- | --- | --- |
| Every interactive control and icon holder is `rounded-full`; only panels and cards take the large radii | the shape rule in CLAUDE.md; 52 `rounded-full` against 13 `rounded-3xl` in `components/ui/` | the material stops reading as liquid glass — the whole language is circles and pills |
| A control with no text is a **circle**, sized `icon-*`, not a hidden label | `Button`'s `ICON_SIZES` | a label-less control at a text size draws a 58×46 pill around one glyph |
| 44px is the touch floor, and a box deliberately smaller grows a transparent `::before` (`.touch-44`) rather than growing | `.touch-44` in `styles/index.css` | a 36px mark with dead margins that hit a `div` — invisible in a screenshot |
| `-webkit-backdrop-filter` is written **before** the unprefixed property, and `build.cssTarget` stays older than `build.target` | `scripts/check-css.mjs` | Lightning CSS deletes the prefix and every glass surface flattens on Safari ≤ 17 |
| A scrim **dims**; it does not blur | `ActionSheet`'s scrim and its comment | Chromium resamples the backdrop mirrored (`800 − y`, measured) |
| The document is the scroll container at every width; an overlay locks it with `data-scroll-lock` | `html:has([data-scroll-lock])` | iOS never collapses its URL bar, so `env(safe-area-inset-top)` stays 0 and the app can never go immersive |
| Anything portaled carries `data-portal-surface`, and containment tests read it | `Modal`, `Popover`, `Dropdown`, `Select` | a sheet opened from a popover dismisses the popover that owns it |
| `components/ui/` and `lib/` use `tr()`, never `t()` | the grep in CLAUDE.md | the file stops being copyable into a console with a different `MessageKey` |
| A size comes from the scale, not from a number | [`tailwind-v4-features.md`](tailwind-v4-features.md) §22 | an arbitrary number does not move when `--spacing` is retuned |
| A pixel that changes on a **click** does not go through the framework | §21, PureCSS-first | under Solid 2 an update touching a pending async read is held until it settles, so the control is late on every click on any page whose tab feeds a query |

## 2. Decisions already taken and reversed, so they are not re-derived

A new reference tends to re-propose things this repo has already tried. Each of these has a measured
outcome; read the outcome before proposing the change again.

- **A centred phone bar title was implemented, rejected, and is now back.** The centred, semibold
  inline title is the iOS shape; it lost the first time to internal consistency — `/settings`' large
  title and every desktop page heading are bold and hard against the leading edge, and a centred bar
  title was the app's only alignment switch. **The operator asked for it back**, referencing Konsta's
  `Navbar`, so it has landed (§8 item 6). This bullet stays so the *first* decision is not mistaken
  for an oversight, and so whoever reverses it a third time knows both arguments.

  Four things about the shape that shipped, because each is a thing to not re-derive:

  - **the mechanism is equal side tracks, not `text-align` alone.** The root went
    `grid-cols-[auto_1fr_auto]` → `grid-cols-[1fr_auto_1fr]`: an `auto` track takes its own
    max-content and `fr` divides only what is LEFT, so the two side tracks come out equal and the
    title sits on the BAR's centre line whatever the clusters beside it weigh. `auto_1fr_auto`
    centres nothing — a 44px leading circle against an 88px trailing capsule puts the middle of the
    free space 22px left of the middle of the bar;
  - **`max-md:justify-self-start` on the leading slot is load-bearing.** A grid item's default is
    `stretch` and grid *blockifies* `inline-flex`, so `ButtonGroup`'s capsule (`inline-flex h-11 …
    rounded-full glass-control`) would draw its glass pill across a third of the bar. The trailing
    slot needs no counterpart: it is a `flex justify-end` wrapper, so letting the grid stretch it is
    exactly what puts the capsule on the trailing edge;
  - **it stayed 17px BOLD.** iOS's inline title is semibold and the weight was never what was asked
    about, so the reversal is about alignment only and bold is what every other title in this app is;
  - **a forced-desktop bar does not centre**, and that is all of `lakehouse` (`phoneShape: false`
    console-wide, `Layout.tsx:174`, so only `/search` there gets it). `max-md:text-center` is applied
    under `phoneShape()` deliberately: centring text needs a box that is already centred, and only
    the phone shape has one. The forced bar's title is a flex item with `me-auto`, so the class would
    move the words without moving the box. If that bar should centre too, it needs the grid.
- **`--ios-top-bleed` shipped and was removed.** 68px of canvas colour painted as a `fixed`,
  `z-index: -1` pseudo inside the pushed column, to give a promoted layer something real to sample.
  It measured invisible in Chromium (pixel-diff YMAX 3, the antialiasing floor) and made the
  reported symptom *worse* on hardware. Whatever the real fix is, it starts from de-promoting the
  column or from moving the blur strip out of it.
- **The forced-desktop bar's title shrank to 17px, was reverted, and came back at 20px.** 17px is
  the phone bar's own metric; a title that shrinks to it while the cluster beside it does not is a
  third bar shape. `max-md:text-xl` plus no subtitle plus `max-md:items-center` is the shipped form.
- **Hiding a page's own `ExpandingSearch` below `md` was implemented and reverted** at the
  operator's request, so `/collection` still shows the bar's search circle *and* its own field on a
  phone. The measurement that motivated it stands (397px of controls in a 361px column); the call
  is the operator's.
- **A blurred scrim was added back after being ruled out, and ruled out again by three probes.**
  `backdrop-filter: none` is the only thing that fixed the mirrored resample. Three overlays in the
  shared layer still blur (`Modal`, `ConfirmDialog`, `Sidebar`'s drawer scrim) and are on notice.
- **`@supports (anchor-name: …)` around the segmented pill made Safari worse**, because it tests a
  *property* while the layout needed the `anchor()` *functions*. There is no feature query in that
  path; do not add one.

## 3. What the atoms measure today

The starting point, measured rather than remembered, so §5 and §6 can be a diff.

**Type.** `text-sm` (14px) dominates `components/ui/` at 52 uses, then `text-xs` (12px) at 29;
the iOS-shaped steps exist but are rare — `text-17` ×3, `text-15` ×3, `text-13` ×2, plus
`text-2xs` (11px) ×11 and `text-3xs` (10px) ×6. So the library is currently a **desktop console type
scale with iOS metrics available**, not an iOS type scale. That is the single largest gap to iOS 26,
whose body size is 17px.

**Radii.** `rounded-full` ×52, `rounded-3xl` (24px) ×13, `rounded-4xl` (32px) ×4, `rounded-2xl`
(16px) ×3, `rounded-xl` ×3, plus three hand-written values — `rounded-[1.125rem]` (18px,
`ActionSheet`'s cards), `rounded-[14px]` (`Dropdown`'s phone panel), `rounded-[32px]`. The shape
rule is honoured; the panel radii are a small zoo, and iOS 26's concentric-corner rule is what
should decide them.

**Control heights.** `Button`'s text sizes are padding-derived (`sm` `px-3 py-1.5`, `md` `px-4
py-2.5`, `lg` `px-6 py-3`); its icon sizes are explicit and sorted — `icon-sm` 32, `icon` 36,
`icon-lg` 40, `icon-xl` 44. Menu rows are 36–40px above `md` and `min-h-11` (44px) below it,
with a 17px label. `ActionSheet` rows are `min-h-13` (52px).

**Glass.** Five surfaces, each a token pair in `styles/index.css` with a dark-mode counterpart:
`.glass-panel`, `.liquid-glass`(`-focusable`), `.glass-dropdown` (`rgba(255,255,255,0.6)` behind
`blur(32px) saturate(180%) brightness(1.05)`), `.glass-control` (`0.55` behind `blur(28px)`, with
`hover`/`active` states inside the class), `.glass-input`. Card alpha is `0.6` (`--color-card`), and
that figure is load-bearing: the dropdown was tuned to it so its text contrast is the one the whole
UI is built on (measured 9.09:1 light, 6.43:1 dark).

**Overlays.** Two mechanisms, deliberately: `Portal` + `transition-discrete` + `starting:` for a
CSS-only enter *and* exit (`ActionSheet`), and a native `<dialog>` + `createDialogHost` for
top-layer, inertness and Escape (`Modal`, `ConfirmDialog`). A new overlay picks one and says why.

**Missing entirely** from `components/ui/`: `Sheet`, `Popup`, `Checkbox`, `Radio`, `Tabbar`.
`ActionSheet` exists but takes only an options list, not arbitrary children.

## 4. Liquid Glass: what Apple says, and what CSS can actually do

Every claim here is labelled by provenance, because the gap between what Apple describes and what a
browser can render is where this section earns its keep. **[APPLE]** is Apple's live HIG,
**[SPEC]** is the CSS spec or MDN, **[BUG]** is an engine tracker, **[COMMUNITY]** is blog-grade, and
anything unverified is marked as such and must not be repeated as fact.

### 4.1 Apple's own constraints, in Apple's words

- **"Don't use Liquid Glass in the content layer."** And: "Use Liquid Glass effects sparingly" —
  "overusing this material in multiple custom controls can provide a subpar user experience".
  **[APPLE]** This is the one that bears on us most: glass belongs to chrome, not to content.
- Two variants, **regular** and **clear**. "The regular variant blurs and adjusts the luminosity of
  background content to maintain legibility." **[APPLE]**
- For **clear** glass over bright content: **"consider adding a dark dimming layer of 35% opacity."**
  **[APPLE]** — a hard number, and the only one Apple gives for this material.
- "Avoid using quaternary on top of the thin and ultraThin materials, because the contrast is too
  low." **[APPLE]**
- The variants change appearance under a user's preferred look and under **reduce transparency /
  increase contrast**. **[APPLE]**
- Apple's own contrast floors: ≤17 pt any weight → **4.5:1**; 18 pt any weight → **3:1**; bold at any
  size → **3:1**; and if the default does not meet it, provide a higher-contrast scheme when
  *Increase Contrast* is on. **[APPLE]**
- Apple's own target sizes: iOS/iPadOS **default 44×44 pt, minimum 28×28 pt**; padding "about 12
  points" around bezelled elements, "about 24 points" without. **[APPLE]** So our 44px floor is
  Apple's *default*, not its minimum — and it is WCAG **AAA** (see §4.4).

### 4.2 The mechanism we already have, and must not "simplify"

`.glass-control` is `blur(28px) saturate(180%) brightness(1.06)`; `.glass-dropdown` is `blur(32px)
saturate(180%) brightness(1.05)` (light) / `brightness(1.15)` (dark). That `brightness()` term is
not decoration: **normalising the backdrop toward a known tone before compositing over it is the
nearest CSS equivalent of Apple's "adjusts the luminosity of background content", and there is no
other.** CSS has no mechanism that samples the backdrop's luminance and branches a foreground colour
— `color-contrast()` has not shipped, `mix-blend-mode` blends but cannot decide, and
`backdrop-filter: invert()` inverts the backdrop rather than the text. **[SPEC + reasoning]**

So the existing tokens already implement the *regular* variant's behaviour by the only route
available. Anyone tempted to drop the `brightness`/`saturate` terms as noise is removing the
legibility mechanism.

### 4.3 Refraction, lensing and morphing: what to build and what to refuse

- `backdrop-filter` takes exactly ten filter functions plus `<url>`, repeatable and mixable
  (`none | [ <filter-function> | <url> ]+`). **[SPEC]**
- A **specular rim** via `box-shadow: inset 0 1px 0` plus gradient rims is the standard
  approximation and is what this repo already does. **[COMMUNITY]** Keep it, and remember it matters
  *more* as the fill thins — which is why the dropdown's rim arrived together with its lower alpha.
- **Static edge refraction is genuinely achievable — in Chromium only.**
  `backdrop-filter: url(#f)` → `<feImage>` carrying a pre-baked RGBA displacement map →
  `<feDisplacementMap xChannelSelector="R" yChannelSelector="G">`, R=x, G=y, encoded
  `r = 128 + x·127`. **[COMMUNITY, detailed]**
- **Do not adopt it.** Safari and Firefox render `backdrop-filter: url()` as **nothing** — WebKit bug
  **245510**, filed 2022-09-21, still open; a software-path PR exists with green EWS and has **not
  landed**. **[BUG]** And the decisive part: **Firefox *parses* it as valid and then renders
  nothing, so `@supports` cannot detect it** — a feature query tests parsing, not rendering.
  **[COMMUNITY]** That is bit-for-bit the trap that made Safari *worse* when an
  `@supports (anchor-name: …)` guard was put around the segmented pill (§2): the property parsed, the
  block applied, and the fallback died. A glass language whose refraction is invisible on the
  platform that invented it, undetectable by feature query, and quantised to 256 displacement steps
  is not a trade this repo should take.
- Out of reach at any effort, recorded so nobody spends a round discovering it: backdrop lensing that
  *magnifies* or pulls pixels from outside the element's box (needs sampling beyond the box);
  per-frame morphing refraction (the displacement map is a raster image — animating anything but
  `scale` forces a full rebuild); two translucent panes *merging* their refraction (the
  `blur`+`contrast` gooey trick only works on same-colour opaque shapes); highlights that track
  device tilt (CSS has no device-orientation media feature). **[COMMUNITY + reasoning]**
- Apple has a private `-apple-visual-effect: -apple-system-glass-material`, gated behind a private
  WebKit preference and deliberately **not** exposed to web content. **[COMMUNITY reading WebKit's
  open source]** So the honest framing is: the real material exists in the engine and is withheld,
  not missing.

### 4.4 The accessibility floors, with the exact success criteria

Numbers, levels and thresholds — no rounding up (4.499:1 fails 4.5:1; 2.999:1 fails 3:1). **[SPEC]**

| criterion | level | requirement |
| --- | --- | --- |
| 1.4.3 Contrast (Minimum) | AA | 4.5:1; **3:1** for large text (≥18 pt, or 14 pt bold ≈ 24px / 18.5px) |
| 1.4.6 Contrast (Enhanced) | AAA | 7:1; 4.5:1 large |
| 1.4.11 Non-text Contrast | AA | **3:1** for anything needed to identify a control or its state, against adjacent colours |
| 2.5.8 Target Size (Minimum) | **AA** | **24×24** CSS px, with a spacing exception |
| 2.5.5 Target Size (Enhanced) | **AAA** | **44×44** CSS px |

Two consequences worth stating plainly. **Our 44px floor is AAA, and the AA floor is 24px** — so
`.touch-44` is a stronger promise than the standard requires, and a deliberately-36px control with
`.touch-44` is comfortably conformant rather than borderline. And **1.4.11 applies to the glass rim**:
a hairline that identifies a control's edge is required to reach 3:1 against what is beside it, which
is exactly the measurement `getComputedStyle` cannot answer — sample the painted pixel.

### 4.5 The accessibility gap this repo actually has

Measured in `styles/index.css`: `prefers-reduced-motion` is honoured at **17** sites.
`prefers-contrast`, `prefers-reduced-transparency` and `forced-colors` appear **zero** times.

The support picture decides which of those to reach for first, and it is the opposite of what one
would guess:

- **`prefers-contrast`** (`no-preference | more | less | custom`) is **Baseline widely available
  since May 2022**, all three engines. **[SPEC]**
- **`prefers-reduced-transparency`** (`no-preference | reduce`) is **Chromium-only** — not supported
  in Firefox at any version, and **not supported in Safari or Safari iOS at any version**, including
  26.6 and the Technology Preview; ~73% global. **[caniuse, July 2026]** The query that would let a
  web page honour *Reduce Transparency* does not work on the platform that ships Liquid Glass.

So the rule for this repo: **a reduced-transparency fallback hangs off `prefers-contrast: more`
first, because that is the query that works everywhere, and adds
`prefers-reduced-transparency: reduce` as the Chromium bonus.** One `@media` block that raises every
glass token's alpha toward opaque and turns each rim into a real border, written once beside the
tokens, is the whole fix — and it is a one-file change precisely because the surfaces are tokens
rather than per-component class lists.

### 4.6 A correction to how this repo states the `backdrop-filter` trap

CLAUDE.md and several comments say `backdrop-filter` "creates a stacking context", which is true and
is *not* the reason a filter usually appears to do nothing. MDN frames the property around a
**backdrop root**: the filter samples what is painted behind the element "up to the nearest ancestor
that is a backdrop root", and content above that root is not affected. A backdrop root is created by
`<html>`, or by an ancestor with `filter` other than `none`, `opacity` < 1, `mask` / `mask-image` /
`mask-border`, `clip-path` other than `none`, `backdrop-filter` other than `none`, `mix-blend-mode`
other than `normal`, or `will-change` naming any of those. **[SPEC/MDN]**

That is a sharper diagnostic than "stacking context", and it is the list to walk when a glass surface
goes flat: `opacity: 0.99` on a wrapper is enough. It is offered here as a **lead, not a conclusion**,
for the one glass defect this repo has not solved — the phone toolbar's status band going flat on iOS
(§2, `--ios-top-bleed`). The ancestor chain has been checked for the obvious case and `.aurora-blobs`
is a *sibling* beneath the content, not an ancestor, so it is not the culprit; the promoted-layer
explanation still stands. But the next person to open that file should walk this list before
theorising, because a backdrop root is invisible in a screenshot and cheap to grep for.

### 4.7 What not to repeat about the contrast controversy

iOS 26's beta walk-back is well documented — developer beta 3, 7 July 2025, made nav bars, buttons and
tabs more opaque. **[press]** The *numbers* circulating about it are not: the most-cited "1.5:1 in
places" names no screen, no surface and no tool; a widely-shared "#6C6C70 on #F8F9FC = 3.2:1" is a
flat colour-pair calculation, not a measurement of a composited glass surface; and the best-known
qualitative critique contains no contrast ratios at all. Do not cite any of them as a measurement.
The repo's own method already outranks all of them: sample the painted pixel, in both themes.

## 5. The iOS 26 atomic layer

### 5.1 The headline finding: there is no iOS 26 metric table, and that is not a research failure

**Apple published no control metrics for iOS 26.** Verified across 35 HIG pages, ~21 API reference
pages, the adoption guide and 16 WWDC25 session transcripts: no button height, no control corner
radius, no tab bar height or inset, no navigation bar height, no sheet corner radius, no toolbar band
height, no blur radius, no animation duration and no spring parameter. **[APPLE — negative result]**

That is a deliberate consequence of the new system rather than an omission, and §5.2 is why: a radius
in iOS 26 is *derived* from its container, and the outermost container is the physical screen, whose
corner radius is a private API (`UIScreen._displayCornerRadius`) varying 39.0–62.0 pt across iPhones
and 18.0 on iPad **[COMMUNITY MEASUREMENT — `kylebshr/ScreenCorners`]**. "What radius is a sheet" has
no answer in the new system, on purpose.

**So "follow iOS 26" cannot mean adopting Apple's numbers, because there are none to adopt.** It means
adopting Apple's *relations* — concentricity, capsule = height ÷ 2, one tinted surface per view, glass
in the chrome and not the content — and keeping our own figures, **labelled as ours**. That labelling
is the cheap half of this and pays for itself at iOS 27: `44px — Apple's stated default control size,
HIG Accessibility` beside `18px radius — our choice, Apple publishes none` is the difference between a
system that can be re-audited and one that can only be re-guessed.

The three numbers Apple *does* state for this material, and they are all accessibility floors rather
than aesthetics: **44×44 pt** default target (28×28 minimum), **12 pt** padding around a bezelled
element / **24 pt** without, and **35%** for the dark dimming layer under Clear glass. Everything else
circulating as an "iOS 26 metric" — a 10 pt sheet radius, a 270 pt alert width, a
mini/small/regular/large/extraLarge ladder of 28/32/44/52/64 — is either unsourced or, in the last
case, Apple's **visionOS** table wearing an iOS label. Do not ship any of them as fact.

### 5.2 Concentricity — the one genuinely new rule, and its CSS form

This is the substantive change, and it replaces "pick a radius" with an arithmetic:

> "When a corner is concentric to its container, the system calculates the corner radius to equal **the
> container shape's corner radius minus the distance between corners**. If the radius that the system
> calculates is less than the minimum radius you provide, the system uses the minimum radius. When the
> system calculates a zero radius, **the corner is square**." **[APPLE-DEV, `concentric(minimum:)`]**

Three shape types, and only three **[APPLE-WWDC 356]**: **fixed** (a constant), **capsule** (radius =
**height ÷ 2**), and **concentric** (parent's radius − padding). "The capsule's geometry naturally
supports concentricity" — which **ratifies this repo's `rounded-full`-on-every-control rule outright**:
a pill is the one shape that is automatically concentric inside anything.

Four traps, each of which a naive "inner = outer − padding" gets wrong:

- **it is distance between corners, not padding.** A child that is not centred resolves a *larger*
  radius on the corners nearer the container's edge, and 0 for corners too far away. CSS cannot express
  that; our children are centred in their padding, so the simple subtraction is correct *here* and
  would stop being correct for an off-centre inset.
- **zero means square**, hence the floor — `concentric(minimum:)` exists for exactly this.
- **the container must publish its own radius**, or the child has nothing to subtract from. On the web
  that is literal: a custom property.
- **Apple's capsule primitive has a radius cap** (`capsule(maximumRadius:)`) so a tall box can "break
  the capsule paradigm" rather than become a stadium. `border-radius: 9999px` has no cap, so our tall
  boxes draw a shape Apple's own primitive would have declined to draw.

The CSS pattern, including Apple's own "**concentric shape with a fallback radius**" trick for a control
that must work both nested and standalone **[APPLE-WWDC 356; CSS derived]**:

```css
.panel  { --radius: 2rem; --pad: 0.75rem; border-radius: var(--radius); padding: var(--pad); }
.inner  { border-radius: max(0.25rem, calc(var(--radius, 1.75rem) - var(--pad, 0.75rem))); }
.pill   { border-radius: min(9999px, var(--cap, 9999px)); }
```

The standalone fallback is the whole trick: nested, `--radius` inherits and the subtraction wins;
standalone, the property is unset and the fallback value wins. One declaration, two behaviours, no
JavaScript — which is also §21's PureCSS-first rule getting the answer right for free.

**Two corrections to that snippet, from building it (§8 item 5, `d1e2d33`).** The shipped names are
`--surface-radius`, `--surface-pad` and `--concentric-min`, not `--radius` and `--pad` — a property as
generically named as `--radius` inherits into every descendant of a card, so a component that happened
to read `--radius` for something else would silently pick up the card's figure. And the derivation is a
`concentric-*` utility in `styles/index.css` rather than a hand-written `max(calc(…))` at each call
site, because the figure must never be written twice: `Card` publishes `--surface-pad` from the SAME
record that emits its `p-*` class, so the token cannot disagree with the card's real inset. The one
rule that falls out and is easy to break: an element is a **publisher or a deriver, never both** — a
custom property is visible to its own element's declarations, so a card wearing `concentric-3xl` as
well would compute its radius from its own published figure and shrink itself to 8px.

**What this decides for us.** The panel radii §3 called "a small zoo" (`rounded-3xl`, `rounded-4xl`,
`rounded-[1.125rem]`, `rounded-[14px]`, `rounded-[32px]`) stop being independent choices: an outer
surface picks a radius, and everything inside it *derives*. Apple even gives the symptom to look for —
"keep an eye out for corners that feel too pinched — or flared… One place this often shows up in is
**nested containers, like artwork in a card**".

**`ActionSheet` was named here as the worked example and it is the wrong one** — the claim was
"`rounded-[1.125rem]` cards inside a `rounded-4xl` sheet", and that sheet does not exist: the outer
element is a transparent positioning container (`mx-auto w-full max-w-3xl p-2`, no radius and no
background), and the 18px group is its direct child with nothing to be concentric *to*. Its 8px inset
is scrim, not padding. The real flared pairs are the ones item 5 converted — `SettingRow`,
`ChoiceCards`' options and `Notice` inside a `Card`, i.e. a 24px curve 16px inside another 24px curve,
now 8px via `concentric-3xl`. This correction is kept rather than deleted because reading the component
is what settled it, and the next reader will otherwise re-derive the same wrong example from the same
class name.

### 5.3 Type: unchanged, and our scale is the gap

Apple's **entire** typography statement for the new design system is one sentence — "now **bolder and
left-aligned** to improve readability in key moments like alerts and onboarding" **[APPLE-WWDC 356]** —
and the HIG's iOS 26-era change log entry is "Added **emphasized weights** to the Dynamic Type style
specifications", i.e. a new *column*, not a resize. So the scale below is iOS 18's scale and iOS 26's
scale, identically **[APPLE-HIG, Dynamic Type Large]**:

| style | weight | size / leading | ours |
| --- | --- | --- | --- |
| Large Title | Regular (Bold emphasized) | 34 / 41 | — (`/settings` large title is closest) |
| Title 3 | Regular (Semibold) | 20 / 25 | `text-xl` — the forced bar's title |
| Headline | **Semibold** | 17 / 22 | `text-17` — the phone bar title, menu rows |
| Body | Regular | 17 / 22 | `text-17` |
| Callout | Regular | 16 / 21 | — |
| Subhead | Regular | 15 / 20 | `text-15` |
| Footnote | Regular | 13 / 18 | `text-13` |
| Caption 1 | Regular | 12 / 16 | `text-xs` |
| Caption 2 | Regular | 11 / 13 | `text-2xs` |

Read against §3's census — `text-sm` (14px) ×52, `text-17` ×3 — **14px is not on Apple's scale at all**,
and it is our most-used size. That is the single largest divergence from iOS in the library, and it is
also the one this document does **not** propose closing: a data console's table cells and captions are
not iOS list rows, 14px is a deliberate density choice, and a global 14→17 would reflow every page.
The rule instead is directional: **anything a thumb reads on a phone takes 17px** (bar titles, menu
rows, sheet rows, list rows — all already do), and 14px stays the desktop console body size. Apple's
`text-3xs` (10px) has no counterpart on the scale and should be treated as an escape hatch, not a step.

Two smaller adoptions, both cheap: **section headers take title-style capitalisation, not ALL CAPS**
("section headers no longer render entirely in capital letters regardless of the capitalization you
provide" **[APPLE-DEV]**), and the emphasized-weight column means a semibold 17px *is* Headline rather
than a bolded Body.

### 5.4 What Apple says about each atom we are about to build

Only the parts that decide an implementation. `[GAP]` means Apple states nothing numeric.

**Sheet.** The most changed container. "Sheets feature an **increased corner radius** and **half sheets
are inset from the edge of the display**… When a half sheet expands to full height, it transitions to a
**more opaque** appearance" **[APPLE-DEV]**; "**At smaller heights, the bottom edges pull in, nesting in
the curved edges of the display.** When transitioning to a full height sheet, the glass background
gradually transitions, becoming opaque and **anchoring to the edge of the screen**" **[APPLE-WWDC
323]**. Detents unchanged: `large` = fully expanded, `medium` = "about half". Cancel leading, Done
trailing. Sheets **morph out of the button that presented them**. `[GAP]` — `preferredCornerRadius`
defaults to a documented *sentinel*, not a value.
→ Three implementable rules: a partial-height sheet is **inset on all sides with rounded bottom
corners**; a full-height sheet is **flush and more opaque**; and the opacity is a function of the
detent, not a constant. Konsta's `left-safe right-safe top-full … rounded-t-4xl` + `-translate-y-full`
is the full-height shape only, so the inset half-sheet is ours to add.

**Popup.** Apple has no "popup"; the equivalents are the sheet above and the popover ("regular glass;
concentric corners automatic" plus "**remove those custom background views**"). `[GAP]`
→ Nothing contradicts Konsta's `w-screen h-screen md:w-160 md:h-160 md:rounded-4xl` shape. The one
inherited rule is **regular, never clear** — "use the regular variant when… components have **a
significant amount of text**, such as alerts, sidebars, or popovers" **[APPLE-HIG]**.

**Checkbox and Radio: iOS has neither, and this is the sharpest finding of the set.** Both live under
the **macOS** platform section of Apple's Toggles page **[APPLE-HIG]**. iOS expresses a boolean as a
**switch** in a list row, a **checkmark** on a selected row, or a **filled/unfilled circle** in a
multi-select list; one-of-N is a **segmented control** (few), a **picker/menu** (many), or a **list with
a trailing checkmark**.
→ An admin console needs real multi-select checkboxes in table headers, so the vocabulary has to come
from somewhere. **Take it from iOS's multi-select circle, not from macOS's rounded-rect checkbox** —
which keeps §1's shape rule intact, agrees with Konsta's iOS theme (`w-5.5 h-5.5 rounded-full border`),
and is a real iOS control rather than a ported desktop one. Checkbox and Radio then differ by *glyph and
semantics* (a check versus a filled dot) rather than by silhouette, which is honest: both are
"one member of a set is on". Konsta's own Checkbox uses `input: 'hidden'` where its Radio uses
`sr-only` — that is an accessibility defect in Konsta and must **not** be copied; `sr-only` in both.

**Tabbar.** "A tab bar **floats above content** at the bottom of the screen. Its items rest on a Liquid
Glass background that allows content beneath to **peek through**" **[APPLE-HIG]**; it "can be configured
to minimize on scroll" and re-expands on the reverse scroll, **opt-in** via `tabBarMinimizeBehavior`
**[APPLE-WWDC 323]**. iPad puts the tab bar **near the top** and can convert it to a sidebar. Hard
prohibitions: **2–5 tabs**, avoid overflow, **don't disable or hide tab buttons** ("if a section is
empty, explain why"), and "**use a tab bar to support navigation, not to provide actions**". A modal
*may* cover it. `[GAP]` — no height, inset, radius or minimized height; the 21 pt inset and 11 pt label
in circulation are **[COMMUNITY — learnui.design]**.
→ For this repo the load-bearing part is the last prohibition: a bottom bar carrying page actions is a
toolbar, not a tab bar, and our phone shape already puts page actions in the top bar's `ButtonGroup`. A
`Tabbar` here is therefore a **navigation** component for a console that wants bottom-anchored
sections, and it must refuse to hide a tab it has no content for.

**ActionSheet.** One real behavioural change: "It used to appear at the bottom of the screen, no matter
where the action came from. Now, **it springs from the action itself**, which serves as the source"
**[APPLE-WWDC 356]** — and it "lets people interact with other parts of the interface". `[GAP]`
→ The origin-anchored spring is a `transform-origin` we could take; the "interact with other parts" half
is a `Popover`, not a sheet, and conflicting with our `data-scroll-lock` invariant is not worth it.
Recorded, not adopted.

**Toolbar.** The most concretely revised component, and the rules are about **grouping**:
"**Group bar items by function and frequency**"; "**not group symbols with text**… since it could be
perceived as a single button"; "**a primary action, like Done, stays separate and appears tinted**";
"**minimize the number of groups**… in general, **aim for a maximum of three**"; "**prefer
system-provided symbols without borders** — borders (like outlined circle symbols) aren't necessary
because the section provides a visible container"; "if your bar is feeling too crowded… **move secondary
actions into a `more` menu**"; and standard components have "corner radii that are **concentric with bar
corners**" **[APPLE-HIG, APPLE-WWDC 284/356]**.
→ Four of these land directly on `ButtonGroup`. Its shared capsule with hairline dividers *is* Apple's
"image buttons share a background"; its `max`-then-`more_horiz` spill *is* the crowding rule; and its
priority-ordered array is the frequency rule. Two are violations worth naming: a capsule holding one
labelled and one glyph-only button is Apple's "perceived as a single button" defect, and **`IconHolder`
inside a shared capsule is Apple's bordered symbol** — a tinted circle drawing a container inside a
container. One divergence stands: "**don't add an overflow menu manually**" cannot apply, because the web
has no system overflow.

**Search.** Two sanctioned patterns, and both of ours are one of them. "**Search in the toolbar places
the field at the bottom of the screen, within easy reach.** And on iPad and Mac, it appears in the
top-trailing position"; the field "appears **on its own Liquid Glass surface**"; "the system may choose
to **minimize the search field into a toolbar button**"; and separately a **dedicated search tab** whose
selection replaces the tab bar with a field over "a search landing page… to provide suggestions, promote
discovery, and encourage exploration" **[APPLE-WWDC 323, APPLE-HIG]**.
→ `HeaderSearch`'s phone circle that **navigates to `/search`** is exactly Apple's search-*tab* style,
landing page included; `ExpandingSearch`'s icon-animates-into-a-field is Apple's *toolbar* style. Both
are correct, which retroactively vindicates the split. **What Apple does not sanction is a field that
opens over the title** — the defect this repo already fixed by measurement, now with a citation. The one
unadopted rule is the placement: Apple puts a phone search field at the **bottom**, in the thumb zone,
where `PhoneSearch` puts it at the top of `<main>`. That is a real divergence and a candidate change,
not a bug.

**Toast.** `[GAP]` — **Apple has no toast or snackbar component and no such page. Any iOS metric for one
is invented.** This is where §6 takes over: the snackbar is Android's component, with Android's numbers.

**Large titles**, for completeness, since `/settings` has one: "large titles are now **placed at the top
of the content scroll view, and scroll with the content underneath the bar**" **[APPLE-WWDC 284]** —
which is what our collapsing-title handshake already does, and it now has a new `subtitle` API beside
it. 34 pt bold / 17 pt semibold are **[COMMUNITY]**, though 34/41 *is* the HIG's Large Title step.

### 5.5 The prohibition that lands hardest on this repo

> "**Don't use Liquid Glass in the content layer.**… including it in the content layer can result in
> unnecessary complexity and a confusing visual hierarchy. Instead, use standard materials for elements
> in the content layer, such as app backgrounds." **[APPLE-HIG]**

With Apple's own worked counter-example: "You may be tempted to use Liquid Glass everywhere but **it is
best reserved for the navigation layer that floats above the content**. Consider this tableview:
**making it Liquid Glass would make it compete with other elements and muddy the hierarchy**"
**[APPLE-WWDC 219]**. The sanctioned exception is narrow and transient: a slider or toggle "takes on a
Liquid Glass appearance to emphasize its interactivity **when a person activates it**".

**Every `Card` in this repo is `.glass-panel`.** So the literal reading says the content layer of every
page is made of the navigation material, and §1's first invariant is a standing deviation from iOS 26.

**We are not changing that**, and the reason is the canvas. Apple's rule protects a hierarchy where
content is opaque and chrome floats; this app's content sits on an aurora field that is *meant* to show
through, which is the look the operator signed off and the reason the envelope, the field tokens and the
theme stops exist at all. Reversing it is a different product, not a compliance fix.

What we should take instead are the two rules underneath it, which are correctness rather than taste:

- **"Always avoid glass on glass."** "When placing elements on top of Liquid Glass, **avoid applying the
  material to both layers. Instead, use fills, transparency, and vibrancy for the top elements**"
  **[APPLE-WWDC 219]** — and the mechanism: "**glass can not sample other glass**, so having nearby glass
  elements in **different containers** will result in inconsistent behavior" **[APPLE-WWDC 323]**.
  On the web that statement is *literally true and measurable*: §4.6's backdrop-root list means a
  `.glass-control` inside a `.glass-panel` samples only what is painted **between** them — the panel's own
  fill — not the page. **A nested glass surface in this repo may be blurring nothing.** That is a
  candidate finding, testable by sampling painted pixels, and it is the highest-value thing in this
  section.
- **Where two glass layers would collide, remove one.** "**Maps removes the buttons** [when the sheet
  expands]. This prevents glass elements from overlapping other glass elements, and keeps the illusion
  of a single floating layer of glass intact" **[APPLE-WWDC 284]**. That is the pattern for a phone sheet
  rising over a glass toolbar — and it is what the nav drawer already does when it strips the bar's title
  and tools.

Two more from the same list that are directly checkable here: "**apply the material directly to the
control, not its inner views**", and "**avoid tinting all your elements. When every element is tinted,
nothing stands out**" — with the naive-CSS failure named exactly: a solid accent fill "is completely
opaque and **breaks the visual character of Liquid Glass**". Apple's tinting is "a range of tones…
**mapped to content brightness underneath**", so the CSS equivalent is a **low-alpha accent over the
blurred backdrop**, never `background: rgba(accent, .9)`, and **one** tinted surface per view.

### 5.6 Motion: Apple names no durations, and the negative result is the finding

No duration, no easing curve and no spring parameter for Liquid Glass appears in the HIG, the developer
documentation or any of sixteen WWDC25 transcripts. The Motion page's entire iOS 26 addition is one
sentence, and it is about input devices: Liquid Glass "responds to **direct touch interaction with
greater emphasis**… but produces a **more subdued effect** when a person interacts using a **trackpad**"
**[APPLE-HIG]**.

The vocabulary is behavioural — "instantly flexing and energizing with light", "gel-like flexibility",
"scaling, bouncing, and shimmering", menus where "**the bubble simply pops open**", sheets that "morph
out of the button that presented them", and glass that "**subtly recedes, becoming more opaque and gently
growing in size**" as focus deepens. The one quantitative rule Apple publishes is about *merging*, not
timing: a container's `spacing` decides when two glass shapes blend, and "a spacing value… larger than
the spacing of an interior `HStack`… **causes Liquid Glass effects to blend together at rest**"
**[APPLE-DEV]**.

Two consequences. **Apple's spring ladder (damping ratio + response; move 1.0/0.4s, drawer 0.8/0.3s) is
from WWDC 2018** and is defensible as "Apple's house springs" but must never be presented as iOS 26's.
And the timing figures circulating from community Liquid Glass repos (`.bouncy(duration: 0.4)`,
`spring(response: 0.3, dampingFraction: 0.6)`) are **author-chosen sample-code values**, not system
constants — as is the widely-shared "13% battery drain" claim, which is one person's anecdote.

What we keep from the older, still-current Motion guidance, because it is actionable and unchanged:
brevity and precision in feedback animation; **avoid motion on interactions that occur frequently**;
**let people cancel motion** rather than waiting out an animation; and symmetric paths — a view revealed
by sliding down is dismissed by sliding up, which is the rule a bottom sheet has to obey.

### 5.7 The rule this section leaves behind

**Every pixel number in a new component carries its provenance in a comment.** Three labels are enough:
Apple's (44px target, 12/24pt padding, 35% dimmer, the Dynamic Type steps), Konsta's (the metric
reference this repo already maps in `design-lite/README.md`), and ours (everything else, which is most
of it). Given §5.1, this is what makes the library auditable against iOS 27 instead of re-guessable —
and it costs one clause per declaration.

## 6. The Android adaptive layer

Where §5 is mostly negative results, this half is the opposite: Google publishes the numbers as
**shipped constants in AOSP**, so almost everything below is checkable against source rather than
against prose. Provenance labels here are **[FP-doc]** (developer.android.com), **[FP-src]** (an
androidx constant, i.e. the strongest kind), **[2nd]** (secondary) and `[NOT FOUND]`.

One gap worth knowing up front, because it is the mirror of §5.1: there is **no first-party
line-length or measure guidance** anywhere in Android's corpus. Where Android has no number we do not
borrow one from folklore. (The per-size-class **margin** figures — **16dp at compact, 24dp everywhere
else** — were the doubtful ones and are now **[FP-src]**, recovered from AOSP rather than from
`m3.material.io`, which does not render to a fetcher. **The margin equals the pane spacer at every
class above compact**, which is what makes a two-pane window read as one rhythm rather than as two
columns that happen to be adjacent.)

### 6.1 The size classes, and how they reconcile with ours

The doc table and the AOSP constants agree exactly **[FP-doc + FP-src, `WindowSizeClass.kt`]**:

| class | boundary | Google's own device gloss |
| --- | --- | --- |
| Compact width | `< 600` | "99.96% of phones in portrait" |
| Medium width | `600 – 839` | "93.73% of tablets in portrait" |
| Expanded width | `840 – 1199` | "97.22% of tablets in landscape" |
| Large width | `1200 – 1599` | "large tablet displays" |
| Extra-large width | `≥ 1600` | "desktop displays" |
| Compact height | `< 480` | "99.78% of phones in landscape" |
| Medium height | `480 – 899` | — |
| Expanded height | `≥ 900` | — |

**They are WINDOW size, not screen size**, which for us is free — a browser viewport already is the
window — and **width is decided first, height second**.

Three things about that table are easy to get wrong. **Large and extra-large are opt-in**: they arrive
as a second constant set (`BREAKPOINTS_V2`, reached with
`currentWindowAdaptiveInfo(supportLargeAndXLargeWidth = true)`), and default code still collapses
everything ≥840 into "expanded" **[FP-src]**. **Google's own API prefers a threshold test to a class
switch** — `isWidthAtLeastBreakpoint(600)` over a `when` over class names — for the reason that
1200 was inserted *between* two existing classes, which is exactly what silently breaks an enum switch;
the web analogue is a `min-width` query, which we already use, so this costs nothing to obey. And the
concept has been **renamed to "breakpoints"** in M3: the old window-size-classes URL is a 404, so a
citation to it is a citation to nothing.

Reconciled against this repo, and the divergences are real rather than cosmetic:

| question | Android | here | verdict |
| --- | --- | --- | --- |
| chrome swaps (bar ⇄ rail) | **600** | `md` = **768** | ours is 168px later |
| two panes appear | **840** (600 opt-in) | `lg` = **1024** | ours is 184px later |
| third pane / wider panes | **1200** | — | we have no third band |
| short window overrides width | **height < 480** | nothing | **absent here entirely** |

**Do not move the shell's breakpoints.** `md` is where `/settings`' own layout changes and where the
whole bar shape is decided; `lg` is where the nav drawer becomes a rail. Both are measured, tested and
were consolidated *out* of a per-page mess at real cost (CLAUDE.md: chrome that changes shape at a
different width per page is the one thing a shell must not do). What this table buys is not a
renumbering, it is a **vocabulary**: `md` is this repo's compact→medium boundary and `lg` is its
one-pane→two-pane boundary, and a new component asks *which boundary am I about to cross* rather than
inventing a width. Where our number differs from Google's, the divergence is now written down with the
figure, which is the whole point of §5.7.

### 6.2 The pane-count table, which replaces ad-hoc layout breakpoints

**[FP-src]** `calculatePaneScaffoldDirective` — one table, four bands:

| window width | panes | gutter | preferred pane |
| --- | --- | --- | --- |
| `< 600` | 1 | 0 | 360 |
| `600 – 839` | 1 (**2 opt-in**) | 0 (24) | 360 |
| `840 – 1199` | 2 | **24** | 360 |
| `≥ 1200` | 3 | 24 | **412** |

The opt-in two-panes-at-medium variant is first-party (`calculatePaneScaffoldDirectiveWithTwoPanesOnMediumWidth`) and is probably right for a console, whose panes are narrower than a tablet app's.

**A pane is fixed-flexible, not a ratio** — and this is the trap: list-detail has *no* documented
ratio, the list takes 360 (412 at ≥1200) and the detail absorbs the remainder. Only the **supporting**
pane has ratios, **50/50 at medium and 70/30 at expanded** ("typically about two thirds").
Two sizing models for two relationships, and picking the wrong one is why side columns end up as
percentages that look wrong at both ends. **24px is the one gutter figure that is a shipped constant**;
if this repo needs a single number for a pane gap, it is 24.

### 6.3 Presentation change, and the half everyone skips

Google's three adaptive strategies, verbatim and **exactly three** — "**reflow, reveal, presentation
change**" **[FP-doc]**. (A four-item "reveal / reflow / expand / reposition" list is *not* Google's;
`Expanded` is a pane *state* and "reposition" appears only as an instruction about dialogs. That
four-item shape is Microsoft Fluent's.)

- **reflow** — "the layout grid expands from vertically oriented to multi-column";
- **reveal** — extra width *shows content that was hidden*, rather than enlarging what was there;
- **presentation change** — **Do:** "allow a component to change its presentation. For example, **a
  bottom sheet can become a side sheet at larger sizes**." **Don't:** "**stretch components** — instead
  allow the component to change presentation **and set a max width**."

That last clause is the half that gets skipped, and Google ships the numbers as constants:

| surface | max width | source |
| --- | --- | --- |
| bottom sheet | **640** | `SheetDefaults.SheetMaxWidth` **[FP-src]** |
| snackbar | **600** | `Snackbar.kt:604` **[FP-src]** |
| dialog | **560** (min **280**) | `AlertDialog.kt:410-412` **[FP-src]** |
| menu | **280** (min 112) | **[FP-src]** |
| drawer / expanded rail / modal rail | **360** | **[FP-src]** |

**A surface that has changed presentation but not gained a max width has not been adapted.** So a
sheet on a 1440px console is a 640px centred card, not a full-bleed band — expressed as a token, not
as a judgement call.

### 6.4 The bottom-sheet rule, and it is bound to PANE COUNT rather than to a width

This is the single most decision-relevant finding of the Android half, assembled from three
first-party pieces rather than quoted from one:

> A secondary surface is a **modal bottom sheet while the window can hold one pane**, and becomes a
> **side sheet / real pane as soon as it can hold two**. It never exceeds **640px** as a sheet, and as
> a pane its preferred width is **360px** (412 at ≥1200).

The pieces: `AdaptStrategy.Levitate`, whose own KDoc describes a pane drawn above the others "like a
pop-up or a sheet (**for example, as a bottom sheet or a side sheet**)" — Google's code treating the two
as one component in two presentations — plus **`Levitate.onlyIfSinglePane(directive)`**, plus the
supporting pane's documented compact behaviour ("below the main content or inside a bottom sheet")
**[FP-src + FP-doc]**.

Note what it replaces: **a hard-coded sheet breakpoint.** The threshold is not a special width for
sheets, it is the pane-count boundary — which in this repo is `lg`, the width where `SplitPanel`
already switches and where the drawer already becomes a rail. So the reported defect on
`/pipelines/dlq` has a *rule* behind its fix rather than a taste: below `lg` that panel is one pane, so
the detail is a modal bottom sheet; at `lg` it is two panes, so the detail is the column it already is.

**Three honest limits on that rule, and the third one is a genuine divergence rather than a gap.**
Compose Material 3 ships **no side-sheet component at all** (no `SheetSide*` token file, no
composable), so "bottom sheet becomes side sheet" is guidance Google has not itself implemented. The dp
threshold for bottom→side is `[NOT FOUND]`, which is exactly why binding it to pane count is the right
move rather than a workaround — 640 can be *derived* from `SheetMaxWidth` on the argument that a sheet
which has stopped growing has stopped tracking its window, but that derivation is ours and is not
Google's number.

And **`Levitate` is not what Android does to a list-detail DETAIL pane.** The strategy for that one is
`AdaptStrategy.Hide` plus a navigation: on compact the detail becomes a **full-screen destination**, not
a sheet. `Levitate` — and therefore the sheet-or-pane reading above — belongs to the pane that *floats*,
which in Android's vocabulary is the supporting or extra pane. So on strict Android grounds
`/pipelines/dlq`'s detail should be a pushed screen. We are taking the sheet anyway, for three stated
reasons: the operator asked for the Sheet Modal idiom by name; a sheet is the iOS atom and §0 puts atoms
under iOS; and this console's detail panel is *supporting* content — it annotates a row that stays
selected — rather than a destination the reader navigated to. That is a deviation with an argument
behind it, which is the only kind this document allows.

### 6.5 What happens *during* a size change — three rules and a back button

All **[FP-doc]**, all invisible to a type checker, each one a bug the first time a window is resized in
the wrong state:

- **narrowing keeps the DESTINATION, not the parent.** "If an expanded-width display showing both the
  list and detail panes narrows to medium or compact, **the detail pane remains visible and the list
  pane is hidden**."
- **widening from a detail must retro-select** the corresponding list row.
- **widening from a list must show a placeholder** detail pane — not an empty box, and **not an
  auto-selected first row**. Worth flagging: several routes in the lakehouse console call
  `selectFirstWhenReady(...)`, which is the behaviour this rule names as wrong for the widen case.
- **back = "pop until the LAYOUT changes"**, skipping sibling content changes
  (`BackNavigationBehavior.PopUntilScaffoldValueChange`, the documented default): tap row 1, then row 2
  from inside the detail, then back, and you land on the **list** — not on row 1. That is a better
  description of what `lib/navHistory.ts`'s `backTarget()` already does than "leave the screen family",
  and it comes with Google's own caveat: "if the device size changes mid-navigation, this behavior may
  produce unintuitive results."

### 6.6 Two things Android does that this repo does not do at all

- **A short window overrides the width.** `navigationSuiteType` resolves in order: compact width ⇒
  bottom bar; **tabletop posture or compact height ⇒ bottom bar**; else ⇒ collapsed rail
  **[FP-src]**. And for the header, `showTopAppBar = isHeightAtLeastBreakpoint(HEIGHT_DP_MEDIUM_LOWER_BOUND)` — **hide the top bar below 480px of window height** **[FP-doc]**. Nothing here consults
  height. A laptop at 1280×420 with a keyboard open gets our full desktop chrome and very little
  content.
- **A tall narrow window is a two-row layout, not a phone.** When the window can hold one horizontal
  pane but is **≥900px tall**, AOSP splits it into **two vertical partitions with a 24px spacer**
  **[FP-src]**. (Google's own source carries a `TODO(conradchen): Confirm the table top mode settings`
  on the tabletop branch, so the *posture* half is provisional in Google's code; the height half is
  not.)

Both are recorded as gaps rather than proposed as work: neither has a reported defect behind it, and
the first is the cheaper of the two if one ever appears.

### 6.7 Three rules that ratify decisions already made here

- **"Adapt your app's design at the component or pane level, rather than designing entire screens per
  size, input, form factor, and posture."** **[FP-doc]** — that is `@container` over viewport queries,
  argued by Google in prose, and it is already this repo's stated preference (CLAUDE.md step 4).
- **Feeds are a min-column-width, never a per-breakpoint column count.** `GridCells.Adaptive(minSize =
  180.dp)` + "as many columns as can fit" **[FP-doc]**, i.e. `grid-template-columns: repeat(auto-fill,
  minmax(180px, 1fr))` with `grid-column: 1 / -1` for full-width headers. Zero breakpoints for the most
  common console layout — **every `sm:grid-cols-2 lg:grid-cols-3` in the tree is a candidate for
  deletion.**
- **Density follows INPUT, not width**, and it is first-party twice:
  `WindowEngagementInfo.EngagementMode.PRECISE_POINTER` ⇒ "higher information density, different
  navigation patterns" **[FP-doc]**, and `shouldUsePrecisionPointerComponentSizing` — "whether a
  precision pointer is present, and thus whether components should have **denser spacing and sizing**"
  **[FP-src]** — with real deltas shipped (dialog padding 24→20 and 24→16, button 10→8). The web
  equivalent is `@media (pointer: fine)` / `(hover: hover)`, both long-supported.
  **This reframes our 44px floor: it is a touch-input rule, not a small-screen rule**, and a 1440px
  window driven by a mouse is where holding 44px everywhere costs density for nothing. Note Google does
  *not* apply a uniform multiplier — the menu's icon-to-text gap goes **8→12** while paddings shrink —
  so densify per component, deliberately, or not at all.

### 6.8 Navigation: one affordance at a time, and the drawer is on its way out

**The ban exists and is stated twice, verbatim** — "*Never use the navigation rail and navigation bar
simultaneously*" and "*Avoid using two navigation components on the same screen*" **[FP-doc]**, with one
exception: a **modal** drawer may coexist, because it is not present until it is summoned. That is worth
recording precisely because this repo *earns* it structurally rather than by rule: the phone drawer and
the desktop rail are one component at two widths, and `createWideShell()` returns one answer. It is also
the argument that settles the `Tabbar` question in §7 — a bottom tab bar in this shell would be a second
simultaneous navigation affordance beside the sidebar, so a `Tabbar` here is for a surface that has no
sidebar, not an addition to the shell.

The metrics, all **[FP-src]**: short bar **64** (the older `NavigationBar` is **80**), collapsed rail
**96**, expanded rail **220–360**, drawer **360** (min 240). Two behavioural notes: the whole switch is
nine lines of shipped Kotlin (compact width ⇒ bar; ≥600 but compact height **or** tabletop ⇒ bar again;
else collapsed rail), and `WideNavigationRailExpanded` is **never returned by it** — expansion is an
application decision, not a breakpoint, which is exactly how this repo treats `uiStore`'s sidebar
collapse. And **the drawer is explicitly deprecated in favour of the expanded rail** **[FP-doc]**; we do
not follow that, because our drawer *is* the phone presentation of the rail rather than a separate
desktop component, but it is the reason not to add a *second*, desktop-only drawer later.

### 6.9 The one motion finding worth transplanting

§5.6 is a negative result — Apple published no Liquid Glass timings. Android's are shipped tokens, and
one relation in them is worth taking even though the exact constants are not: **Material 3 Expressive's
six motion tokens are {default, fast, slow} × {spatial, effects}, and the three EFFECTS springs are
byte-identical between the standard and expressive sets, every one at damping ratio 1.0 — critically
damped [FP-src].** So *effects never overshoot and only spatial motion does*, which is encoded in
Google's numbers and written in none of its prose.

That transplants with zero visual commitment: a fade, a colour crossfade or a blur ramp gets a plain
ease and never a bouncy curve, while something that *moves* — a sheet rising, a pane sliding, the
`SegmentedTabs` pill travelling — is allowed to overshoot. Our existing durations stay; this is a rule
about which curve a property may take, not a new set of numbers. Note also that Expressive's shape scale
has **no 24dp step**, which is worth knowing before inventing one, and that the only spring constant
verified anywhere in the Android corpus is `PaneExpansionState`'s snap
(`spring(dampingRatio = 0.8f, stiffness = 380f)`) — valid for a pane-resize snap and nothing else. **Do
not implement a spring constant from memory**; there is no first-party ladder to recall.

## 7. The per-component verdict

The diff: what each component is today, what the two references say, and what changes. "→" is the
decision; anything marked **later** is deliberately not in the first pass.

| component | iOS 26 | Android | verdict |
| --- | --- | --- | --- |
| **`Sheet`** (new) | inset half-sheet with rounded bottom corners; flush and **more opaque** at full height; morphs from its trigger | a *floating* pane is a modal bottom sheet **while one pane**, a side pane at two; **max 640px**; peek 56, drag handle 32×4. (A list-detail DETAIL pane instead becomes a full-screen destination — §6.4) | → build it. Below `lg`: bottom sheet, `max-w-[640px]` centred, inset with rounded bottom corners at partial height, flush + more opaque at full. At `lg`: the caller's side pane. One `detent` prop (`half` \| `full`), not a free height |
| **`Popup`** (new) | no such control; the analogues are sheet and popover — **regular glass, never clear**, "remove custom background views" | dialog **max 560 / min 280**; "reposition dialogs to be reachable"; padding 24 (20/16 with a pointer) | → full-screen below `md`, centred dialog from `md`, capped at **560** rather than Konsta's 640 — Android's is the shipped constant and this is a dialog, not a sheet |
| **`Checkbox`** (new) | **no iOS checkbox**; the iOS form is a multi-select **circle**, macOS's is a rounded rect | row 48dp = Android's touch minimum | → circle (`rounded-full`), `sr-only` input never `hidden`, 44px hit region via the row. Provenance comment saying it is iOS's multi-select circle, not macOS's checkbox |
| **`Radio`** (new) | **no iOS radio**; one-of-N is a segmented control, a picker, or a list with a trailing checkmark | — | → circle with a filled dot, same mechanics as `Checkbox`; and the doc note that for ≤5 visible options `SegmentedTabs` is the more iOS-correct control |
| **`Tabbar`** (new) | floats above content, glass, content peeks through; minimize-on-scroll is **opt-in**; **2–5 tabs**; **navigation, not actions**; never hide a tab | bottom bar **64** (the older bar is 80) below **600**, rail above; "**never** use the rail and the bar simultaneously" (§6.8) | → build it as *navigation*, for a surface that has **no sidebar** — inside this shell it would be a second simultaneous navigation affordance. It must refuse to hide a tab it has no content for, and it is not where page actions go — those stay in the toolbar's `ButtonGroup`. Minimize-on-scroll: **later** |
| **`ActionSheet`** | now **springs from the action itself**, and lets people interact with the rest of the UI | it is a sheet: **max 640** | → the 640 cap is **refused** (§8 item 8: it is the only band this sheet occupies, and a narrower cap was measured as dead scrim beside the tapped control — its 768 stays, `Sheet` takes the 640); a `transform-origin` at the trigger is still to do. The "interact with the rest" half is refused too — it contradicts `data-scroll-lock`, and that invariant is worth more |
| **`Toolbar`** | group by function and frequency; **never group symbols with text**; primary action separate and tinted; **max three groups**; **symbols without borders**; concentric with bar corners | 64px small bar; hide the top bar below **480px of height** | → the phone title is centred (§8 item 6, **done**; §2 has the mechanism); still to do: audit `ButtonGroup` for the symbols-with-text mix and for `IconHolder` inside a shared capsule, which is Apple's bordered-symbol defect. Height rule: **later** |
| **search** | **two** sanctioned patterns and we have both — a circle that navigates to a landing page *is* the search-tab style; expand-in-place *is* the toolbar style. A field over the title is sanctioned by neither | docked header **56**, full-screen header **72** — a taller header for the phone form | → **both landed** (§8 item 9), and the pair maps onto the two forms we already had: `PhoneSearch` is the DOCKED bar (56, with a 17px label instead of the desktop's 15), `/search`'s `size="lg"` field is the FULL-SCREEN one (72, `max-md:` only — it stays 60 on a desktop, where it is a hero field and not a header). Apple puts a phone search field at the **bottom**, in the thumb zone, where ours is at the top of `<main>`: a real divergence, recorded, **not** changed without the operator |
| **`Toast`** | **Apple has no toast component. Any iOS metric for one is invented** | snackbar **max 600**, single line 48, two lines 68, spacing 16 | → this one is Android's outright, and it has **landed** (§8 item 7): bottom-anchored above the safe area below `md` (Konsta's `left-safe right-safe bottom-safe`), top-right from `md`, cap 600, our 380px kept above the breakpoint. The keyframes are media-scoped with it, since travel has to follow the anchor |
| **`Dropdown` / `MenuRow`** | icons on the **leading** edge; don't repeat an icon across a related group — "use the symbol once to introduce the group"; the bubble "pops open" | menu **max 280**, min 112 | → the 280 cap is **in** (§8 item 8), as `--dropdown-cap` composed into the panel's one `max-width` so a `Popover` sharing that panel keeps its own bound. Our phone `min-w-[250px]` sits inside it, so nothing else moved |
| **`Modal` / `ConfirmDialog`** | dialogs morph out of the button that presented them; alerts are **regular** glass, type bolder and left-aligned | **560 / 280**, and "reachable on all displays" | → 560 is **already met** by `ConfirmDialog` (448) and **refused** for `Modal`, whose `size` is a caller API and whose `lg`/`xl` exist for content an alert metric is not about (§8 item 8). Both still blur their scrim, which §2 has ruled out twice — that is a separate commit, not this one |
| **`Card`** | "**don't use Liquid Glass in the content layer**" | — | → **unchanged, as a stated deviation** (§5.5). What is actionable is the nesting: get glass-on-glass to at most two layers, and check whether a nested `.glass-control` is sampling anything at all |
| **`SplitPanel`** (lakehouse) | a sheet expanding recedes and grows more opaque; where two glass layers collide, **remove one** | bottom sheet ⇔ side pane at the **pane-count boundary**; narrowing keeps the **destination**; widening **retro-selects** or shows a **placeholder** | → the reported Problem 1, **landed** (§8 item 10): at ONE pane the detail is a `Sheet` at the `half` detent, switched on `createTwoPanes()` rather than a `lg:hidden` pair. And `selectFirstWhenReady` is the auto-select Google names as wrong for the widen case — worth a look, separately |

Two components the references argue about and the answer is "neither wins": `SegmentedTabs` is iOS's
segmented control (≤5 segments, equal width, don't mix icons and text across segments — all of which
the component already does) *and* Android's tab row, and nothing in either reference contradicts what
is shipped. `Toggle` is the one control iOS 26 explicitly licenses to become glass **on interaction**
and then stop, which is a nice-to-have rather than a fix.

## 8. The order

Phone-first at every step, per §0: build at 393px, then widen. Each numbered item is a commit.

1. **`Sheet`** — the new primitive everything else leans on, and the one with a reported defect behind
   it. `Portal` + `transition-discrete` + `starting:` (the `ActionSheet` mechanism, since a sheet needs
   a CSS-only exit), `data-portal-surface`, `data-scroll-lock`, `max-w-[640px]`, the two detents.
   **Done** — `23b5024`, copied into both consoles by `d0e86f8`.
2. **`Popup`** — full-screen below `md`, `max-w-[560px]` centred dialog above. Native `<dialog>` +
   `createDialogHost`, since it wants inertness and Escape. **Done** — `a6f9e20`.
3. **`Checkbox` + `Radio`** — one commit; they share their mechanics and their provenance note.
   **Done** — `15f4849`.
4. **`Tabbar`** — navigation only, 2–5 items, no hidden tabs. **Done** — `098e171`.
5. **Concentric radii as tokens** — publish `--radius` on the glass surfaces and derive children with
   `max(min, calc(--radius - --pad))`, including the standalone fallback. Cheap, and it is what will
   make the set read as iOS 26 rather than iOS 18. **Done** — `d1e2d33`, and the shipped token names
   are `--surface-radius` / `--surface-pad` / `--concentric-min` rather than the `--radius` / `--pad`
   this line and §5.2's snippet spell.
6. **`Toolbar`**: centre the phone title. Small, visible, and the operator asked for it explicitly.
   **Done** — see §2 for the mechanism and for the three things about the shipped shape that are not
   obvious (equal `1fr` side tracks, `max-md:justify-self-start`, and 17px bold rather than iOS's
   semibold).
7. **`Toast`**: bottom-anchored on a phone, 600 cap. **Done.** All four insets below `md`
   (`--safe-top/right/bottom/left`, because a phone in landscape has a notch on a SIDE and this is
   the width that spans the screen), `max-w-[600px]` + `mx-auto` inside them, and the region stays
   top-trailing at our 380px from `md` up. Two things that were not in the plan: the travel axis has
   to move with the anchor — `@keyframes slideIn`/`slideOut` are REDEFINED inside
   `@media (width < 48rem)` so the card rises from the bottom instead of arriving sideways, which
   keeps one class name per state and no JS branch — and the 24px dismiss button took `.touch-44`,
   since a toast is small enough that a real 44px circle in it would out-rank the toast's own text.
   `max-md:top-auto` is mandatory: a `fixed` box with both `top` and `bottom` set is over-constrained
   and the browser drops one of them, not necessarily the one you meant.
8. **The max-width caps** for `Dropdown` (280), `Modal`/`ConfirmDialog` (560), `ActionSheet` (640) —
   one commit, since it is the same rule five times. **Done, and it turned out to be the same rule
   ONCE plus four surfaces that already satisfy it or must not.** Reading each component is what
   settled that, so the verdicts are recorded here rather than left to be re-derived:

   - **`Dropdown` 280: applied**, and it is the only real gap — a menu row with a long label used to
     grow to within 16px of the viewport, i.e. a command list wearing a dialog's width. It arrives as
     `[--dropdown-cap:280px]` on the MENU's panel class, composed into the panel's single
     `max-w-[min(var(--dropdown-cap,100%),calc(100vw-1rem))]`, for two reasons. A `Popover` shares that
     panel and must NOT be capped (arbitrary content — a notifications list is not a menu), and **two
     `max-w-*` utilities on one element have no reliable winner**: same property, same specificity, so
     the outcome is whichever Tailwind emitted last, which is not something a class list can express.
     One declaration reading a variable cannot lose that race.
   - **`ConfirmDialog` 560: already satisfied**, at `max-w-md` = 448. Its `min` is satisfied by
     geometry too — `w-full` inside a `p-4` dialog is 288px on a 320px viewport, above Material's 280.
   - **`Modal` 560: refused.** `size` is a caller API — `sm` 448 / `md` 512 / `lg` 672 / `xl` 896 /
     `full` — so a blanket 560 deletes three of its five options, and `lg`/`xl` exist for the content
     Material's *AlertDialog* metric is not about (a table, a two-column form). The rule it comes from
     asks that an adapted surface **declare** a max width rather than stretch, and all five entries do.
   - **`ActionSheet` 640: refused, and item 1 had already refused it.** Its 768 was derived from where
     the phone LAYOUT stops (`/settings` swaps shape at 768), against a measured defect — a 576 cap
     left ~85px of dead scrim either side of a control the reader had just tapped, reading as a sheet
     that failed to open. 640 leaves 63px of the same thing in the 640–767 band, which is the only band
     this component ever occupies, since it never appears above the phone layout. `Sheet` takes
     Material's 640 because it appears at every width up to `lg`; two caps with two stated reasons
     beats one cap with none, and `Sheet.tsx`'s own header carries the same note.
9. **`PhoneSearch`**'s taller header. **Done** — `SearchInput.tsx`, one file, three copies. The 56/72
   pair turned out to name the two search forms this app already has rather than one control at two
   sizes: `PhoneSearch` is the docked bar (`min-h-14` on the input, plus `text-17` — `md`'s 15px was
   the desktop's, inherited because this control was born as a full-width `SearchInput`), and
   `/search`'s `size="lg"` field is the full-screen header, so it takes `max-md:min-h-18` and keeps
   its derived 60px above the breakpoint. Three things are worth carrying to the next height:
   - **`min-height`, not more padding.** An `<input>` centres its single line in its content box, so
     the height needs no compensating padding and the absolutely-positioned icons (`top-1/2` of the
     wrapper) follow for free. It also makes a platform NUMBER read as that number rather than as
     arithmetic over two paddings and a line-height a `--text-*` retune can move. Verified in the
     built sheet that `box-sizing: border-box` is in `@layer base`, i.e. 56 is the pill's whole
     height and not 56 + 20 of padding.
   - **`max-md:min-h-18` and nothing above it.** Naming the desktop's own 60px as a second `min-h-*`
     would put two declarations of one property at one specificity on one element, and the winner of
     that is Tailwind's emission order, not the class list's — the trap CLAUDE.md records for two
     `max-w-*` utilities, and the same one item 8 dodged with `--dropdown-cap`.
   - **the docked 56 is reached with `[&_input]:`, on purpose.** A fourth public `size` on a
     primitive with a dozen call sites is a bigger commitment than two descendant selectors from the
     one component in the same file that wraps it — the argument `PhoneSearch`'s `querySelector`
     already makes, in CSS. What makes it safe rather than merely short is that
     `.[&_input]:text-17 input` is (0,1,1) against `SIZES.md`'s (0,1,0) `.text-15`, so it wins on
     WEIGHT and not on emission order. Confirmed in all three built sheets, unconditional and inside
     `@layer utilities`; `.max-md\:min-h-18` inside `@media not all and (width>=48rem)`.
10. **lakehouse `SplitPanel`** → `Sheet` below `lg`. This is Problem 1, and it is last because it is the
    first *consumer* of the new primitive rather than part of it. **Done** — one lakehouse-only file
    (`SplitPanel` is app-only, appended below `ui/index.ts`'s divider, so this commit has no copies).
    Four things the port settled that the plan did not:
    - **the switch is `createTwoPanes()`, not `lg:hidden`.** The old component rendered BOTH
      presentations and hid one with CSS, which for this component means the detail's every heading
      twice for a screen reader and two elements per anchored id — the structural-difference case
      `lib/useMediaQuery.ts` exists for. Using the shared `PANES_TWO` also stops a `lg:` utility here
      drifting from a page's own layout query.
    - **three defects went with the drawer**, and only one of them was the reported look. It was a
      `position: fixed` box inside `<main>`, which carries `overflow-x-clip` — Chromium paint-clips a
      fixed DESCENDANT to that box while `getComputedStyle` keeps reporting the viewport, so it was
      being cut to the content column with no probe of its own styles able to say so. Its scrim
      blurred, which §2 has ruled out twice by measurement. `Sheet` fixes both by construction: a
      `Portal` is outside every clipping box, and its scrim dims.
    - **`half`, not `full`** — which qualifies `Sheet`'s own "a detail panel is a screen's worth"
      note. `half` is content-sized with a 70dvh cap and an internal scroll, so a long panel scrolls;
      a short one at `full` is a mostly-empty opaque screen. The second failure is both worse and
      more likely across eight panels running from six metadata rows to a transcript. `detent` is
      forwarded so a caller can say otherwise; none does.
    - **the heading is derived once for both presentations.** The multi-select branch (`N selected` /
      `Showing combined totals`) had its own two literals in the column's header, and no call site
      passes `selectionCount` — so the sheet and the column could have disagreed about a state
      nothing exercises. One `heading(props)` now feeds both. Its two strings are still untranslated
      English, which is the pre-existing item on this component and stays out of this commit.
    - **the `actions` slot goes at the top of the sheet's CONTENT**, not into `headerAction`, which
      would replace the sheet's close circle and leave a phone with only the scrim and a key it does
      not have. Nothing passes `actions` today either; the placement is the answer for when it does.

Then, and only as separate decisions with the operator: the `prefers-contrast: more` glass fallback
(§4.5), the glass-on-glass / backdrop-root audit (§5.5), the phone search field's position (§7), and
the compact-height rules (§6.6).

Everything in items 1–9 lands in `design/src/components/ui/`, which is copied **byte-for-byte** into
`prototype/idaas` and `prototype/lakehouse` — so each of those commits carries its two copies, uses
`tr()` and never `t()`, and passes all four gates before it is called done.

**Item 6 is the exception, and it is the expensive kind.** `Toolbar` is `components/layout/`, which is
**hand-copied** rather than shared verbatim: the `cmp` loop in CLAUDE.md does not even look at that
directory, and each console's copy has drifted — idaas by a `ThemeControls` block it has not ported,
lakehouse by shorter comments in the very region item 6 edits. So the change travels as a PATCH, not a
`cp`, and `patch` rejected two of nine hunks on lakehouse for exactly that reason (applied by hand,
`.rej` removed). Verify such a commit in each app's BUILT stylesheet rather than in its source: a
Tailwind class that never reached the scanner fails silently, and the three rules to grep for here are
`grid-cols-\[1fr_auto_1fr\]`, `.max-md\:text-center` and `.max-md\:justify-self-start` — the last two
inside `@media not all and (width>=48rem)`, which has to be checked by walking the enclosing at-rule
rather than by eyeballing adjacency.

## 9. Common traps (常见误区), measured across the three consoles

Everything below cost at least one round while items 1–10 were being carried into `design`,
`prototype/lakehouse`, `prototype/idaas` and the AgentX console. They are written as traps rather
than as rules because each one *looked* like the right move at the time, and because none of them
is visible to `tsc`, to `vite build`, or to `check-locales`/`check-css`. Where a rule already has a
home in `CLAUDE.md` or in `styles/index.css`, this section points at it instead of restating it —
the point here is the mistake, not the mechanism.

### 9.1 "The shared layer is byte-identical" is a claim about three trees, and there are four

`components/ui/`, `lib/` and `styles/index.css` are copied verbatim into the two consoles, and the
`cmp` loop in `CLAUDE.md` proves it. **The AgentX console is not in that loop** — it is a different
repository — so a `cmp`-clean design repo can sit beside a fourth copy that has drifted, and did:
`styles/index.css` was byte-identical across `design`/`lakehouse`/`idaas` and differed from AgentX's
throughout this work. A primitive fixed here is therefore **three copies plus one port**, and the
fourth has no gate at all. Hash the region you edited across all four rather than trusting a loop
that cannot see the fourth tree.

### 9.2 A shared file NAME is not a shared DECISION

`components/ui/SplitPanel.tsx` exists in the lakehouse console and in AgentX, and the same 32px
close cross must carry `touch-44` in one and must not in the other: AgentX renders `PanelBody` a
second time inside an `lg:hidden fixed inset-0` drawer, so a thumb reaches it, while lakehouse
switches the whole component on `createTwoPanes()` and hands the narrow width a `Sheet`, so its
`PanelBody` never renders below `lg`. Both copies now carry a comment saying which side of that
they are on, because the instinct on seeing two same-named files differ by one class is to
reconcile them, and reconciling them either way is the defect. **Before copying a primitive
between consoles, find the component's phone path in each; a class is right or wrong relative to
that, not relative to the file name.**

### 9.3 A prop-per-line audit needs to parse ELEMENTS, and a line window will lie twice

`size="icon-sm"` and `class="touch-44"` are two lines of one JSX element, so
`grep -n 'icon-sm.*touch-44'` finds almost nothing on a fully-fixed file and a ±3-line window both
misses hits and invents them. Counting per element BLOCK gave the real inventory — 69 unfixed sites
in AgentX, 5 in lakehouse, 1 in idaas, 0 in the template. The sibling-overlap question needed a
second parser again, this time walking indentation: container indent, then immediate children at
indent + 2, because an overlap is a fact about SLOTS and a `touch-44` nested three levels down
inside a slot is not the slot's neighbour.

**And the parser's output is a candidate list, not a defect list.** Of the 15 containers it flagged,
reading them showed several were false positives of exactly the kind it was built to avoid:
`BotsSection.tsx:428`'s three grown controls are a copy button inside the text column plus two icon
buttons in the trailing cluster, which share ONE line. Automate the narrowing; read the hits.

**One class of false positive is worth naming, because this repo has met it before in another
gate: JSX inside a `/** */` comment.** The identity console's single unfixed `icon-sm` was
`routes/settings/[[section]]/[[panel]].tsx`'s — a complete `<Button variant="ghost" size="icon-sm"
aria-label=… />` sitting inside a documentation block, i.e. prose about a control rather than a
control. A text scanner cannot tell those apart, which is exactly why `check-locales` once failed on
a `data-i18n` key quoted in an HTML comment (CLAUDE.md). So the last hit in a nearly-clean app is
the one to open first, and the honest count for idaas is **zero**.

### 9.4 The exemption list is the other half of the sweep

A 44px region around a control the reader can never reach measures as a fix and behaves like
nothing. Three shapes produce that, and all three were found in this work:

- **a control that does not render below `sm`** — inside `hidden lg:flex`, inside
  `<Show when={wide()}>`, or inside a component branch a media query has already excluded (§9.2).
  **Five such sites are deliberately unfixed, all of them in the lakehouse console** —
  `ui/SplitPanel.tsx`'s panel cross (two-pane only), the two `icon-sm` buttons in `/ask`'s
  `hidden lg:flex` rail, `/ask`'s `ThreadRow` menu trigger, and `/explore`'s wide-branch close. Each
  carries a comment now, because an unexplained gap in a sweep reads as an oversight and gets
  "fixed" later; only `SplitPanel` had one when the re-audit ran, which is how a first draft of this
  section came to claim nine sites and full coverage. **Count the exemptions by re-running the
  audit, not by trusting a sentence** — including this one.
  `ThreadRow` is the instructive one: nothing in the component says which width it renders at, and
  the answer is two files away at its single call site. An exemption is a fact about the CALL SITE.
- **a hover-revealed control still at `opacity-0`.** A phone has no hover, so the region wraps an
  invisible button. `max-sm:opacity-100` has to land in the same commit — that was two files here
  (`publish/parts.tsx`'s `CodeBlock`, `library/LibraryFileTree.tsx`'s row cluster), and about
  sixteen further non-`icon-sm` sites in AgentX still have the shape.
- **the region on a WRAPPER rather than on the element that handles the click**, which the
  stylesheet's own comment already records as a real mistake in this codebase.

### 9.5 The overlap arithmetic, and the axis it is usually not on

`.touch-44` centres a `::before` on the control and floors it at 44 in both axes, so the overhang
per side is `(44 − box) / 2` on whichever axis the box is under 44. Two grown neighbours both spill,
so a row of them needs the SUM. Measured at 393px on 32px controls: `gap-1` → 8px overlap, `gap-2` →
4px, `gap-3` → 0, and in every overlapping case **the later sibling wins the tap**, so a thumb near
the trailing edge of one control fires the next one. Against a non-grown neighbour only one side
spills and `gap-1.5` is already exact.

Two consequences that are easy to get backwards. On a text control the box width is the
TRANSLATION, so the required gap is not a constant — `Enter manually` is 80px and its Chinese
`手动输入` is 48px (neither spills), but a two-character label is 24px, spills 10px, and loses 8px of
its own region to the icon button beside it. The fix there is the box (`min-w-11`), not the gap, and
it is inert for any label already wider. And `width: 100%`/`height: 100%` mean the region grows only
where the box is small, so a full-width control has no horizontal spill and a control inside a
44px-tall row has no vertical one — which is why four `flex-col gap-2` sites that arithmetic said
were at risk measured 2px clear. The long form is over `.touch-44` in `styles/index.css`.

### 9.6 A harness is a claim about the app, and three things make it a claim about itself

The four `flex-col` sites above were first measured as a **4px vertical overlap**, and that number
was the harness. Three distinct ways it went wrong, each caught only because the harness carried a
control row:

- **a synthetic child is a different child.** A bare `<input>` is ≈21px where this app's `Input` is
  44 (`px-4 py-2.5 text-base` in a bordered wrapper), and swapping one for the other is exactly the
  4px. Rebuild every row from the real class lists, copied out of the source.
- **a static page loading the app's built `assets/app-*.css` can only use classes the app already
  uses.** Tailwind emits what its scanner found, so `min-w-11` — the fix being tested — did nothing
  and the box stayed 24px wide. Same family as the runtime-assembled class that never reaches the
  sheet; inline the declaration when the harness needs a utility the app does not have yet.
- **`elementFromPoint` is viewport-relative.** A group below the fold answers `null` to every probe
  while its `getBoundingClientRect` arithmetic still looks perfectly healthy, which reads as "no
  element there" rather than "wrong scroll position". Scroll each group into view first.

**Always include a CONTROL row reproducing the pre-fix state.** A fix that measures identical to the
defect is not verified, and here the control is what proved the 4px was the harness: it reproduced
the overlap on demand while every faithful row measured clear.

### 9.7 `pointer-events: none` is not a `touch-44` failure

Four pager arrows answered `div` to a probe 2px outside their boxes, which looks exactly like the
region not existing. `overflow`, `contain` and `clip-path` were all clean; the arrows were
`disabled`, and a disabled button takes `pointer-events: none`, so returning the parent is correct.
Check the element's own state before reaching for a paint-clipping explanation — and note the
asymmetry, because the *other* direction of this is real: `overflow: clip` DOES paint-clip a
`position: fixed` descendant while `getComputedStyle` reports the full viewport (§8 item 10).

### 9.8 A desktop default becomes a phone modal

The lakehouse `/pipelines/dlq` route selected its first row on load so the detail column would not
be empty — correct on a desktop, and below `lg` the same line opened a modal over a list the reader
had not chosen anything from. **Any "select a default" effect belongs to the presentation, not to
the data**: gate it on the pane count (`createTwoPanes()`), the way §6.2's table gates everything
else. A phone's first screen is the list.

### 9.9 A 69-site sweep is a schedule, not a commit

The `icon-sm` pass was six batches with the four gates between them, and the reason is not
tidiness: `git add -A` is banned in this repo, one commit per bug fix is the rule so a fix can be
replayed into the other consoles, and a 35-file commit that turns out to need one class changed is
35 files to re-reason about. Batch by directory, gate each batch, and keep the exemptions in the
same commit as the fixes they sit beside.

### 9.10 The look is signed off; the region is not

Every temptation in this sweep was to fix a 32px control by making it 44 (`icon-sm` → `icon-xl`).
That moves a desktop density nobody asked to change in order to fix a phone problem — the exact
trade `.touch-44` exists to refuse, and the reason it grows a transparent pseudo-element instead.
When a phone floor and a desktop metric disagree, add a region below `sm`; do not resize the box.
