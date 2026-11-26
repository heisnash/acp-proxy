# Migrating a page background into another project

This is the companion to [`porting-the-shell.md`](porting-the-shell.md) for one specific change: the
pass that removed the seam where the aurora field met the flat colour at the top and bottom of the
screen, and moved the page's canvas colour onto the value the field's envelope actually holds at
those edges. A second pass, §6, gave that colour ONE name — `--page-canvas` — and is the half most
likely to apply to a project that has never had an aurora at all. A third pass, §8, did the same one
layer down for the FIELD's six lobe colours (`--field-1…6`) and spent them on the one override that
exists today: the WeChat browser gets the grey field below `sm` in light mode. Read §6 and §8 as one
pattern seen twice — a fact the theme store publishes inline needs a CSS-only name before any rule can
move it — because that is the reusable half.

**A fourth event was a DEFECT rather than a pass, and it edited this file in four places.** `/landing`
painted the whole field twice, on all three deployed consoles, because `.aurora-page` read
`--aurora-field` a second time on a DIV inside `<body class="aurora">`; §1's table, §1's
second-reader paragraph, §1's dark-declaration count, §6.3's D5/D6 rows, §8.1's W2 row, §8.9's proof
and §11's line numbers all described that arrangement as the design, and every one of them now says
otherwise. **`--aurora-field` has exactly one reader**, and
[`fix-landing-bg.md`](fix-landing-bg.md) is the write-up: what the doubling actually did (not what it
looks like), why a device saw what Chromium could not, and the DOM-matched baseline any future
route-against-route background comparison needs.

It answers *how do I move a background into another project*. It does **not** re-argue the CSS: the
derivation — why the lobes had to come off the edges, why an envelope is needed as well as the
geometry, why the ramp is quintic, why the zero-alpha end must name a colour rather than the
`transparent` keyword, why `in oklab` is the biggest lever and free — is in
[`../../design-lite/public/backgrounds/README.md`](../../design-lite/public/backgrounds/README.md),
a standalone, no-framework page built to be measured on a phone. Read it once for the reasoning;
read this for the port. The same derivation is in the header comment on `.aurora` in
`src/styles/index.css`, so a reader who only has the stylesheet still has it.

