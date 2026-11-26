# `/landing`'s top edge, in two rounds

**Two rounds against the same page, the same reported symptom and the same 16px band, on 2026-08-24 —
and they had different causes in different layers.** What separates them is which side of the envelope
the offender was on:

- **Round one** (`0bd283f`, §1–§9): `/landing` painted the aurora field **twice**, because `.aurora-page`
  on a DIV inside `<body class="aurora">` read the same `--aurora-field` with no `background-color`. That
  is a *background* defect, under the envelope, and it is symmetric by construction — a full-viewport
  background composited twice cannot produce a left/right difference.
- **Round two** (`335e8ed`, §10–§17): with the doubling gone, the device reported the top-**right**
  blending in and the top-**left** still split. The offender was `.aurora-blobs`, which paints as
  **content**, i.e. *above* the envelope, and only its first radial reaches the band — so its tint was
  left-only by construction. The fix fades it in over exactly the envelope's own ramp.

The transferable shape: **the envelope guarantees the outer 16px only against what paints beneath it.**
Round one was a second copy of the thing the envelope owns; round two was something the envelope was
never asked about. An asymmetric symptom is the tell that you are in the second case.

This is a defect write-up, not a migration guide. [`background-migration.md`](background-migration.md)
is the long form for anything structural — §1 for which element paints what, §4 for why the
field-drawing element may not have a `background-color`, §8.1 (W2) for the `--aurora-field` refactor
round one hid behind, §9 for the one-pixel column that proves a canvas colour. The CSS derivation is
in [`design-lite/public/backgrounds/README.md`](../../design-lite/public/backgrounds/README.md) and is
not re-argued here.

---

# Part one · `/landing` painted the aurora field twice

Reported on 2026-08-24, from a real device, against all three deployed consoles at once: everything
was right **except `/landing`, on every one of them** — the background was wrong, at the top. Fixed in
`0bd283f`, and synced byte-for-byte into both consoles in the same commit, because the whole fix is in
`styles/index.css` (`background-migration.md` §2.1).

## 1 · The structural cause: one field, two readers, two paints

`Document.tsx` puts `class="aurora"` on `<body>`. `routes/landing.tsx:195` puts `.aurora-page` on a
DIV **inside** that body. Both rules painted `background-image: var(--aurora-field)`, both
`background-attachment: fixed`, both `background-size: cover`, and — this is the half that made them
stack rather than replace — **neither had a `background-color`**. The field's six lobes end at
`transparent 50%` and its envelope ends at alpha 0, so the div's layers are partly transparent: body's
identical field showed through from underneath and `/landing` composited the whole 8-layer stack
**twice**, while every other route composited it once.

Measured computed values before the fix:

| | `background-image` | `-attachment` | `-size` | `-color` |
|---|---|---|---|---|
| `body.aurora` | 8 gradient layers | `fixed`×8 | `cover`×8 | `rgba(0,0,0,0)` |
| `.aurora-page` div | 8 layers, **same token** | `fixed`×8 | `cover`×8 | `rgba(0,0,0,0)` |
| dark, both | `none` | — | — | `rgb(17,17,17)` |

**The `--aurora-field` refactor is what made this legible, and it is also what hid it.** §8.1 (W2)
collapsed two verbatim copies of a 26-layer value into one token read twice, and proved itself the
right way (§8.9). That proof is sound and the refactor was not the cause: de-duplicating the *value*
was the smaller problem, and solving it left the larger one untouched. **Two rules reading one token
still paint one field twice.**

## 2 · The doubled envelope is nearly invisible, and the arithmetic says why

The prediction going in was that the doubled ENVELOPE would read as a heavier, longer flat band at the
top — the reported symptom. **That was measured and refuted.** Chromium reads **1–2/255** over the top
120px.

The reason is worth stating as a general rule rather than as a surprise. The ramp fades *towards*
`--page-canvas`, and the layer beneath it is already within ~4/255 of that colour — row 40 measured
`#dcebf8` against a canvas of `#d8e8f8` — so a second 0.5-alpha pass moves the result by 0.25·Δ ≈
(1,1,0). **C composited over C returns C.** An envelope drawn twice is nearly invisible *because it is
doing its job*: it exists to make the outer band indistinguishable from the floor, so a second copy of
it has almost nothing to change. Whole-viewport it reached max 7–9/255, mean 1.3; in dark, 0/255,
since dark replaces the stack with a flat fill and never runs the ramp.

So a doubled translucent background does not announce itself as "twice as strong". Do not reason about
one from its alpha; measure it.

## 3 · What WAS doubled — halved, rather — is the glows

`.aurora::before` and `::after` are `z-index: -1`, so they paint **below** body's own background
(§4 gives the painting order: the root's background, then negative-z children, then in-flow
descendants' backgrounds). A second field composited on top of them attenuates them.

Whole-viewport glow contribution, field-with-glows against glows-suppressed. **Per width, because that
is what was measured** — the mean is width-dependent and a single range across both is a flattening:

| route | max | mean, 393 | mean, 1280 |
|---|---|---|---|
| `/` | 6–8 | 0.43–0.90 | 0.40–0.79 |
| `/landing`, before | **3–4** | **0.13–0.36** | **0.13–0.36** |
| `/landing`, after | 6–7 | 0.79–1.16 | 0.79–1.16 |

Same direction in all six light configurations. This is the measurable half of the defect, and it
points the opposite way from the one that was predicted: the page was not *more* banded at the top, it
was *less* alive throughout.

One bookkeeping note, since the numbers are the whole evidence here: **the in-code comment on
`.aurora-page` carries `/`'s figure flattened to `mean 0.66–0.90`, which matches neither width.** The
rows above are the measurement; the comment is not worth a deploy for a digit, so it stands.

## 4 · Why a phone saw what Chromium could not

`in oklab`'s entire benefit is a WebKit banding reduction — derivative-reversal magnitude 1.34 → 0.07,
total variation 8.55 → 1.89 inside the band — while Chromium renders the two byte-identically, since
every difference is dither precision. The upstream README states the consequence directly: **WebKit is
~10× noisier than Chromium at identical CSS**, which is how a band looks clean in a desktop screenshot
and dirty on a phone.

Two stacked ramps are two **independent dither passes** — on the one page that had them. That is why a
report of a wrong top edge was real while the desktop numbers were 2/255. It is the same asymmetry
that makes the whole `in oklab` decision worth having, read from the other end.

**This argument is not measured here** (§9 below).

## 5 · The fix

`.aurora-page` keeps only its layout properties:

```diff
 .aurora-page {
   position: relative;
   min-height: 100dvh;
   width: 100%;
-  background-image: var(--aurora-field);
-  background-attachment: fixed;
-  background-size: cover;
 }
-html.dark .aurora-page { background-color: var(--page-canvas); background-image: none; }
```

and `.aurora-page` was dropped from the `body, .aurora, .aurora-page { transition: … }` selector list.
`--aurora-field` now has exactly one reader.

**Why the second copy existed at all.** `.aurora-page` was the *scrollable variant* of `.aurora`, from
the era when the app shell was a fixed `100dvh` with an inner scroller and the landing page was the one
route that released those heights. Both halves of that reason are gone: every route scrolls the
document now, and `.aurora` itself acquired `background-attachment: fixed` with `background-size:
cover` for the anti-stretch reason §1 gives — i.e. **the two rules had already converged on the
identical viewport-anchored field**, and nobody noticed that convergence had turned a substitute into a
duplicate.

**An opaque `background-color` on the div was NOT the fix, and it is the plausible wrong answer.**
Giving the div the canvas colour would have made its layers replace body's rather than stack over
them, which fixes the double-paint and *deletes both glows* — the pseudos are `z-index: -1` and paint
below body's background, so an opaque fill on the element that draws the field hides them. That is
exactly the tidy-up `background-migration.md` §4 forbids, and §4's own measurement is the evidence: a
one-pixel column holding 21 distinct colours drops to 1 when a same-valued `background-color` is added
to the field-drawing element. Same value, no visible change, glows gone, no gate with an opinion.

## 6 · Two dead rules removed, with evidence

Removing a rule needs proof it was dead, not an argument that it looks redundant:

- **`html.dark .aurora-page`** — dark `/landing` still measures `body { background-image: none;
  background-color: rgb(17,17,17) }`, **one** unique colour down 852 rows, the outer 16 rows `#111111`
  at both edges, and a dark `/landing`-versus-`/` diff of 0/0. `html.dark .aurora` supplies all of it.
  This closes the near miss §1 records — the dark flat fill had to be removed from *both* rules or the
  dark landing page kept the old charcoal field; the fill now has one home.
- **the `transition` list entry** — dead **twice over**. There is nothing left to crossfade, *and* it
  never ran: that div's computed `transition-property` measured `color`. See §8.2 below for why.

## 7 · Result, and the measurement trap that produced a false residual

`/landing`'s background stack is now **byte-identical** to `/`'s: 0/255 max delta in all four themes at
393×852 and 1280×800.

**Record the trap, because the next person will hit it.** A first pass read 1/255 on 17 of 120 rows and
looked like a residual. It is not: **any** full-viewport child of `body` shifts Chromium's
rasterisation of a fixed-attachment background by max 7 / mean 1.08 — reproduced with a bare `div`, a
`position: relative` div and `.aurora-page` alike. Giving `/` the same empty wrapper made the
comparison 0/0. So the correct baseline for "does this route's background match that one's" is a
**DOM-matched pair**, not the two routes as they ship.

**The isolation method decided the numbers and is part of the result.** Readings were taken with page
content removed — `replaceChildren()` on the wrapper, `remove()` on other body children — twice, with
a settle in between. `visibility: hidden` was tried first, inline and as a rule, and left the hero
carousel's dots painted in 2 of 8 cases: a composited animated layer ignores it. That is precisely the
kind of leftover that reads as a background difference. And a naive `y=0` sample on `/landing` is not
the nav but `y=40` is — the nav pill spans top 16 → bottom 80 and returns `#4187f6` at 393 in blue.

## 8 · Two defects found in passing — one of them became round two

Neither was fixed by round one; both were measured while it was. **§8.1 turned out to be the whole of
the remaining symptom and is fixed in `335e8ed`** — it is kept here, unabridged, because it is the
diagnosis that opened part two and because the numbers in it are the "before" the round-two table is
measured against. **§8.2 is still open and untouched.**

### 8.1 `.aurora-blobs` bleeds above the top edge and breaches the envelope's guarantee

`.aurora-blobs` is `inset: -20%` inside a section that starts at y=0, so its box reaches `top: −170` at
393px and `−160` at 1280px, tinting the outer 16px band. Max Δ from the canvas colour is **15/255 at
1280 blue and 20/255 at 1280 dark**, against 0–4 on `/`. Dark is the worst of the eight configurations:
a flat `#111` field with a warm glow across the top-left.

It is **pre-existing rather than collateral** — the `y=0` single-pixel read is byte-for-byte unchanged
in all 8 configurations before and after this fix. But it breaks the rule the envelope exists to
enforce, and `.aurora`'s own comment says why that matters: iOS 26 composites its own variable blur
over the top ~49pt with no CSS property and no `env()` variable exposed, which is what turns "nearly
the canvas colour" into "visible".

The candidate recorded here was `inset: -20%` → `inset: 0 -20% -20%`, keeping the horizontal and bottom
bleed and stopping only the overshoot, held pending the operator's call because `.aurora-blobs` is shared
with the final-CTA section (`landing.tsx:273` and `:490`).

**The call was made, and the candidate turned out to be necessary but not sufficient.** Clipping the
overshoot leaves a blob whose first radial still peaks inside the top band — the box merely stops
starting above the screen — so the shipped fix is a fade, and the `inset` change earns its place for a
different reason than the one guessed here (§12.1). The shared CTA section does get the same fade, and
that was taken deliberately rather than avoided (§16). Everything from the report onward is part two.

### 8.2 `body`'s theme crossfade has never run, on any route

`body` carries `aurora text-text-primary`, and `.text-text-primary { transition: color 0.3s ease }` is
the **shorthand**, at equal specificity and later source order — so it resets `transition-property` and
`body`'s computed value measures `color`. The `background-color, background-image` crossfade the rule
above it asks for is overwritten. This is exactly the trap `CLAUDE.md` records for `TextField`'s
floating label, on the largest surface in the app.

The fix is `transition-[background-color,background-image,color]`, keeping `color` in the list so the
text crossfade is not traded away. It changes every route's theme switch and wants its own pass.

It is a *second* gap rather than a restatement of the one `background-migration.md` §11 already
recorded, and the two compound: that bullet says the ROOT is not in the crossfade, so the body's field
fades while the canvas snaps. This one says `body` is in the list and loses anyway — so nothing fades.
§11's bullet now carries both, with the first stated as conditional on the second.

## 9 · Not verified — and then the device spoke, once

**No WebKit, no iOS, no device** at the time this was written. Everything in part one was measured in
Chromium. The whole of §4 — the argument for why the phone saw a defect that measures 2/255 on a desktop
— rests on the documented dither asymmetry in the upstream README and in `background-migration.md` §11,
**not** on any measurement taken here. The operator's report is the evidence that the symptom was real;
the mechanism is inference.

**That gap was then closed in one direction, and it is worth being precise about which.** After
`0bd283f` deployed, the device reported both halves of a verdict: the top-**right** of `/landing` now
blends into the canvas — round one confirmed, by the only instrument that can confirm it — and the
top-**left** is still visibly split, colour not matching. **That is more information than any local
measurement produced**, and neither half of it was available here: Chromium read the whole band at
1–2/255 before the fix and 0/255 after, so it could not have said the fix worked *or* that anything
remained. A device that reports an ASYMMETRY is also naming the layer (§10).

What is still not verified is the same thing as before: no WebKit run, no dither measurement, no
second device pass. Part two's own status is §17.

---

# Part two · the top-LEFT was still split: the hero blob above the envelope

Fixed in `335e8ed`, same day, and the whole of it is again in `styles/index.css` — so again a
byte-for-byte sync into both consoles (`background-migration.md` §2.1).

## 10 · The second report, and why its shape is the diagnosis

The device, after round one: **the top-right blends in, the top-left is still visibly split, the colour
does not match — make left and right the same.**

Read that as an attribution before measuring anything. Round one's defect was a *background* composited
twice; a full-viewport `background-attachment: fixed` layer stack cannot differ between the two top
corners, because both corners are the same eight layers sampled at mirrored x. So the residual is not a
weaker version of round one. It is something that (a) paints above the envelope's ramp instead of under
it, or (b) is itself left/right asymmetric under the ramp. Those are exactly the two suspects §11 tests.

## 11 · Attribution, and the part worth writing up is the candidate that was RULED OUT

Two suspects: `.aurora-blobs` (content, above the envelope) and the field's own lobe asymmetry (three
lobes on the left edge, one on the right, under the envelope). Both were measured on a **byte-identical
DOM** with the blob suppressed by `display: none` — the isolation method §7 prescribes, so the reading
is not a DOM-shift artefact.