**This document is deliberately theme-agnostic.** Everything below needs exactly two things from the
project: *a canvas colour* (one opaque colour that is the page's floor) and *the field's six stops*
(the colours of the six radial lobes). A project with a single hard-coded canvas colour and no theme
system at all can follow it end to end — where this repo reads a variable, such a project writes a
hex literal and is finished. How this repo supplies those values is an aside, marked as one, in §1.
**§7 is the section for a reader who has none of this repo's files**: the rule that a surface meant to
be indistinguishable from the page must read the page's own colour, the greps that find the sites, and
the browser probe that says whether the defect is present — with §6 as the worked example behind it.

The register is `porting-the-shell.md`'s: three classes of file, only one of which is a `cp`; what a
blind copy over each of the others destroys; the gates as FILES; and the traps that cost a round
each. Where a claim is measured it says what was measured; §11 is the list of things nobody has
checked. If you are here for the *theme* half — a palette of nineteen tokens, `stores/theme.ts`, a
console that has added a theme of its own — that is [`theme-migration.md`](theme-migration.md).

---

## 1. What a "background" is here, and which element paints what

**Three** things paint, in this order, and they are declared in three places:

| what | element | declaration |
| --- | --- | --- |
| **the canvas colour** — the page's floor | the ROOT element, `html` | one opaque `background-color`, reading `--page-canvas` — **one rule, both modes** (§6.3) |
| **the two glows** — drifting, animated | `.aurora::before` / `::after` on `<body>`, both `z-index: -1` | a 45vmax `box-shadow` each, at `opacity: 0.25` |
| **the field** — the envelope, then six lobes | `<body class="aurora">` | `background-image: var(--aurora-field)`, `fixed`-attached (§8.1, W2) — **one declaration, ONE reader** |

Read the table as a paint order, because two of the invariants below are consequences of it.

**`div.aurora-page` is not in that table, and it used to be — that is the fourth row this document
carried until `0bd283f`.** It is the marketing page's layout box (`position: relative`, `min-height:
100dvh`, `width: 100%`) and it paints no background at all. It once read `--aurora-field` a second time,
which is a defect and not a design: see the marketing-page paragraph below and
[`fix-landing-bg.md`](fix-landing-bg.md).

**The canvas colour is on the root because the browser canvas takes the root element's background.**
The canvas is what fills the bands the page does not lay out — beside a notch, beside a home
indicator, and the rubber-band region above the top of a scrolled document. Measured on the deployed
site at 393px before the root painted anything: the canvas came out `#0a0a0f` against a top edge of
`#252425` in dark mode, which is the "black border that flashes when you scroll up" and half of why
the shell looked framed rather than immersive.

So the invariant is an **equality**: the canvas colour must be the pixel the page paints at its own
top edge, and a change to either side has to move the other. What makes that equality structural
rather than sampled is the envelope — it holds the outer 16px of the screen at exactly the canvas
colour, at full alpha, top **and** bottom.

**The field is one value — `--aurora-field`, declared on `:root` — and the layer order inside it is
load-bearing.** An earlier background layer paints ABOVE a later one, so the two envelope layers come
first and the six lobes after:

1. `linear-gradient(in oklab to bottom, …)` — ten stops: the canvas colour at alpha 1 held to 16px,
   then a quintic dissolve to alpha 0 by 64px;
2. the same gradient `to top`, which is what makes the bottom edge work as well as the top;
3. six `radial-gradient(at X% Y%, var(--field-N) 0, transparent 50%)` — vertical positions `9–14%` and
   `86–91%`, i.e. **off** the viewport edges, horizontal positions and all six colours unchanged
   from the version that had the seam. The lobes read `--field-N` rather than a palette stop for the
   reason §8.3 gives; each one still defaults to its stop, so no theme's field moved.

`background-attachment: fixed` anchors those 64px to the VIEWPORT rather than to the document, so
the band stays at the screen's edge at every scroll position — which is the whole point, since it
exists for bands the page does not lay out. It is also what stops a 6000px document stretching six
radial gradients over 6000px and rendering the field as flat colour.

**The marketing page must NOT be a second reader of the field, and for two rounds this document said
the opposite.** `.aurora-page` is on a DIV inside `<body class="aurora">`, so it paints OVER the body's
stack rather than inheriting it — and its layers are partly transparent, since the lobes end at
`transparent 50%` and the envelope at alpha 0. So a second reader does not *replace* body's field, it
**stacks on it**: `/landing` composited the whole field twice while every other route composited it
once. Reported from a device against all three consoles, fixed in `0bd283f`, written up in
[`fix-landing-bg.md`](fix-landing-bg.md) — including the two results that make it worth reading rather
than summarising here, namely that the doubled ENVELOPE measures 1–2/255 (an envelope drawn twice is
nearly invisible *because* it is doing its job) while what it measurably halved is the two `z-index:
-1` glows the second field covered.

Two things from that history a porting reader still needs. **A second copy existed for a reason that
expired**: `.aurora-page` was the scrollable variant of `.aurora` from the era when the shell was a
fixed `100dvh` with an inner scroller, and both halves of that reason are gone — every route scrolls
the document, and `.aurora` acquired `fixed`/`cover` for the anti-stretch reason above, so the two
rules had silently converged on the identical viewport-anchored field. **And two readers were a near
miss before they were a defect**: the dark flat fill had to be removed from *both* rules or the dark
landing page kept the old aurora, which is the trap the next paragraph counts. There is one home for
each of those facts now.

The transferable rule: **`--aurora-field` has exactly one reader, and a second element wanting "the
page's background" wants to let body's show through, not to draw its own.** If a page genuinely needs
an opaque fill of the page's colour, that is `--page-canvas` (§6, §7) — and read §4 first, because on
the element that draws the field an opaque fill deletes both glows.

**If one of your modes turns the field off, that is one declaration per READER of the field, and the
count is the trap.** In this template `html.dark` is flat `#111111`, and the charcoal six-lobe stack it
replaced had been written twice — so removing it once left half the app on the old backdrop. **That
count is two here now, and it was three until `0bd283f`**, which is the cheapest argument for one
reader there is: a mode that turns the field off has to be told once per element that draws it. The
two, plus a third rule that is new rather than edited:

1. `html.dark` — the mode's canvas colour, and **not a `background-color`**: it declares
   `--page-canvas`, and the root's single rule beside the light block paints both modes through that
   token. §6.3 is why the dark `background-color` was deleted rather than repointed;
2. `html.dark .aurora` — `background-color: var(--page-canvas)` **plus** `background-image: none`. The
   *pair*, not the `background` shorthand, because it has to override both halves of `.aurora`'s
   shorthand;
3. `html.dark .aurora::before, …::after { content: none; box-shadow: none; animation: none; }`.
   `content: none` rather than `opacity: 0` — an animated 45vmax box-shadow nobody can see is still a
   compositing cost on every frame — and the other two so a probe of the pseudo reads `none` instead
   of a value on a box that was never generated. Verified in dark at 393px: `content` is `none` and
   `box-shadow` is `none` on `body::before`, while under the blue palette the same pseudo reports
   `""` and a live `rgb(147, 197, 253) 0px 0px 383.4px 383.4px`.

There was a fourth, `html.dark .aurora-page`, and it is **gone rather than missing**: with the div
painting no background there is nothing for dark to switch off, and `html.dark .aurora` supplies the
whole flat page. Proved dead before it was deleted — dark `/landing` still measures `background-image:
none` and `background-color: rgb(17,17,17)` on `body`, one unique colour down 852 rows, outer 16 rows
`#111111` at both edges, and a dark `/landing`-versus-`/` diff of 0/0 (`fix-landing-bg.md` §6). A
project whose marketing page still has a second reader needs the fourth rule; the better fix is to stop
having the second reader.

> **Aside — how this repo happens to supply the colours.** The canvas colour is
> `var(--page-canvas, #d8e8f8)` — one token, declared by CSS rules only, resolving *through*
> `--aurora-gradient-1` in the light palettes and to a literal in dark (§6.3) — and the field's stops
> are `--aurora-gradient-1…6`, written to
> the root by `src/stores/theme.ts`, one set per palette; the stylesheet also restates one palette's
> six values as static CSS in its `:theme` block, as the no-flash default for the window before the
> store runs. **None of that is required by anything below.** A project with one background colour
> writes it as a literal in the root rule and in the ramp's ten `rgb(from …)` stops, drops the store,
> and every rule in this document still holds — except §5's `theme-color` sync, which is this repo's
> and is called out there. The one thing the mechanism must guarantee is that the value the ramp
> fades from is the same value the root paints — which is exactly what the token makes structural;
> §6 is what it cost here while it was not, and the fix that closed it.

---

## 2. Three classes of file, and only one of them is a `cp`

| set | file | how to move it |
| --- | --- | --- |
| **verbatim** | `src/styles/index.css` | `cp`, then prove it with the loop in §10 |
| **hand-edited: two literals and one statement** | `src/Document.tsx` | edit; **never** `cp`. See §2.2, and §8.1 (W4) for the statement |
| **the project's own** | its `routes/`, its `components/` | grep. See §3 |

The first two rows are the whole difficulty. The stylesheet is a `cp` and therefore free. The other
two are reached by hand, neither is in the `cmp` loop's scan set, and **no gate in this repo can see
any of the failures** — every one of them is a wrong COLOUR, and a wrong colour compiles, bundles,
minifies and ships green. §9 is the measurement that replaces the gate.

### 2.1 `styles/index.css` — the `cp` is the complete and correct action

`styles/index.css` is on `CLAUDE.md` §The consoles' verbatim list and deliberately **not** on its
exemption table: unlike `ui/index.ts` or `ui/Logo.tsx`, no app appends to it and no app is meant to.
Measured before this change, against the template's committed copy, both `prototype/idaas` and
`prototype/lakehouse` were `cmp`-clean. So the entire CSS half of this migration is one command per
app, and if the diff afterwards is anything other than "the template's file", something else has
gone wrong and the loop in §10 will say what.

That includes the `:theme` defaults block near the top of the sheet, which is the one place in the
stylesheet where a palette value appears as a literal. It is inside the `cp`; there is nothing to do
to it. Mentioned only because a reader hunting for stale colours will find it and wonder.

### 2.2 `Document.tsx` — two literals, and this is the trap that costs the round

**Do not `cp` this file.** The three apps' copies differ by exactly one line — the `<title>`, at line
200 as of §8 — verified. That is what makes the edit transplant mechanically and also what makes a `cp`
so tempting: it will look right in every diff and quietly rename the app.

Two literals move, both colours, both in this file only — and §8 added a third hand edit to the same
`THEME_BOOT` string, the `wechat` class (§8.1, W4), which is not a colour and fails differently:

| where | was | is |
| --- | --- | --- |
| `THEME_BOOT`, the pre-paint script | `d?'#262629':'#e7f3f9'` | `d?'#111111':'#d8e8f8'` |
| `<meta name="theme-color">`, the static attribute | `#e7f3f9` | `#d8e8f8` |

**The dark half of that pair has moved twice, which is the point of the row rather than a footnote**:
`#262629` was the charcoal aurora's top edge, `#161618` was the first flat dark page, `#111111` is the
current one (§6.4, site C5). It is the one value in this migration that no CSS token can reach, so it
gets hand-edited every time the canvas moves.

Everything about this file conspires to let a port forget it:

- **it is not in the `cmp` loop.** That loop scans `lib`, `components/ui` and `styles`.
  `Document.tsx` is at the root of `src/`, so the loop goes green over an app still shipping
  `#262629`;
- **it is not on `CLAUDE.md`'s exemption table** either, so the reader who checks the table for
  "files that may legitimately differ" learns nothing about it;
- **`check-css` never opens it.** That gate reads `dist/client/assets/*.css`; these literals are in
  `dist/client/index.html`;
- **the failure is not a failure.** Both literals feed `<meta name="theme-color">` and nothing else
  — **they do not paint the page, the stylesheet does** — so what a stale pair produces is a browser
  chrome tint that disagrees with the page for the window between the first paint and the moment the
  bundle's theme effect runs and corrects it by reading the root (§5). Worst in dark, where the gap
  measured `rgb(38,38,41)` against `rgb(22,22,24)` when the pair was `#262629` against `#161618`, and
  is wider now that the page is `#111111`. On iOS that
  window is the status bar, which is exactly the band this whole change exists to make invisible.

Verified in the shipped `dist/client/index.html`: both literals are prerendered into the served
markup, so they are what a cold load gets before any script runs, and the boot script's pair is what
it gets before the bundle exists.

The honest summary is that `Document.tsx` needs a grep and not a diff. After changing `--page-canvas`
on either side in the stylesheet, in any app, grep this file for both old literals and for
`theme-color`. The in-file comment now says so at both sites — and grep it for `wechat` as well, since
that string's counterpart is a selector in another file and nothing links the two (§8.2).

---

## 3. The call sites a `cp` cannot reach

The canvas colour gets named in `routes/` too, and always for the same reason: **a pushed sub-page
pinned to `top-0` has to match the pixel behind it**, and a full-screen panel has to be opaque in a
colour that is not a shade pinned to one palette. When the canvas colour changes which token it
reads, those move with it. In the template that is two sites:

```
src/routes/cards.tsx     the companion sub-page's own fill; its sticky header row
```

**It was FOUR, in two files, and that is why the tables below carry rows for a route that is gone.**
A second page on the same archetype — `/columns`, since removed — had the same pair, unprefixed where
this one's is gated. Everything measured on it is kept as history and labelled; the surviving pair is
`/cards`'. The grep, not a count out of this file, is the locator.

The grep, run per app, in **both** spellings — the token these sites read is `--page-canvas` now, and
an app that has not taken §6 yet still names an `--aurora-gradient-*` stop:

```bash
grep -rn 'page-canvas\|aurora-gradient' <app>/src --include='*.tsx'
```

A hit on `aurora-gradient` from a `routes/` file is not a stale spelling to modernise, it is §6's
defect still live in that app.

Two things about the output. **Each hit is two literals, not one**: the sites are written
`bg-[var(--page-canvas,#d8e8f8)]`, so the Tailwind arbitrary value carries a hard-coded
fallback that has to move as well — and a fallback is exactly the kind of thing that gets left
behind, because it only shows up in the window before the store has written the variable. And the
grep's own hits include the surrounding comments, which is a feature: the comment at each site is
what tells the next reader why the token was named there at all.

Measured on the consoles before §6 landed: `prototype/idaas` had **no** call sites, and
`prototype/lakehouse` had **one** — `src/routes/explore/[[tab]].tsx`, a `-z-10` full-screen backdrop
behind its row-detail panel below `md`, whose own comment said it uses the token "because it is what
`html` itself is painted with". That is the exact sentence that stops being true when the token
changes role, which is why the grep is the step and not the count.

> **A number in this section is a snapshot.** An app can be mid-port while you measure — see the
> warning in §10 — and it is free to add a fifth site tomorrow. Run the grep.

---

## 4. Invariant: the element that draws the field has no `background-color`

The floor lives on the root. `.aurora` declares `background-image` and nothing else, so body paints no
colour of its own. Verified in the browser at 393px: `getComputedStyle(body).backgroundColor` is
`rgba(0, 0, 0, 0)` in all three light themes.

**That used to be true by CONSTRUCTION and is now true by OMISSION, which is a real weakening of this
invariant.** The rule was a `background` shorthand, and a shorthand resets `background-color` to
`transparent` — so the absence was declared. §8's `--aurora-field` refactor made it
`background-image: var(--aurora-field)`, which leaves `background-color` at its initial value instead
of resetting it, and the initial value happens to be `transparent`. The pixel is identical (§8.9) and
the guarantee is not: a later edit adding a colour to `body` or `.aurora` no longer has a shorthand
standing in its way, only this section. The trade was taken deliberately — one declaration beats two
copies of a 26-layer value that drift (§1) — and note that the *other* half of its original
justification has since been withdrawn: it was argued as "one declaration read **twice**", and reading
it twice turned out to be the defect `fix-landing-bg.md` describes. The token earns its keep by making
26 layers legible in one place, not by having two readers. **This absence is now enforced by nothing but
the paragraph below**, and there is a second reason to hold it that §8's refactor did not have:
`.aurora-page` is `background-color`-free too, and for a sharper reason (`fix-landing-bg.md` §5) — an
opaque fill there would hide the glows rather than double-count them.

Giving it one looks like an obvious tidy-up ("the floor should be on the element that draws the
field") and it **deletes both drifting glows**. The mechanism is the root stacking context's painting
order: the root element's background, then negative-`z-index` children, then in-flow non-positioned
descendants' backgrounds. `.aurora::before` and `.aurora::after` are `z-index: -1` and body is not a
stacking context, so the glows land in the middle step — above the root's floor, below body's own
background. The gradients above them are translucent, so the glows show through; an opaque colour
there is not.

Measured, because the derivation is the kind that is convincing and wrong half the time. With the
body gradients suppressed so only the floor and the glows paint, a one-pixel column down the trailing
edge holds **21 distinct colours**. Add `background-color` to body at the same value as the floor —
*same value*, so nothing should change — and the same column holds **1**. The glows are gone, the
page still looks approximately right, and no gate has an opinion.

### Why `design-lite/public/backgrounds/` says the opposite, and is also right

That README's second rule is "paint on `<body>`, and let `html` paint nothing", and its floor is a
`background-color` on the same element as the gradients — i.e. both halves of what §4 and §5 here
forbid. Both are correct, and the difference is not taste:

| | `design-lite/public/backgrounds/` | the `design` template |
| --- | --- | --- |
| who paints the floor | `body`, which **propagates** to the canvas because `html` has no background | `html` directly |
| glow pseudos | none | two, at `z-index: -1` |
| `theme-color` sync | none — the page has no store | the store reads the colour back off the root |

A propagated body background is painted *in the root's slot*, so a negative-z element would sit
**over** it — the README says so itself. That is harmless on a page with nothing at negative z, and
it is the wrong half to lift into an app that has two animated glows there. In the other direction,
declaring a background on `html` stops the propagation, which is the thing the README warns costs you
the overscroll strip — and the template pays for that by making the root's own colour the floor, so
there is nothing left to propagate.

**Lifting the wrong half gets you an invisible field (the glows hidden under an opaque body) or a
frozen status bar (§5).** Take the ramp, the stop table, the lobe positions and the three ramp details
from that README. Take the *ownership* — which element paints what — from this file.

---

## 5. Invariant: the root must keep painting a colour, in every mode

This repo keeps `<meta name="theme-color">` in step with the page by **reading the colour back off
the root** rather than restating it:

```ts
const canvas = getComputedStyle(root).backgroundColor;
if (canvas && canvas !== 'rgba(0, 0, 0, 0)') meta.setAttribute('content', canvas);
```

That is deliberate — one declaration of the canvas colour, in CSS, and no literal in the caller to
drift from it — and it means the sync follows the stylesheet for free, including across a theme
change and including a `var()`. Verified at 393px, each equal to the root's computed background:
`rgb(216, 232, 248)`, `rgb(251, 213, 228)`, `rgb(228, 216, 248)` and — when dark's literal was
`#161618` — `rgb(22, 22, 24)`; dark's root measures `rgb(17, 17, 17)` since §6.

It also means the sync **dies silently the moment the root stops painting**. Move the flat dark fill
onto `body` or `.aurora` and leave the root transparent — a plausible edit, and the shape
`design-lite` uses — and the guard sees `rgba(0, 0, 0, 0)`, does nothing, and the status bar keeps
whatever the boot script in `Document.tsx` set for the rest of the session. No error, no warning, and
the symptom (a browser chrome tint one mode behind) gets reported as a theme bug rather than as a
background bug.

So **every** mode needs a colour on the root. **§6 did not weaken that, it strengthened it**, and the
distinction is the thing to carry away: there is no longer a per-mode `background-color` on the root
at all — one rule paints it in both modes, through `--page-canvas`. Deleting the dark
`background-color` is safe *only because* the light rule paints both modes; the two facts are the same
fact, and reversing either one alone is the edit to refuse. It also moves the failure one step back,
to the token. Two shapes of that, and they are not the same:

- **the token is undeclared** — a mode nobody gave one, or a rename that missed a block. Then
  `var(--page-canvas, #d8e8f8)` takes its fallback, the root paints the light blue, and you get a
  visibly wrong page rather than a dead one. That fallback is why it is written at the root and not
  only at the call sites;
- **the token is declared and its value is invalid** — it names a variable that does not resolve. A
  custom property is substituted at computed-value time, the `var()` fallback does **not** rescue
  this case, and the whole declaration is thrown out: `background-color` falls back to its initial
  value, `transparent`. The root stops painting, the canvas reverts to the browser's own colour, and
  the `theme-color` sync above dies silently in exactly the way this section describes.

So the invariant now reads: **every mode declares the token, to a colour that resolves, and the
root's one rule reads it.**

A project with one background colour and no modes satisfies this with one declaration
and can stop reading here; a project with no `theme-color` sync at all is free to paint the floor
`design-lite`'s way instead, and should then take that README's ownership rules whole rather than
mixing the two.

---

## 6. `--page-canvas`: the defect the palette caused, and the fix that landed

**This section used to describe a finding and a proposed token. The fix is in the tree now.** Read
the diagnosis before the tables: a reader who does not understand *why no palette token was correct
in dark* will re-introduce this by naming a stop again.

### 6.1 The diagnosis

`stores/theme.ts` writes the active palette's nineteen variables **inline onto `<html>`**, and an
inline custom property outranks every stylesheet rule. `dark` is a palette like the other four, so it
still publishes `--aurora-gradient-1…6` — the *retired charcoal field's* stops — while the page it
paints is a flat literal with no field at all. Measured in dark at 393px: `--aurora-gradient-1`
resolved to `rgb(44, 41, 38)` while the root painted the literal.

So the stale tokens were not merely stale, they were **live and they beat the stylesheet**. Four route
fills named stop 1 *only* in order to obtain the page's own colour, so all four were wrong in dark: a
warm charcoal surface over a neutral page, in the one mode where such a surface has to be invisible.
There was no correct token to choose, which is why the fix is a new one rather than a different stop.

The general form of the rule is in §7, which is the part another project can use.

### 6.2 Proof it is fixed

Before → after, both read in the same synchronous `evaluate`, Chromium at 393×852 unless the row says
otherwise. The last column is the root's own colour after the change — the point of the table is that
the surface and the root now agree, and the dark canvas itself moved from `#161618` to `#111111` in
the same pass (§6.3, D3):

| page / width | element | before | after | `html`, after |
| --- | --- | --- | --- | --- |
| ~~`/columns`~~ dark 393, companion open | pushed panel `ASIDE` 393×852 | `rgb(44,41,38)` | **`rgb(17,17,17)`** | `rgb(17,17,17)` |
| ~~`/columns`~~ dark 393 | sticky header 393×122 | `rgb(44,41,38)` | **`rgb(17,17,17)`** | `rgb(17,17,17)` |
| `/cards` dark **768**, companion open | sheet `ASIDE` 448×852 | `rgb(44,41,38)` | **`rgb(17,17,17)`** | `rgb(17,17,17)` |
| `/cards` dark **768** | sticky header 448×122 | `rgb(44,41,38)` | **`rgb(17,17,17)`** | `rgb(17,17,17)` |

The struck rows were taken on `/columns`, which has since been removed from the template; they are
kept because the reproduction argument below is the reason this section exists, and it needs both
halves to make sense.

**Read the width column, because it is half the reproduction.** `/cards`' two sites are `md:`-gated,
so at 393px they paint **nothing at all** — `rgba(0, 0, 0, 0)` before and after, in every theme — and
that shape of the defect lives at `md`–`lg` only. The removed page's panel fill was unprefixed and its
header `max-lg:`, which is why IT was the screen that showed this at 393. A phone-width sweep alone
would have found half the sites and reported the other half as clean.

**With that page gone, the template no longer has a route that shows this defect at 393px at all** —
so a sweep of the phone width now returns clean on a tree that still has the defect wherever a `md:`
gate hides it. That is not a fix, it is the audit losing its easiest witness: sweep the widths the
surfaces are gated to, which is what §7's step 6 already says and what this pair is the reason for.

### 6.3 The declaration set — five declarations and forty ramp stops as MADE, four and twenty today, ALL in the shared stylesheet

This is the single most useful fact for deciding what work you actually have: every declaration is
inside `src/styles/index.css`, which is on `CLAUDE.md` §The consoles' verbatim list. **Both consoles
therefore get the whole set from the `cp` in §2.1, with no hand edit.**

| # | file:line | before | after |
| --- | --- | --- | --- |
| D1 | `src/styles/index.css:299` — a new `:root` block, immediately above the `html` rule | *(did not exist)* | `--page-canvas: var(--aurora-gradient-1, #d8e8f8);` |
| D2 | `src/styles/index.css:304`, in `html { }` | `background-color: var(--aurora-gradient-1, #d8e8f8);` | `background-color: var(--page-canvas, #d8e8f8);` |
| D3 | `src/styles/index.css:592`, in `html.dark { }` | `background-color: #161618;` | `--page-canvas: #111111;` — the `background-color` is **deleted, not repointed** |
| D4 | `src/styles/index.css:676`, `html.dark .aurora` | `background-color: #161618;` | `background-color: var(--page-canvas);` |
| D5 | `src/styles/index.css:3716`, `html.dark .aurora-page` | `background-color: #161618;` | `background-color: var(--page-canvas);` — **and the whole rule is DELETED since**, see §1 and `fix-landing-bg.md` §6. Nothing to do in a tree whose `.aurora-page` paints nothing |
| D6 | `src/styles/index.css:3559–3579` (`.aurora`) and `3678–3698` (`.aurora-page`) — the envelope's 40 stops, **20 since §8 and 20 today**: one declaration on `--aurora-field`, not two | `rgb(from var(--aurora-gradient-1) r g b / <a>)` | `rgb(from var(--page-canvas) r g b / <a>)` |

**The table is the record of the §6 pass as it was made, and two of its rows have moved since.** D5's
rule no longer exists and D6 is one declaration rather than two, both because `.aurora-page` stopped
painting (§1). So the set to make **today** is D1–D4 plus D6 — four declarations and twenty ramp stops,
against the five and forty this pass originally made. §11 carries the current line numbers.

**D3 is the one that reads as a mistake and is not.** Deleting the dark root's `background-color`
is correct because D2 already paints the root in *both* modes — what differs between light and dark
is the token, not the rule. Adding one back reinstates the second spelling the token exists to
remove. §5's invariant covers what that costs if the token is ever left unset.

Two properties of the set are load-bearing:

- **`--page-canvas` must be set by CSS rules ONLY.** An inline write from JS outranks every
  stylesheet rule, so a theme store that started writing this token would reinstate the original bug
  exactly — `html.dark`'s value would lose to whatever the store put on the root. Rules-only is what
  lets `html.dark` win in dark while `:root`'s `var(--aurora-gradient-1)` still picks up whichever
  light palette the store wrote. §8.3 restates this over all three CSS-only names, which is the form
  to quote now that there are three.
- **Rule ORDER is not load-bearing.** D1 references `--aurora-gradient-1` wherever Tailwind's
  `@theme` emits it, and `html.dark` (specificity 0,1,1) beats `:root` (0,1,0) for the token, so
  neither block has to be placed relative to the other.

**The envelope (D6) had to move with it, and it cost nothing.** The envelope's whole job is to hold
the canvas colour at the two edges, so naming the *same declaration the root paints* makes §1's
equality structural rather than a comment. In light, `--page-canvas` resolves *through* stop 1 and
renders byte-identically — measured 32/32 flat-band pixels exact, zero deviation, all four themes; in
dark the flat fill replaces the whole stack, so the ramp never runs.

### 6.4 The call sites — five as MADE, three today, and NONE of them is in the shared layer

Each app makes these edits itself. The third column is the one to read: every site names the token
*only* to obtain the page's own colour, never for the colour's own sake.

| # | file:line | what the site is trying to express | before | after |
| --- | --- | --- | --- | --- |
| ~~C1~~ | ~~`src/routes/columns.tsx:667`~~ | "I am a full-screen pushed sub-page; my fill must be indistinguishable from the page it covers" | `bg-[var(--aurora-gradient-1,#d8e8f8)]` | `bg-[var(--page-canvas,#d8e8f8)]` |
| ~~C2~~ | ~~`src/routes/columns.tsx:754`~~ | "I am a sticky header that prose scrolls *under*, so I hide what passes behind me by painting the page's own colour" | `max-lg:bg-[…]` | `max-lg:bg-[var(--page-canvas,#d8e8f8)]` |
| C3 | `src/routes/cards.tsx:1146` | as C1, but only in the band where the panel is a sheet over a still-visible page (`md:`) | `md:bg-[…]` | `md:bg-[var(--page-canvas,#d8e8f8)]` |
| C4 | `src/routes/cards.tsx:1271` | as C2, gated to the sheet form (`md:max-lg:`) | `md:max-lg:bg-[…]` | `md:max-lg:bg-[var(--page-canvas,#d8e8f8)]` |

**C1 and C2 are struck because their file has been DELETED** — `/columns` was a second page on the
same archetype and the template now has one. Their rows stay for two reasons: C3 and C4 are described
as "as C1" and "as C2", so removing them would strip the description off the two live sites; and a
console that has not taken this migration yet may still have the pair under its own route name, in
which case C1's unprefixed form is the one to look for. The numbering does not renumber — a
cross-reference to C4 elsewhere in this file has to keep meaning C4.
| C5 | `src/Document.tsx:63`, `THEME_BOOT` | "tint the browser's own chrome to the colour the page paints behind it, before any stylesheet variable or bundle exists" — a *string* the CSS cannot reach | `d?'#161618':'#d8e8f8'` | `d?'#111111':'#d8e8f8'` |

C1–C4 keep their hard-coded fallback, for the reason §3 gives, and C5 is §2.2's trap with a new
value: it cannot read the token because no stylesheet exists yet, so it is hand-edited every time the
canvas moves and nothing type-checks or gates it.

---

## 7. Porting the same fix into a tree that is not this one

Everything in §6 is specific to this repo's file names. This section is the transferable half: the
rule, the three greps that find the class of site, and the probe that says whether you have the defect
at all. It needs no knowledge of this codebase.

**The rule.** Any surface meant to be **indistinguishable from the page** — a sticky bar prose
scrolls under, a full-screen pushed panel, a slide-over, a sheet, a scroll-edge backdrop — must read
*the page's own colour*: one declaration that the root's `background-color` also reads, rather than a
palette entry that happens to equal it today. The moment a mode paints a flat literal while the
palette still publishes tokens describing a background that mode has retired, **no palette token is
correct in that mode** — and if those tokens are written *inline* on the root by a theme store, they
are not merely stale, they are live and they beat the stylesheet.

**Where this repo's copy of the fix lives**, if you want to diff against a worked example:
`src/styles/index.css:299, 304, 592, 676, 3559–3579, 3678–3698, 3716` (all in one file, shared
verbatim between apps) plus `src/routes/cards.tsx:1146, 1271` and
`src/Document.tsx:63` (each app's own). §6.3 and §6.4 say what each one is; the stylesheet's and
`Document.tsx`'s numbers have since drifted and §11 says where to.

**Finding the class of site.** Run these over component/route source, **not** over the stylesheet
that owns the page — the stylesheet is *supposed* to name palette tokens:

```bash
grep -rnoE "bg-\[var\(--[a-z0-9-]+" src --include='*.tsx' --include='*.jsx' --include='*.vue' | sort -u
grep -rnoE "background(-color)?: *var\(--[a-z0-9-]+" src --include='*.ts*' --include='*.js*' | sort -u
grep -rn "theme-color" src
```

**Any hit whose variable is a *palette* name rather than a *page-colour* name is a candidate.** On
this tree after the fix the first grep returns exactly the four repointed sites and nothing else;
before it, the same four naming a gradient stop. The second returns nothing here (these sites are
Tailwind arbitrary values, and the sheet is excluded by the `--include`), and is there for a tree
that writes its fills in CSS-in-JS or in a `<style>` block. The third finds C5's class.

**Two signatures, and they are different failures.** C1–C4's is an opaque fill on a sticky bar,
slide-over, sheet, pushed screen or scroll-edge backdrop that names a palette or gradient variable —
it names the variable only to obtain the page's colour. **C5's deserves its own sentence**: a
pre-paint inline script, or an SSR'd `theme-color`, carrying the canvas colour as a hardcoded string.
It cannot read the token (no stylesheet exists when it runs), so it must be hand-edited every time
the canvas moves, and nothing type-checks or gates it.

**Deciding whether you have the defect at all.** Switch to the mode where the decorative background
is OFF, open the screen that shows the surface, and compare every opaque fill against the root's:

```js
const root = getComputedStyle(document.documentElement).backgroundColor;
[...document.querySelectorAll('body *')]
  .map((el) => ({ el, c: getComputedStyle(el).backgroundColor }))
  .filter(({ el, c }) => /^rgb\(/.test(c) && c !== root && el.getBoundingClientRect().width > 200)
  .map(({ el, c }) => ({ cls: el.className.slice(0, 70), colour: c,
    size: Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height) }));
```

`/^rgb\(/` is the opacity test: an `rgba()` is a translucent card and belongs on the page, an `rgb()`
is something claiming to BE the page. Run in dark at 393px with the companion open, on the page whose
pair was unprefixed — `/columns`, since removed — it returned **two hits** with the old declaration
re-applied and **zero** after the fix. On the surviving page that width returns zero either way,
because its pair is gated; the equivalent run there is at 768. Two properties
make it a good detector — it needs no knowledge of which token was wrong, and **it is silent when the
decorative background is on**, which is exactly why this defect survived every light-theme
screenshot. Sweep the widths the surfaces are gated to as well as 393 (§6.2).

---

## 8. The WeChat override: `--field-*`, the same pattern one layer down

**Read §6 and §7 before this section, which is short because it is their rule happening a second
time.** §6's wall was that `stores/theme.ts` writes the palette **inline on `<html>`**, so no
stylesheet rule can move a palette value however specific it is, and the answer was to give the fact a
CSS-only name — `--page-canvas` — and have the page read that instead. This is the same wall one layer
down: a media query had to move the field's six **lobe** colours, and `--aurora-gradient-1…6` are
inline for exactly the same reason. `--field-1…6` is the CSS-only name the lobes read through. If you
have understood §6 you have understood this; what is below is the file list, the coupling no gate
holds, and the artifact spellings.

**The requirement.** Below Tailwind's `sm` (640px), when the SYSTEM is in light mode, and the page is
inside the **WeChat in-app browser**, the background becomes the grey field proved out in
[`../../design-lite/public/backgrounds/`](../../design-lite/public/backgrounds/README.md). Every other
token — text, accent, glass, every `--color-*` — keeps following the reader's chosen theme, because
this is a background override and not a fifth theme. In any other browser at that width the background
follows the theme as before, and `dark` stays a flat `#111111` with no field, in every browser at every
width. The grey's own derivation — why the six stops are a hue *ring* at about a quarter of the usual
chroma, since `#ededed` is a pure neutral with no base hue to fan around — is in that folder's README
and in the header comment on the rule itself, and is not repeated here.

### 8.1 Three declarations and one statement

| # | file | what |
| --- | --- | --- |
| W1 | `src/styles/index.css`, `:root`, beside `--page-canvas` | `--field-1…6`, each defaulting to `var(--aurora-gradient-N)` — so every theme keeps painting exactly what it painted before |
| W2 | `src/styles/index.css`, a `:root` block above `.aurora` | `--aurora-field`: the 20-stop envelope (still reading `--page-canvas`) plus the six lobes, now reading `--field-N`. **`.aurora` becomes `background-image: var(--aurora-field)`** — one declaration, one reader — replacing two verbatim copies of a 26-layer value. At the time `.aurora-page` became the second reader of it; that was the defect this refactor hid rather than caused, and it paints nothing now (§1, `fix-landing-bg.md`) |
| W3 | `src/styles/index.css`, immediately after `html { background-color: … }` | the override: `@media (max-width: 639.98px) and (prefers-color-scheme: light) { html.wechat:not(.dark) { … } }` — seven custom properties, plus the glow kill of §8.6 |
| W4 | `src/Document.tsx`, inside `THEME_BOOT`, immediately after `classList.toggle('dark',!!d);` | one statement: `if(/micromessenger/i.test(navigator.userAgent))document.documentElement.classList.add('wechat');` |

**W1–W3 are inside the `cp` of §2.1, so a console gets the entire CSS side for free.** W4 is the only
hand edit, and it is in the one file §2.2 says never to `cp`. That makes this migration's shape
identical to §6's — everything in the shared sheet, one literal-ish edit per app that no gate opens —
and §8.8 is the per-console list.

### 8.2 Why a class, and the coupling that nothing checks

`navigator.userAgent` is unreachable from CSS. This is therefore the one background decision in this
document that **cannot** be a media query, and the class has to be applied by script.

It goes in the pre-paint `THEME_BOOT` and not in the bundle, because a class added after the bundle
runs shows one frame of the themed field and then swaps — the same defect class the comments in that
file already record for the `dark` toggle beside it. The regex is case-insensitive on purpose: the UA
token's case has changed across WeChat versions (`MicroMessenger`, `micromessenger`). And it is
`classList.add`, not a `toggle` with a condition, because nothing ever removes this class — the
browser cannot change under a document.

**The coupling between the string `wechat` in `Document.tsx` and the `html.wechat` selector in the
stylesheet is held by nothing but a grep.** Not the `cmp` loop of §10, which scans `lib`,
`components/ui` and `styles` while `Document.tsx` sits at the root of `src/`; not `check-css`, which
reads `dist/client/assets/*.css` and never opens the markup; not `check-locales`; not `tsc`, to which
both sides are opaque strings. Rename either half and the feature does not fail — it vanishes, in one
browser, at one width, in one mode, i.e. in the exact configuration nobody working on this repo is
looking at. Grep for `wechat` across `src/` and expect hits on **both** sides before believing a port.

### 8.3 The rules-only rule now covers three names

§6.3 required `--page-canvas` to be set by CSS rules only. `--field-*` and `--aurora-field` inherit
that constraint for the same mechanical reason, and it is worth stating once over all three:

> **`--page-canvas`, `--field-1…6` and `--aurora-field` are set by CSS RULES ONLY.**

The day `stores/theme.ts` starts writing any of them inline, the override dies — an inline custom
property beats `html.wechat:not(.dark)` no matter how specific the selector is — and nothing reports
it. Verified on this tree: `setProperty` in `src/stores/theme.ts` writes `--aurora-gradient-1…6`,
`--aurora-glow-1/2` and the other palette variables, and no `--field-*` or `--aurora-field` appears
anywhere in `src/` outside the stylesheet.

```bash
# any JS write of one of the three is the defect. READS are fine and expected — routes/ read
# --page-canvas (§3) and the boot comment names it — so grep the write, not the name.
grep -rn "setProperty('--page-canvas\|setProperty('--field\|setProperty('--aurora-field" src   # want: nothing
```

### 8.4 Four guards, none redundant — and the truth table

- **`html.wechat`** — the browser (§8.2);
- **`(max-width: 639.98px)`** — Tailwind's `sm` from below, i.e. a phone;
- **`(prefers-color-scheme: light)`** — the SYSTEM;
- **`:not(.dark)`** — the READER's chosen theme. This is the guard that reads as redundant beside the
  system query and is not: with the system light, `html.dark` can only have come from an explicit
  choice, and that reader must get the flat `#111111` rather than a grey field. Measured — system
  light, reader chose dark, WeChat, 375px — `--page-canvas` resolves to `#111`, `background-image` is
  `none`, and the page is a flat `rgb(17,17,17)`. Without `:not(.dark)` they would have got grey.

Specificity: `html.wechat:not(.dark)` is (0,2,1), beating `:root` (0,1,0) and `html.dark` (0,1,1), so
the block wins wherever it sits in the file — and the `:not()` is what keeps it from ever having to.

Measured on `design`, reading the root's own colour:

| browser | width | system | reader's theme | root's canvas |
| --- | --- | --- | --- | --- |
| WeChat | 375 | light | a light theme | **`#ededed`** |
| any other | 375 | light | a light theme | the theme's stop 1 |
| WeChat | 1024 | light | a light theme | the theme's stop 1 |
| WeChat | 375 | dark | — | `#111` |
| WeChat | 375 | light | **dark** | `#111`, `background-image: none` |

### 8.5 What Lightning CSS emits — grep the ARTIFACT, in the artifact's spelling

**This is the section to read when the feature "is not in the build".** The built sheet is the only
thing worth grepping when a feature appears absent on a device, and the source spelling is not what is
in there:

| source | built |
| --- | --- |
| `max-width: 639.98px` | **`(width<=639.98px)`** — range syntax |
| the five `hsl()` greys | hex: `#eff2f5 #f6f4ee #e2e8e9 #f3eff5 #f8f2f4` |
| `::before` / `::after` | single-colon `:before` / `:after` |

The block as shipped, verbatim from `dist/client/assets/*.css`:

```css
@media (width<=639.98px) and (prefers-color-scheme:light){html.wechat:not(.dark){--page-canvas:#ededed;--field-1:#ededed;--field-2:#eff2f5;--field-3:#f6f4ee;--field-4:#e2e8e9;--field-5:#f3eff5;--field-6:#f8f2f4}html.wechat:not(.dark) .aurora:before,html.wechat:not(.dark) .aurora:after{content:none;box-shadow:none;animation:none}}
```

The counts to expect in that sheet: `--aurora-field` **×2** (one declaration, ONE reader — **this figure
was ×3 until `0bd283f`**, when `.aurora-page` stopped reading it, so a port measuring 3 has the
double-paint defect of §1 rather than a correct sheet), `--field-` **×18** (six defaults, six overrides,
six reads — unchanged, since the lobes were always read once), `html.wechat` **×3** (unchanged). And
`dist/client/index.html`
must contain `micromessenger/i.test(navigator.userAgent)` — that is the proof W4 shipped, and it is a
different file from the sheet, which is the whole reason §8.2's coupling needs two greps.

**The minified sheet is ONE line, so `grep -c` counts lines and returns 1 whatever the truth is.** Use
`grep -o … | wc -l`:

```bash
for f in dist/client/assets/*.css; do
  grep -o -- '--aurora-field' "$f" | wc -l     # 2 — was 3; 3 today means the §1 defect
  grep -o -- '--field-'       "$f" | wc -l     # 18
  grep -o 'html\.wechat'      "$f" | wc -l     # 3
done
grep -o 'micromessenger/i.test(navigator.userAgent)' dist/client/index.html | wc -l   # 1
```

### 8.6 The glows go off, and that is an INTERPRETATION

The requirement said "the same grey aurora as that code", and in `design-lite/public/backgrounds/`
grey is a field with no glows — that page has none for any theme. So `.aurora::before` and `::after`
are switched off inside the override, exactly the way `html.dark` does it and for the same mechanical
reason (`content: none` rather than `opacity: 0`; see §1's fourth dark declaration). The argument is
that a theme's pink or blue glow drifting over a grey field is neither the theme nor grey, and the
alternative — inventing two neutral glow colours — ships a pair of values nobody has measured. **Record
it as a decision, because a reader who wanted the glows kept will otherwise read it as an oversight.**

What was deliberately **not** touched: `.aurora-blobs` and the `--aurora-glow-1/2` tokens themselves.
Those tokens are also read by `.gradient-text-animated` and `.btn-cta-gradient`, so killing them
rather than the two pseudos would have recoloured a heading and a button — a background override
reaching text, which is the failure §1's aside exists to prevent.

### 8.7 `theme-color`'s first frame is still blue in WeChat

The pre-paint script sets `<meta name="theme-color">` to `d?'#111111':'#d8e8f8'` (§6.4, C5), and it
stays `#d8e8f8` in WeChat: making it grey would mean duplicating both the width test and the UA test
inside the boot literal, in a string no gate reads. `stores/theme.ts` corrects the meta afterwards by
reading the root's computed background (§5), measured `rgb(237,237,237)` on the settled page — so the
whole cost is one frame of chrome tint, which is the same staleness class §2.2 already documents for
that pair. Left as it is on purpose.

### 8.8 What each console needs

One hand edit, and it is W4. The CSS side arrives whole with the byte-for-byte `cp` of
`styles/index.css` (§2.1, §10), and **`Document.tsx` must never be `cp`'d** — the three apps' copies
differ only by their `<title>`, which is precisely what makes a `cp` look right in every diff while it
renames the app (§2.2).

Confirmed at the time of writing, for both consoles: `styles/index.css` `cmp`-identical to the
template's; `Document.tsx` diffing against the template on the `<title>` line and nothing else; the
built sheet carrying `html.wechat` ×3 and `dist/client/index.html` carrying the UA test. Per §10's
warning that is a snapshot and not a licence — run the greps in §8.5 rather than reading a result out
of this file.

### 8.9 The refactor's standard of proof: no pixel moved

W2 collapsed 26 background layers written twice into one declaration — read twice at the time, and once
since `0bd283f`. A refactor of a value
that long needs the same kind of evidence §9 demands of a colour change, and it got it two ways: the
resolved `background-image` string on `body` and — **as it then still was** — on `.aurora-page` is
**identical old-vs-new** for blue, pink and purple at 1024 and 375, and an `ffmpeg` pixel diff of
`/landing` reports **`YMAX=0`** on all six pairs. Read the string comparison as the primary and the
pixel diff as the corroboration: the string is exact where `YMAX` has a noise floor (§9).

**Both measurements are still true and both were blind to the real defect, which is the lesson worth
taking.** "No pixel moved" was exactly right: the refactor did not move one. What it did was make two
rules read one token while leaving them both painting, and a proof shaped as *before-versus-after of the
same page* cannot see a thing that was equally wrong on both sides. The comparison that would have
found it is `/landing` against **another route** — and even that needs the DOM-matched baseline of
`fix-landing-bg.md` §7, since any full-viewport child of `body` shifts Chromium's rasterisation of a
fixed-attachment background on its own. `.aurora-page` has no `background-image` to compare now.

---

## 9. Verification

### The four gates, invoked as FILES

Every app's `package.json` is the starter's, unedited: there is no `typecheck`, no `check-css`, no
`check-locales` script to run. From inside the app, in this order:

```bash
npx tsc --noEmit                  # ~0.6s for the template
npx vite build                    # emits dist/client and dist/server, NOT dist
node scripts/check-css.mjs        # reads dist/client/assets — prefixes, the font pin, the byte tripwire
node scripts/check-locales.mjs    # reads dist/client — English contract vs every locale JSON
```

**The order is not a style preference: the last two read `dist/` and therefore LIE if run before a
build**, or after a build into any other output directory — and in these apps `--outDir` is ignored
anyway, because `@solidjs/vite-plugin` pins the output per environment. A gate run against a stale
`dist/` reports on somebody else's tree.

Run on the template with this change in place, all four are green: `tsc` clean; the build clean;
`check-css` **18 assertions over 1 sheet** — 154,759 bytes at 39% of its 400,000-byte tripwire, 24
`backdrop-filter` declarations each paired in its own rule block, all 6 prefixed properties the
source writes surviving minification; `check-locales` clean, 494 keys plus 53 inline `tr()` keys.

Two measurements worth having before you read that byte figure as a budget. The envelope's forty
`rgb(from …)` stops cost **2,262 bytes** in the built sheet across its four declarations — 1.5% of
the sheet, and nowhere near a tripwire that is an order-of-magnitude detector for a different failure
entirely. And Lightning CSS emits both `in oklab` and `rgb(from …)` **verbatim** at the pinned
`cssTarget` (`['chrome111','safari16.4','firefox113']`) — 4 envelope declarations and 41 `rgb(from`
occurrences in the built sheet, the lobe positions intact. It cannot downlevel a relative colour
whose base is a `var()`, so it leaves it alone. Which also means the Firefox consequence in §11 is
real and the build does not mitigate it.

**Both figures are pre-§8, and the direction of the change is the interesting part**: collapsing the
two copies of the field into one `--aurora-field` halved the envelope, so the built sheet now measures
**153,633 bytes** with **2** envelope declarations and **21** `rgb(from` occurrences — smaller than
before despite §8 adding the whole WeChat block. A refactor that removes a duplicated 26-layer value
pays for a media query several times over.

### The measurement no gate can make

**Every failure mode in this change is a wrong colour.** A compiler cannot see one, a bundler cannot
see one, and neither gate above looks at a pixel — so a green run of all four proves only that the
change did not break something else. It is not evidence that the background is right, and treating it
as evidence is how a 2.4 L\* seam survived in the first place.

The check that proves the change *worked* is a one-pixel column out of a screenshot, per mode:

```bash
# 393×852, reducedMotion, one screenshot per theme (localStorage 'app-theme' selects it here)
ffmpeg -loglevel error -i shot-<theme>.png -vf crop=1:852:4:0 -f rawvideo -pix_fmt rgb24 col.raw -y
```

Then assert three things on the 852 RGB triples: the **first** row equals the canvas colour, the
**last** row equals it too (the envelope is symmetric; this is the half a single-edge fix cannot
satisfy), and the **outer 16px at each end is uniform** — one distinct value, not "close".

Measured on the template's `/` at 393×852, all four themes passing:

| theme | canvas colour | row 0 | row 851 | outer 16px uniform |
| --- | --- | --- | --- | --- |
| blue | `#d8e8f8` | `(216, 232, 248)` | `(216, 232, 248)` | yes, both ends |
| pink | `#fbd5e4` | `(251, 213, 228)` | `(251, 213, 228)` | yes, both ends |
| purple | `#e4d8f8` | `(228, 216, 248)` | `(228, 216, 248)` | yes, both ends |
| dark | `#161618` | `(22, 22, 24)` | `(22, 22, 24)` | yes, both ends |

**The dark row was taken while the dark literal was `#161618`; the assertion is unchanged in form and
the triple to expect now is `(17, 17, 17)`**, since §6 moved that value to `#111111` and the root
measures `rgb(17, 17, 17)`. The three light rows are unaffected — the ramp resolves `--page-canvas`
*through* stop 1, and the flat band was re-measured pixel-for-pixel after the change (32/32 exact,
zero deviation, all four themes). Dark never runs the ramp at all, so its rows are the root's flat
fill twice.

Read the column, not the screenshot: a value jump across zero distance is at the antialiasing floor
of a visual comparison. Column 4 rather than column 0 in the crop, incidentally, because the leading
edge can carry a border or a rounding artefact from whatever is on the page; any interior column will
do. Expect ±1 on a small fraction of the band and do not chase it — the upstream README measures that
floor exactly (344/393 on the top row, 98/6288 inside the band, always −1, bit-identical across five
themes) and shows it is the gradient's own ordered dither.

If you want a regression check rather than an absolute one, pixel-diff against the deployed site per
`CLAUDE.md`: `ffmpeg -i a.png -i b.png -filter_complex
"blend=all_mode=difference,signalstats,metadata=print" -f null -`, and establish the noise floor
live-against-live first or a `YMAX` of 4 from antialiasing reads as a regression. `YMAX=0` is
byte-identical.

---

## 10. Confirming the shared layer is back in sync

From the template, after the copies:

```bash
cd design && for app in ../prototype/lakehouse ../prototype/idaas; do
  echo "── $app"
  for f in $(cd src && find lib components/ui styles -type f | sort); do
    if [ ! -f "$app/src/$f" ]; then echo "   MISSING  $f"
    else cmp -s "src/$f" "$app/src/$f" || echo "   DIFFERS  $f"; fi
  done
done
```

The `-f` test is the load-bearing half and the published loop once lacked it: `cmp -s present absent`
exits 2 while printing nothing, so a file the app does not have AT ALL was reported as `DIFFERS` —
the opposite problem and the opposite fix, since `MISSING` is a `cp` and `DIFFERS` needs the diff
read.

For this migration the expected output is `styles/index.css` **absent from the list entirely**.
Anything else in the list is a pre-existing exemption (see `CLAUDE.md` §The consoles' table) and not
this change's business.

**An app can be mid-port while you measure.** During one measurement in this repo a console went from
eleven `DIFFERS` plus four `MISSING` to two `DIFFERS` between two runs minutes apart, because an agent
was copying the shared layer in while the loop ran. If a result surprises you, run it again before
acting on it — and note that the loop is silent about `Document.tsx` and about `routes/`, i.e. about
two of the three things this migration touches.

---

## 11. What is known NOT to be verified

- **The theme crossfade does not run on the root, and — measured later — does not run on `body`
  either. Two gaps, both unfixed.** `src/styles/index.css:1054` transitions `background-color` and
  `background-image` over 0.3s on `body, .aurora` — `.aurora-page` was the third selector and went with
  that element's background (`fix-landing-bg.md` §6; it was dead twice over, having nothing left to
  crossfade *and* never having run).
  - **the root is not in the list.** So the body's field would fade while the root's canvas snaps. Only
    visible in the bands the page does not lay out (the overscroll strip, beside a notch), which is why
    nobody has reported it. **Not** a prescription: adding `html` touches the one element whose colour
    the `theme-color` sync reads back (§5) and has not been measured.
  - **and `body` is in the list and loses anyway**, so the sentence above is conditional rather than
    descriptive: `body` carries `aurora text-text-primary`, and `.text-text-primary { transition: color
    0.3s ease }` is the **shorthand** at equal specificity and later source order, so `body`'s computed
    `transition-property` measures `color`. The background crossfade has never run on any route. It is
    `CLAUDE.md`'s `TextField` trap on the largest surface in the app; the fix is
    `transition-[background-color,background-image,color]`, keeping `color` so the text crossfade is not
    traded away, and it changes every route's theme switch. `fix-landing-bg.md` §8.2 is the write-up.
- **The consoles' copies of §6 were being made while it was written; §6 and §8 both measured complete
  in both consoles when §8 was added.** `styles/index.css` `cmp`-identical, `Document.tsx` differing
  only by `<title>`, §3's grep returning **no** `aurora-gradient` hit in any app's `*.tsx` and one
  `--page-canvas` route site in lakehouse (`routes/explore/[[tab]].tsx`) against the template's two.
  That is a snapshot, for the reason §10 gives — run §3's grep in both spellings and §8.5's artifact
  greps rather than reading a result out of this file.
- **Every one of §6.3's and §6.4's `file:line` figures is now stale, and one of its ROWS is gone.**
  §8's declarations and their comment blocks were inserted above most of the stylesheet's, and
  `0bd283f` then added a long comment block on `.aurora-page` and deleted a rule. Verified against the
  current `index.css`: D1 is at **301** (not the 299 this bullet used to call unmoved), D2's `html`
  rule at **330**, D3's `--page-canvas: #111111` at **680** inside `html.dark` at 653, D4 at **763**,
  and D6's envelope is one 20-stop declaration at **3678–3698**, inside `--aurora-field` at 3676.
  **D5 no longer exists** — `html.dark .aurora-page` is deleted (§1, §6.3). `.aurora` itself is at
  3711 and `.aurora-page` at 3826; the crossfade rule of the bullet above is at 1054.
  `Document.tsx`'s `THEME_BOOT` moved from 63 to 83 and its `<title>` from 161 to 200. **The four
  `routes/` sites did not move** — C1–C4 were verified still at `columns.tsx:667, 754` and
  `cards.tsx:1146, 1271`. **Two of them have since gone with their file**, so the template has C3 and
  C4 and nothing else; §6.4 says why the struck rows stay. Treat the *file* column and §3's grep as
  the locators; the numbers say how many sites there are and will drift again on the next insertion,
  as they just did.
- **§7's detector has been run at ONE width on ONE page**, in dark, at 393px with the companion open —
  and that page has since been removed, so the run is not reproducible as written. It is a sweep by
  construction and nothing has swept every route at every width the surfaces are gated to; §6.2's
  `md`-only pair is the reminder that one width is not the audit, and it is now the only pair left.
- **Everything above was measured on Chromium only.** That is not a small caveat here, because
  `in oklab`'s entire benefit is a WebKit banding reduction — per the upstream README,
  derivative-reversal magnitude `1.34 → 0.07` and total variation `8.55 → 1.89` inside the band — and
  **Chromium renders the two byte-identically**. It cannot change the colour: premultiplied
  interpolation of `(C,1) → (C,0)` returns exactly `C` in any space, so every difference is dither
  precision. This environment therefore cannot see the lever at all. The absolute canvas-colour
  assertions in §9 hold on any engine; the smoothness claim rests on the README's WebKit measurements
  and on nothing taken here.
- **The envelope and the lobes are ONE `background-image` declaration, so the fallback is
  all-or-nothing.** A browser that cannot parse `in oklab` in a gradient — Firefox before 128 — drops
  the whole declaration, both envelope layers and all six lobes, and falls back to the flat canvas
  colour on the root. That is graceful (a plain, correct, seamless page) and it is not partial, which
  is the good failure. It has not been tested on such a browser. `check-css` will not tell you: it
  asserts prefixes, the font pin, watched classes and a byte ceiling, none of which is affected.
- **No iOS hardware measurement.** The band this change exists for is one the page does not lay out —
  beside a notch, beside a home indicator, above a rubber-banding document — and iOS 26 Safari
  additionally composites its own variable blur over the top ~49pt with no CSS property and no
  `env()` variable exposed. That blur is the reason the outer rows have to be *exactly* the canvas
  colour rather than nearly, and it is also the reason a Chromium screenshot cannot be the last word.
  An iPhone status bar is ~59px, so it spans the ramp rather than the 16px flat hold; the README's
  `--hold: max(16px, env(safe-area-inset-top))` is the variant that ties the hold to the safe area,
  and this repo does not ship it.
- **§8 has never run in WeChat, on WebKit, or on a phone.** Everything asserted about it was taken in
  Chromium with the class and the media features forced: no WebKit engine, no iOS, no real WeChat
  build, and therefore no evidence about the one question the override exists to answer — whether the
  grey reads as grey under WeChat's own chrome. What *is* verified is that the right declarations reach
  the right artifacts (§8.5) and that the guards resolve to the right colours (§8.4). Those are two
  different claims and only the second one looks like the feature working. The device check is a
  hand test by the operator, by instruction.

---

## 12. The order

1. `cp` the template's `src/styles/index.css` over the app's. That is the CSS half, complete (§2.1).
2. Hand-edit `src/Document.tsx`: the `THEME_BOOT` pair, the `theme-color` attribute, **and the one
   `wechat` statement of §8.1 (W4)**. **Do not `cp`** — the only other difference between the apps'
   copies is the `<title>` (§2.2).
3. `grep -rn 'page-canvas\|aurora-gradient' <app>/src --include='*.tsx'` and move every hit, **token
   and hard-coded fallback both** (§3). A `routes/` hit on `aurora-gradient` is §6's defect, not a
   spelling — repoint it at `--page-canvas` (§6.4).
4. `npx tsc --noEmit`, `npx vite build`, `node scripts/check-css.mjs`, `node scripts/check-locales.mjs`
   — in that order, because the last two read the build (§9).
5. Screenshot each mode at 393×852 and read the one-pixel column: first row, last row, outer 16px
   uniform (§9). **This is the only step that proves the change worked.**
6. Run §7's detector in the mode whose field is OFF, on every screen that has an opaque full-width
   surface, **at the widths those surfaces are gated to** — in this template `/cards`' pair only
   appears between `md` and `lg`, so 393 alone returns clean on a tree that has the defect (§6.2). The
   page that DID show it at 393 has been removed; a console may still have one under its own name.
7. Grep the two BUILT artifacts for the WeChat feature, in the artifact's spelling and with `grep -o`
   rather than `grep -c` (§8.5): three `html.wechat` in the sheet, the UA test in
   `dist/client/index.html`. Neither side of that coupling is gated (§8.2). **Count `--aurora-field` in
   the same pass: it must be `2`.** A `3` is a second reader of the field, i.e. one route painting it
   twice (§1) — the defect that shipped to three consoles because no other step in this list looks for
   it.
8. **Compare the marketing page's background against an app route's**, not just against itself. Every
   other check here is a page against its own past, and this defect was equally present on both sides of
   that comparison — so §8.9's "no pixel moved" was true and blind. Use a DOM-MATCHED pair
   (`fix-landing-bg.md` §7): any full-viewport child of `body` shifts Chromium's rasterisation of a
   fixed-attachment background on its own, so give the app route the same empty wrapper before believing
   a 1/255 residual.
9. Run the `cmp` loop and confirm `styles/index.css` is not in its output (§10).
10. Read §11 before reporting the migration as verified.

If the app also has a theme system — a palette of tokens rather than one colour — [`theme-migration.md`](theme-migration.md)
is the other half of step 1, and its §2 is the case where a console has added a theme of its own and
needs a defensible canvas colour for it.