**The field asymmetry is the design, not the defect.** With the blob off:

- the outer 16px is **exactly `--page-canvas` at every sampled x in all eight theme/width
  configurations** (left/right delta 0–1, deviation from canvas 0–1). The envelope does its job;
- below 16px the field *does* carry a left/right delta — LR 2–3 at 32px, 10–11 at 48, 13–15 at 64 — but
  it runs the **wrong way for this report**. Lobe 1 is `--field-1`, which **is** the canvas colour and
  therefore adds nothing; lobes 2 (`50% 9%`) and 3 (`100% 14%`) brighten the centre and the right. The
  field's top band is **right-heavy**;
- and it measures **0 in dark**, the theme where the operator's symptom was worst.

So a suspect that is brightest on the wrong side and absent in the worst theme is not the cause. It was
reported and **not touched** — moving it is §14.

**The cause is `.aurora-blobs`, and two facts about it had never been measured:**

- **only its FIRST radial reaches the band.** That centre lands at 22% × 22% of the viewport; the second
  is at 78% × 64%. So the tint was **left-only by construction** — which is the exact shape of the
  report, and the reason the report's asymmetry was worth trusting over any single-pixel reading;
- **`blob-drift` makes it worse, and nothing had measured the animation at all.** Contribution to the top
  16px was up to 12/20 of 255 at rest (the two dark configurations, where the field is a flat fill and
  the blob is the only thing in the band), and up to **29** at the extreme of the drift,
  `translate3d(4%, -3%, 0) scale(1.08)`. A defect that only fully appears at one end of an 18s
  alternation is a defect a screenshot can miss.

Boxes, for anyone reproducing: `top −170, left −79, 550×1193` at 393px; `top −160, left −256,
1792×1120` at 1280px.

## 12 · The fix: a masked wrapper, and the three parts that are load-bearing

`.aurora-blobs` becomes a **masked wrapper**; the paint, the blur and the drift move to `::before`.
Nothing in it paints a colour — a `background-color` on a field-drawing element would hide the two
`z-index: -1` glows, which is the trap §5 and `background-migration.md` §4 both record.

### 12.1 `inset: -20%` → `inset: 0 -20% -20%`, with both radials re-derived

The point of this is **not** clipping the overshoot, which is what §8.1 guessed. It is that the new box
lets **every mask stop be a plain length**.

With the old box the top of the element sat 20% of the section's height above the screen, so a stop at
"16px below the section's top" had to be written `calc(100%/7 + 16px)` — and `calc()` inside a gradient
stop is the WebKit trap `CLAUDE.md` records, where **a mask WebKit declines to parse drops entirely**
(it cost the phone toolbar its blur strip and shipped as a hard frosted band). A mask that must be
robust on the one engine that cannot be tested here may not be written that way.

The radials are re-expressed so the **rendered geometry is identical at every size**: the box went from
1.4× to 1.2× the containing block's height with its top moved down by 0.2, so

- `40% 40% at 30% 30%` → `40% 46.6667% at 30% 18.3333%`
- `… at 70% 60%` → `… at 70% 53.3333%`

put both centres and both y-radii back where they were. The horizontal insets are untouched, so x needs
no correction. Verified: before-vs-after at y ≥ 64 is **1–3/255**, under the antialiasing floor.

### 12.2 The mask is the envelope's quintic, inverted

Alpha 0 held to 16px, then `0.0161 / 0.1035 / 0.2752 / 0.5 / 0.7248 / 0.8965 / 0.9839 / 1` at
22/28/34/40/46/52/58/64px — **the same nine stops the envelope uses**. So the blob arrives at exactly
the rate the canvas hold releases, and the two are complementary rather than fighting: there is no
first-derivative kink anywhere in the band for WebKit's dither to find, which is the property §4 says
the whole `in oklab` decision exists to protect. The prefixed twin is written **first**, per the sheet's
convention (`CLAUDE.md`: the minifier keeps the last of a duplicate-value pair).

**`mask-repeat: no-repeat` is required.** The default is `repeat`, which tiles the ramp — so the blurred
output above the box would be masked by a tile whose bottom edge is fully opaque, i.e. the defect again
one tile up. It costs nothing visible because the box strictly contains its clipping parent (both call
sites are `overflow-hidden`).

### 12.3 The mask is on the PARENT and the drift on the CHILD

`transform` moves an element's **masked output**, so a mask and `blob-drift` on the same element travel
together: the drift lifts the fade boundary ~85px at 393×852 — clean out of the band the mask was
written for. **That split is the whole reason `::before` exists here**; split, the mask is a fixed window
on a moving blob.

`filter: blur(80px)` goes with the CHILD, for the mirror-image reason: **filters apply before masking**,
so a blur on the masked side smears the fade edge back up into the band.

One consequence to keep in step: the `prefers-reduced-motion` block had to follow the animation to
`.aurora-blobs::before`. A selector left pointing at the parent silently stops nothing.

## 13 · Results

Left/right delta (max channel delta, x=1 against x=w−2), **before → after**, with **(field only)** in
brackets — the blob-suppressed reading from §11, i.e. the floor this fix can reach without moving the
lobes:

| | 16px | 32px | 48px | 64px |
|---|---|---|---|---|
| blue@393 | 6 → 0 (0) | 10 → 4 (3) | 18 → 17 (11) | 22 → 22 (13) |
| blue@1280 | 4 → 1 (1) | 8 → 3 (2) | 17 → 15 (10) | 23 → 23 (15) |
| pink@393 | 1 → 0 (0) | 4 → 3 (3) | 12 → 12 (11) | 16 → 16 (14) |
| pink@1280 | 1 → 0 (0) | 3 → 2 (2) | 11 → 11 (10) | 15 → 15 (13) |
| purple@393 | 3 → 0 (0) | 6 → 4 (3) | 15 → 14 (11) | 19 → 18 (14) |
| purple@1280 | 2 → 1 (1) | 5 → 3 (2) | 13 → 13 (10) | 18 → 18 (14) |
| dark@393 | 8 → 0 (0) | 9 → 1 (0) | 10 → 7 (0) | 12 → 11 (0) |
| dark@1280 | 7 → 0 (0) | 8 → 1 (0) | 9 → 7 (0) | 10 → 10 (0) |

Deviation from the theme canvas over the outer 16px, before → after, in the same row order: **9→0,
15→1, 2→1, 3→0, 5→1, 8→1, 12→0, 20→0** — i.e. the two figures §8.1 opened with (15/255 at 1280 blue,
20/255 at 1280 dark) are now 1 and 0.

Blob contribution to the top 16px: **max 0 / mean 0 in all eight configurations, and 0 at the drift
extreme** (was up to 29).

And on the **live page with all its content** — nav pill, carousel, no isolation — rows 0/8/16 at six x
positions across both edges measured LR 0–1 and canvas deviation 0–1. That reading matters because
every other number here was taken with content removed (§7), and the guarantee is about the shipped
page.

## 14 · What the table does not show, and the one lever left

**At 48 and 64px the residual is the field, not the blob.** The "after" column converges on the
"(field only)" bracket everywhere it is still non-zero: 17 against 11, 23 against 15, 18 against 14. That
delta is the lobe asymmetry §11 ruled out — it is **identical on every route**, since it is `body`'s own
field, so it is not a `/landing` defect at all, and moving it is a look decision for the whole app rather
than a fix. It is deliberately not touched here.

**If the operator still sees a split, the lever is the mask's two lengths, and nothing else.** `0 16px`
and `64px` → e.g. `0 64px` and `160px`: one edit, both declarations, **no geometry change** and no new
mechanism. The cost is dimming the blob's own core, whose brightest point sits at ~22% of viewport
height — so widening the fade past that trades ambient depth for band purity, which is why it is a lever
and not the default.

## 15 · Regression guards

Recorded because "the band is clean" is the easy half; the fix touches an element whose visible job is
elsewhere:

- **round one's route match is intact.** DOM-matched bare `/landing` against bare `/` is still **0/255**,
  whole viewport and top 120px, all eight configurations — the §7 baseline, re-run rather than assumed;
- **the hero below the band is unchanged**: y ≥ 64 at 1–3/255, and 1–2 at the drift extreme;
- **the blobs are still visible.** Whole-viewport contribution is unchanged, means within 0.04 — the
  check that separates "faded in over 64px" from "deleted", which the top-16px numbers alone cannot;
- **`<h1>` box identical**, and the `.aurora-blobs` element count is still 2 — i.e. `::before` added
  paint, not a third instance;
- **a safe-area simulation** (`--safe-top: 59px`) shows a notch gets a **wider** clean band than
  Chromium measures, not narrower: the hero's top and the blob's top both move down to 59 while the
  envelope stays viewport-anchored, so the mask's 16px hold sits inside a region the blob no longer
  reaches at all. The failure direction a phone can introduce here is therefore the safe one.

## 16 · The cost, stated rather than buried

**`.aurora-blobs` is shared with the final CTA section, which gets the same fade** (`landing.tsx:273`
and `:490`). Its panel's top ~48px lightens by ≤13/255, converging to byte-equal by y=64, on a 277–310px
section — e.g. dark@1280 at y=8 went `#252426 #19191c #18181c` → `#17171a #17171a #17171a`, which is the
panel's own glass tone.

Taken deliberately: **"fade the ambient blob in over the first 64px of its clipping box" is one general
rule**, and the alternative is two rules that drift — a modifier for the hero and a bare class for the
CTA, kept in step by nothing. The same argument the rest of this file makes about two rules reading one
token (§1).

**The edit that would undo it, if anyone disagrees**: move the two mask declarations onto a modifier
class and add it at `landing.tsx:273` only. That is the whole scoping change, and it is stated here so
the decision stays reversible rather than archaeological.

## 17 · Round two: not verified

**Still no WebKit, no iOS, no device pass on the fix.** Everything in part two is Chromium, taken with
the isolation method of §7.

The mask was **chosen** to stay inside what is recorded as safe on WebKit — plain lengths, no `calc()` in
a gradient stop (§12.1), one direction, `no-repeat` explicit — and **chosen-to-be-safe is not tested**.
What makes that an acceptable position rather than a gamble is the failure mode: if WebKit drops the
mask, the element reverts to painting its full blurred output over the band, which is **exactly today's
behaviour** — the reported defect, not a new one. There is no configuration in which the mask makes
things worse than round one left them.

The device's verdict on round one (§9) is the model for what would settle this: it named a side, and a
side is a layer.
