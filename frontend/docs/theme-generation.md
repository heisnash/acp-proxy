# Theme generation — one seed colour into nineteen variables

**Read this before touching `lib/palette.ts`, `stores/theme.ts`'s generator, or the pre-paint
block in `Document.tsx`.** It is the write-up for the Theme Controls panel in the toolbar's
trailing cluster: what the colour maths actually computes, why it is not the library everyone
reaches for, and which three lines in the whole path are the ones that cannot be got wrong
silently.

The short version, for a reader who needs one paragraph: a **seed hex** goes in, nineteen CSS
custom properties come out, and everything in between is pure arithmetic in
[`src/lib/palette.ts`](../src/lib/palette.ts) with no DOM, no store and no imports. Tone is real
CIE `L*`, so a tone number predicts contrast; hue and chroma are OKLCh's, which is a deliberate
downgrade from Material's CAM16 and is the one number in this document that is not
interchangeable with theirs. The aurora is **generated, not bypassed** — six distinct `hsl()`
lobes per seed — because a background reduced to one flat colour is the failure this feature was
explicitly not allowed to have.

---

## 1. What this replaced, and what stayed

Before: four hand-authored palettes in `stores/theme.ts`, selected by id, plus an implicit fifth
state ("no choice yet", which follows the OS). A theme was a `ThemeConfig` literal and there was
no way to make a new one without editing the file.

After: the same four literals, untouched, plus a fifth id — `custom` — which **is not a palette.**
It is a *seed* plus a *mode*, and its `ThemeConfig` is computed on demand. Two consequences worth
stating because they were design decisions rather than side effects:

- **`themes` still holds exactly four entries.** Every `Object.keys(themes)` site in the app keeps
  meaning "the presets", so none of them had to learn to filter out a synthetic member. What
  widened is the *active* id (`ThemeId = ThemeColor | 'custom'`), and the three call sites that
  could not survive that widening broke as **compile errors** — which is exactly the failure mode
  `stores/theme.ts`'s own header comment asks for ("a fifth theme now breaks THIS object rather
  than rendering as 'Blue'"). They were: `THEME_LABEL`'s `Record<ThemeColor, MessageKey>`, a
  `themes[id].swatch` read on the phone settings row, and the desktop appearance card's `For`.
- **The store still owns the only DOM write in the app.** The panel sets a seed and a mode; it
  does not touch the document. That is the difference from the reference implementation in §2 and
  it is why a change made in the panel also survives a reload, shows up in `/settings`' appearance
  cards, and fires `app-theme-change` for the chart renderers — none of which the panel arranged.

---

## 2. The reference implementation, and the three places it could not be copied

The feature is modelled on the **Theme Controls** panel at `material-web.dev`. Its pipeline:

1. `Hct.fromInt(argbFromHex(hex))` — the seed in HCT: **H** = CAM16 hue, **C** = CAM16 chroma
   (0–150, and effectively unbounded), **T** = CIE `L*` (0–100).
2. `new SchemeContent(hct, isDark, contrastLevel)`. `SchemeContent` is the *fidelity* variant: the
   primary palette keeps the **source's own chroma**, which is why a muted seed there yields a
   muted UI. (`SchemeTonalSpot`, Material 3's default, pins chroma to 36/16/24 and normalises your
   colour away — worth knowing if you ever compare output against a stock Material app and find
   ours more saturated.)
3. `MaterialDynamicColors` resolves **39 role tokens**, each one's tone chosen against a
   `ContrastCurve` that maps `contrastLevel ∈ [−1, 1]` to a tone delta.
4. Apply: one **constructable `CSSStyleSheet`**, cached on `globalThis[ssName]` so hot reloads
   don't stack copies, pushed onto `document.adoptedStyleSheets` and rewritten wholesale with
   `replaceSync(':root,:host{--md-sys-color-…}')`. The `:host` half is what reaches their web
   components' shadow roots.
5. Persist: the **finished CSS string**, verbatim, into `localStorage['material-theme']`, replayed
   by a ~15-line inline pre-paint `<head>` script. A regex pulls `--md-sys-color-surface-container`
   out of that same string into `<meta name="theme-color">`, and a `theme-changed` window event
   lets non-CSS consumers (their canvas demos) re-read.

**Their panel exposes no contrast control** — `contrastLevel` is hardcoded `0`. Worth recording
because it is the obvious thing to assume is there, and one research brief for this work did
assume it.

Three of those steps could not be reproduced here, each for a reason that is a standing constraint
rather than a preference:

| step | why not | what was done instead |
| --- | --- | --- |
| the maths (1–3) | **`package.json` is frozen** in every app here, so `@material/material-color-utilities` cannot be installed. HCT's CAM16 half plus its solver is ~600 lines of numerics to hand-port | `lib/palette.ts` — §3 and §4 |
| the apply (4) | this app has **one DOM writer** by design (a defect where `applyTheme()` was called from three places is what produced that rule) | the panel writes STATE; `stores/theme.ts`'s single `createEffect` writes the document |
| the persist (5) | **`--page-canvas`, `--field-1…6` and `--aurora-field` are set by CSS RULES ONLY** here. Persisting a resolved blob and replaying it inline would put an inline write on the root that outranks `html.dark`'s own rule and survives a mode change — see `background-migration.md` §6 | persist the **inputs** plus one cached hex — §8 |

What *was* taken, and deliberately: the three-axis panel shape, the gradient track per axis, and
the observation that the sliders must keep their own state (§10). Also **Copy CSS**, for its
reason rather than for parity — a generated theme is worth nothing if it cannot leave the browser.

---

## 3. The colour space: exact where it matters, approximate where it does not

`lib/palette.ts` exposes an `Hct` interface that is **not** Material's HCT, and the naming is
deliberate — it is the same three axes with two of them computed differently:

| axis | here | Material | interchangeable? |
| --- | --- | --- | --- |
| **tone** | CIE `L*`, 0–100 | CIE `L*`, 0–100 | **yes, exactly** |
| **hue** | OKLCh hue angle, 0–360 | CAM16 hue | within a few degrees over most of the wheel; diverges in the deep blues |
| **chroma** | OKLCh chroma × 250, so 0–100 | CAM16 chroma, 0–150 | **no. A "chroma 60" here is not Material's chroma 60** |

**Tone is the axis worth being exact about, and it is the only one that is.** `L*` is monotone in
relative luminance, which means a tone number *predicts* WCAG contrast — so the text roles can be
specified as tones and the contrast guarantee survives the conversion to a hex. That is the entire
reason HCT exists as a space, and it is the half that is cheap to reproduce: sRGB → linear → D65
luminance → `L*` is four lines and has a closed form.

**Hue and chroma are the axes worth being cheap about.** They decide whether a slider *feels*
perceptually even. OKLab is the modern answer to that question, it is a pair of 3×3 matrices and a
cube root, and it is already in the CSS spec — `color-mix(in oklab, …)` is used elsewhere in this
repo's stylesheet. CAM16 would buy a marginally better chroma axis for ~600 lines of numerics with
a viewing-conditions model attached.

**`CHROMA_SCALE = 250` is why chroma reads 0–100.** OKLCh chroma is a small number — sRGB's most
saturated colour (pure green) reaches about 0.32 and nothing exceeds ~0.37 — so a raw slider would
have its whole useful range inside three significant figures. `CHROMA_MAX = 100` lands *just
outside* the gamut on every hue, on purpose: a slider you can push past the wall, which
desaturates rather than lies when you do, teaches the shape of the gamut.

---

## 4. The solver, and the one line inside it that is not obvious

`hexFromHct(hue, chroma, tone)` has to answer "which sRGB colour has this hue, this chroma and
this tone", and most (H, C, T) triples **do not exist** — there is no tone-90 colour at chroma 60
in any hue. Something has to give, and which one you give up is a design decision:

- **clip the channels** — cheap, and it moves BOTH tone and hue. A "tone 40" swatch comes back
  measuring 47, so §3's contrast property quietly stops holding;
- **reduce chroma until it fits** — tone and hue are preserved exactly and the colour just
  desaturates. Material's solver does this, and so does this one.

So: **tone is exact, chroma is best-effort, in that order, always.** A tone-9 text colour is tone 9
whatever hue the reader picked; at most it is greyer than they asked for.

The implementation is two nested bisections:

```
outer (12 iterations, only if the first answer is out of gamut):
    find the largest chroma ≤ requested whose solve() lands in [0,1]³
inner (24 iterations, always):
    given a fixed (a, b) direction and magnitude, find the OKLab L whose
    resulting sRGB colour measures the requested tone
```

The inner loop is a bisection on `L` rather than a formula because `L*` and OKLab's `L` are
different lightness scales and the mapping between them depends on the hue and chroma you are
sitting at. 24 iterations puts the residual far below one 8-bit code point.

**The load-bearing line is inside the inner loop, and it is the tone measurement:**

```ts
const measured = toneFromLuminance(
  luminance(clamp(linear[0],0,1), clamp(linear[1],0,1), clamp(linear[2],0,1)),
);
```

The tone is measured from the **clamped** channels, not the raw ones. Without the clamps a
negative channel cancels a channel above 1 and the loop converges on a luminance no screen can
show — the bisection succeeds, reports the requested tone, and the hex it hands back is a
different colour entirely. This is the failure that looks like the solver working.

Two guards outside the loops: `t <= 0` returns `#000000` and `t >= 100` returns `#ffffff`
directly, because those are the two tones where the chroma question has no answer and the
bisection has no bracket.

---

## 5. Measured behaviour — what a round trip actually returns

`hctFromHex(hexFromHct(h, c, t))` does **not** return `(h, c, t)`, and someone will eventually file
that as a bug. It has been measured over **5,712 triples** covering the reachable space (hue every
7°, chroma every 10, tone every 5):

| property | result |
| --- | --- |
| tone | comes back **within 1.2 `L*`**. The solver's own error is far below that; what is left is the 8-bit channel grid |
| chroma | comes back equal or **LOWER, never higher — 0 exceptions**. That is §4's policy visible as a number |
| hue | error is **inversely proportional to chroma**: 0.75° at chroma ≥ 30, 2.32° at chroma 10, **4.21° at chroma 5** |
| clamping | `(-40, 200, -5)` → `#000000`, `(720, -10, 105)` → `#ffffff`. No `NaN`, no throw |

**The hue result is the one to understand rather than fix.** A near-grey has few enough
representable neighbours that one code point on one channel *is* several degrees of hue — at
chroma 5 the worst case is `h=58 → #8e8179`, off by 4.21°. Nothing in this file can improve that;
it is the 8-bit grid, not the arithmetic. The consequence is architectural and is why §10 exists:
**a UI must not re-derive a hue from a hex it just wrote.**

The gamut wall is visible in the same data. At tone 55 near 215°, every requested chroma from 30
upward collapses onto the same `#0090a9` (measuring chroma 26.7) — that is sRGB's edge in that
direction, and the solver walking down to it is the feature working.

And the contrast property, which is the whole reason tone is exact — generated text roles against
a generated canvas (tone 91):

| role | tone | measured | needs |
| --- | --- | --- | --- |
| `--text-primary` | 8.7 | **13.99:1** | 7 (AAA) |
| `--text-secondary` | 28.4 | **7.87:1** | 4.5 (AA) |
| `--text-muted` | 46.9 | **3.98:1** | 3 (large text / UI) |

Those three tones are not chosen — they are the tones the shipped `blue` preset's text colours
already measure, read back out of the literals. The generator reproduces the existing design
language rather than proposing a new one, which is the theme of §7 as well.

---

## 6. From a seed to nineteen variables

`generateTheme(seed, dark)` in `stores/theme.ts`. Everything derives from
`hctFromHex(seed)` plus, for the aurora, the seed's plain **HSL** hue and saturation.

```
textChroma = min(chroma × 0.4, 16)          // text is tinted, never coloured
```

| variable | light | dark |
| --- | --- | --- |
| `--primary` | `(hue, chroma, 53)` | `(hue, chroma, 56)` |
| `--primary-hover` | `(hue, chroma, 46)` | `(hue, chroma, 63)` |
| `--primary-light` | `(hue−8, chroma×0.72, 70)` | `(hue−8, chroma×0.72, 71)` |
| `--secondary` | `(hue, chroma×0.25, 87)` | `(hue, 0, 18)` |
| `--text-primary` | `(hue, min(textChroma,12), 8.7)` | `(hue, 0, 92)` |
| `--text-secondary` | `(hue, textChroma, 28.4)` | `(hue, 0, 66.6)` |
| `--text-muted` | `(hue, textChroma, 46.9)` | `(hue, 0, 66.6)` |
| `--title-gradient-from/to` | `textPrimary` → `primary` | same |
| `--aurora-glow-1` | `(hue, chroma×0.6, 80)` | `hsl(hue, 6%, 42%)` |
| `--aurora-glow-2` | `(hue−60, chroma×0.5, 90)` | `hsl(hue−60, 7%, 38%)` |
| `--aurora-gradient-1…6` | §7 | §7 |

Three things in that table are decisions rather than arithmetic:

- **dark drops chroma to 0 on every text role.** Coloured text on a near-black canvas reads as a
  rendering fault, and the shipped `dark` preset is neutral for that reason. The generator matches
  it rather than "improving" it.
- **`textSecondary` and `textMuted` are the same colour in dark** (both tone 66.6). That is not an
  oversight, it is what the shipped `dark` preset does — the two roles separate by weight and size
  there, not by colour.
- **the glows go to HSL in dark.** `--aurora-glow-*` in dark is a desaturated grey drift, and
  asking for "6% saturation" is a statement about HSL, not about OKLCh chroma. Using the space the
  original author used is what keeps the output identical to the shipped preset.

---

## 7. The aurora — six lobes, reverse-engineered rather than invented

**This is the part with a hard external constraint: the aurora may not become a flat colour.** A
generated theme that shipped one `background-color` where six radial gradients used to be would be
a deleted element, not an adjusted palette.

`.aurora` reads `--field-1…6`, which read `--aurora-gradient-1…6`, which the store writes inline.
So the generator has to produce six *distinct* stops for every seed, and they have to look like
they belong to this app. Three constant arrays do it:

```ts
const LOBE_SATURATION_RATIO = [0.78, 0.66, 0.66, 0.66, 0.78, 0.88];
const LOBE_LIGHTNESS        = [  91,   94,   94,   94,   90,   96];
const LOBE_HUE_OFFSET       = [   0,  -25,    8,  -40,   -2,    6];
```

**They were measured off the shipped presets, not chosen.** That is what makes this a
parameterisation of the existing design language rather than a second one:

- `blue`'s seed is 91% saturated in HSL; × the ratio gives **71/60/60/60/71/80** against the
  shipped **70/60/60/60/70/80**;
- `purple`'s is 90%; × the ratio gives **70/59/59/59/70/79** against the same shipped
  **70/60/60/60/70/80**;
- and `LOBE_LIGHTNESS` is **literally identical in all three light presets** — 91/94/94/94/90/96
  is not a fit, it is the number that was already there three times.

`pink` is the one that does not fit: its stops sit above the ratio, hand-punched by whoever
authored it. It is left alone, because it is a preset literal and nothing generates it.

Dark uses two separate arrays (`DARK_LOBE_SATURATION = [8,9,7,8,6,7]`,
`DARK_LOBE_LIGHTNESS = [16,15,17,12,13,11]`), for the same reason the glows switch space in §6 —
those are the shipped `dark` preset's own figures.

**A grey seed produces a grey FIELD, never a flat fill.** That is a shape this app already ships:
`html.wechat:not(.dark)` sets a grey field below `sm` and keeps every radial. The generator's
low-saturation output is the same picture, so the degenerate case is a *known good* one rather than
an untested edge.

**Dark's canvas is flat, and that is pre-existing.** `html.dark` sets `--page-canvas: #111111` by
CSS rule and `.aurora` gets a flat fill there, with the two glow pseudos drifting over it. The
generator does not change that in either direction — a dark generated theme looks exactly like the
shipped `dark` preset with a different accent, which is the shipped design and not a removal.

---

## 8. Where the state lives — four keys, and why not one

| key | value | read by |
| --- | --- | --- |
| `app-theme` | `blue` \| `pink` \| `purple` \| `dark` \| `custom`, or absent = follow the OS | store, pre-paint script |
| `app-theme-seed` | `#rrggbb`, validated against `/^#[0-9a-f]{6}$/i` | store |
| `app-theme-mode` | `light` \| `dark` \| `auto` | store, pre-paint script |
| `app-theme-canvas` | the light canvas hex the store cached on its last apply | pre-paint script |

**Persisting the inputs rather than the output is the deliberate divergence from §2.5**, and the
cached canvas is the interesting half of it. The pre-paint script needs one colour before any
JavaScript module exists. Its options were:

- **inline the maths** — an sRGB→`L*`→OKLab round trip in the `<head>` of every page, a few hundred
  bytes of numerics that must stay in step with `lib/palette.ts` forever, to answer a question the
  store already answered on the previous visit;
- **write the answer down.** The store caches it on every apply and the script reads it.

A stale cache costs one frame of the wrong browser-chrome tint, which is *exactly* the cost the two
hardcoded literals in that file already carry. So the cache adds no new class of failure.

`clearChoice()` removes all four keys. It exists because there is **no value of `ThemeId` that
means "no choice"** — before it, a first click on any swatch was irreversible, and the OS-follow
state a first-time visitor arrives in was unreachable from inside the app. The cached canvas has to
go with the rest: leaving it behind would have the pre-paint script tint the first frame with a
theme that no longer exists.

---

## 9. The pre-paint script — and the one variable JavaScript may write

`THEME_BOOT` in `Document.tsx`. Its `custom` branch does three things, and the third has a guard
that must not be removed:

1. **resolve dark from `app-theme-mode`, not from `app-theme`.** The non-custom branch tests
   `s === 'dark'`; the custom branch must not, or a light generated theme boots dark and swaps.
2. **tint `<meta name="theme-color">`** from `app-theme-canvas` when it is present and well-formed,
   falling back to the same two literals as before.
3. **inline `--aurora-gradient-1` — in light only.**

```js
if (v && /^#[0-9a-f]{6}$/i.test(v)) { c = v; if (!d) r.style.setProperty('--aurora-gradient-1', v) }
```

**`--aurora-gradient-1` is the sanctioned entry point and `--page-canvas` is not.** The chain is
`--page-canvas: var(--aurora-gradient-1, #d8e8f8)` in `:root`, and `html.dark` overrides
`--page-canvas` with a flat `#111111` *by rule*. An inline write to `--page-canvas` or to
`--field-*` would outrank that rule and survive a mode change — the defect
`background-migration.md` §6 exists to prevent. Writing the *gradient stop* is fine because the
stop is what the store already writes inline on every apply.

**The `!d` guard is load-bearing.** In dark, `--page-canvas` is a flat literal painted by a CSS
rule, but `--field-1` still reads `--aurora-gradient-1` — so an inline write there would tint a
surface that is meant to be flat, in a state nothing undoes until the bundle runs. There is no gate
that can see this: no `cmp` loop scans `Document.tsx`, `check-css` never opens it, and getting it
wrong is a wrong *colour*, which compiles.

---

## 10. The panel, and its two surfaces

The controls are **one component with two callers**, which is this repo's "one declaration, two
presentations" rule applied to a panel rather than to a control:

| file | what it is |
| --- | --- |
| `components/layout/ThemeStudio.tsx` | the controls themselves — the seed well, the three axes, the appearance set, copy and reset. No frame of its own; takes only a `class` |
| `components/layout/ThemeControls.tsx` | the toolbar's `palette` circle and its popover: a heading, the studio, the preset dots. **Desktop only** — that cluster does not render below `md` |
| `routes/settings/[[section]]/[[panel]].tsx` | the Appearance → Theme card: the preset grid it already had, a divider, then the same studio. Below `md` that card **is** a pushed screen, which is how a phone reaches the sliders |

**Two mounted copies stay consistent without a sync mechanism**, and the reason is the guard below
rather than anything either caller does: each instance recognises only *its own* writes to the seed,
so a drag in the popover fails the other instance's comparison and moves its thumbs. The store is
the single fact between them, which it had to be anyway for the reload and the pre-paint script.

**The phone row PUSHES, where the four rows around it open a sheet.** `/settings`' appearance group
had `affordance="sheet"` on Theme while the theme was a choice between four presets; a colour well
plus three sliders is a *form*, and this repo's phone rule is first-level choice → `ActionSheet`,
form → a screen. So the row is `href={settingsHref('appearance', 'theme')}` and the `theme` sheet is
gone from `SheetId` — the same panel id that the wide layout shows as a card in a section. A row can
cross that line without its label changing, which is the thing to notice.

**Sizing is `max-md:`, not a prop and not a branch.** Same tree, different size, so it is a variant:
the studio's rows take the phone metrics used everywhere here below `md` (52px rows matching
`InsetRow`'s `min-h-13`, 17px labels, 44px controls, a 24px knob instead of 20px) and keep the
desktop figures the popover was drawn to above it. Nothing renders twice at any width, and the
popover's own numbers did not move.

One thing that DID move for the sake of the second surface: **Copy carries its label now.** It was
an icon button in the popover's header, which reads fine at the top of a 320px panel that already
says what it is, and would be the only unlabelled control on a settings screen. It is a text pill in
the studio's footer beside Reset, at both widths.

**Why the three axes are local signals.** The store holds a *hex*, and §5 says a hex cannot
represent every (H, C, T). A slider reading its position back out of the seed would jump backwards
under the thumb every time a drag crossed the gamut wall, and would drift by up to 4° on a
desaturated seed. So the axes are `createSignal`s, and the store is re-read only when it changes to
something these axes did **not** produce:

```ts
createEffect(() => themeStore.seed(), (seed) => {
  if (hexFromHct(hue(), chroma(), tone()) === seed) return;   // our own write — ignore
  const next = hctFromHex(seed); …                            // a preset, the well, a reset
});
```

That guard is what makes an otherwise-circular binding one-directional in practice. Material's
panel solves the same problem the same way — `@state() hue/chroma/tone` beside a `hexColor` its own
source calls "a clipped value of HCT".

**The tracks.** A gradient per axis, `createMemo`'d so a drag redraws only the pictures that depend
on what moved: hue's is constant, chroma's follows the hue, tone's follows both. 24 stops for hue
(15° apart) and 12 for the two ramps, against Material's flat 100 — the ramps are near-linear and
the browser interpolates between stops, so the extra stops buy nothing but string length.

One deliberate difference: **the tone ramp is drawn at the current hue and chroma**, where Material
draws a neutral greyscale (`hexFromHct(0, 0, tone)`). Tone is the axis that decides whether the
accent reads as a tint or as a statement, and a grey ramp says nothing about what the next click
produces. The ends are still black and white, because they are at every hue.

**The knob and the well are styled with Tailwind arbitrary-selector variants, not a rule in
`styles/index.css`.** That sheet is copied byte-for-byte into every console, so a
`::-webkit-slider-thumb` block added there for one component would be a shared-layer change to keep
in step forever. Verified present in the built sheet — 7 `::-webkit-slider-thumb` rules,
7 `::-moz-range-thumb`, and the focus variant compiling to `…:focus-visible::-webkit-slider-thumb`
rather than the other way round.

Two smaller things that were bugs in other files first and are avoided here by construction:

- the gradient is a **sibling** behind the input, and the input's own track is transparent and full
  height. Both engines centre the thumb in the runnable track, so a 44px transparent track puts a
  20px knob on a 10px visual bar with no magic offset — and the browser keeps the drag, the
  keyboard and the ARIA range semantics;
- every shadow is a **literal `rgba`**, never a `black/N` utility. The `html.dark` block lists
  SELECTORS, so a variant Tailwind spells `.\[\&\:\:-webkit-slider-thumb\]\:…` has no dark
  counterpart there and would measure as an invisible hairline on a dark panel.

---

## 11. The change, file by file

| file | what |
| --- | --- |
| `src/lib/palette.ts` | **new**, 403 lines. The engine: `Hct`, `CHROMA_MAX`, `hexFromHct`, `hctFromHex`, `toneFromHex`, `luminanceFromTone`, `contrastRatio`, `rgbTripletFromHex`, `hexFromHsl`, `hslHueFromHex`, `hslSaturationFromHex`. Zero imports |
| `src/stores/theme.ts` | `ThemeId`/`ThemeMode` types, `DEFAULT_SEED`, `generateTheme()`, `canvasHex()`, the three lobe arrays, three storage keys and their validating readers, `seed`/`mode` signals, `activeConfig()`, `setSeed()`, `setMode()`, `clearChoice()`. The effect now drives off `activeConfig()` instead of `themes[id]` and caches the canvas on each custom apply |
| `src/components/layout/ThemeStudio.tsx` | **new**, 408 lines. The controls: axis signals, the resync guard, `commit()`, the three tracks, `cssText()`/`copy()`, the `Axis` component, `SLIDER_CLASS`, `MODES`. No frame — see §10 |
| `src/components/layout/ThemeControls.tsx` | **new**, 93 lines. The toolbar's trigger, popover, heading and preset dots, around `<ThemeStudio />` |
| `src/components/layout/Toolbar.tsx` | one import, one `<ThemeControls />` in the desktop trailing cluster |
| `src/components/layout/index.ts` | barrel exports for both. `ThemeStudio` is exported because it has a second caller, which is the whole point of §10 |
| `src/Document.tsx` | `THEME_BOOT`'s `custom` branch (§9) and the comment block explaining it |
| `src/routes/settings/[[section]]/[[panel]].tsx` | the three compile breakages: `THEME_LABEL` widened to `Record<ThemeId, MessageKey>`, `themeIds()`/`themeSwatch()` helpers, and both swatch reads routed through `activeConfig()`. A fifth appearance card appears once a custom theme exists. Then the second surface: `<ThemeStudio />` under the preset grid, the phone row switched from a sheet to a push, and `theme` removed from `SheetId` along with its sheet entry and `swatchOptions()` |
| `src/locales/en.ts`, `public/assets/locales/zh.json` | 14 keys: `custom`, `controls`, `controlsHint`, `seed`, `hue`, `chroma`, `tone`, `appearance`, `light`, `auto`, `presets`, `reset`, `copy`, `copied` |
| `src/generated/icon-font.*`, `public/assets/fonts/` | regenerated — the panel names `palette`, `content_copy`, `check`, `light_mode`, `brightness_medium`, `dark_mode`, taking the cut from 203 to **207 names / 17,576 bytes** |

**`lib/palette.ts` is in the verbatim-shared layer**, so the `cmp` loop in the root `CLAUDE.md`
will report it `MISSING` in `prototype/lakehouse` and `prototype/idaas` until it is copied.
`ThemeControls.tsx` and `ThemeStudio.tsx` are in `components/layout/`, which is hand-copied per app
anyway — and a console that forces the traditional toolbar at every width (`phoneShape={false}`,
which `lakehouse` sets for the whole app) gets the popover on a phone as well, so the studio's
`max-md:` sizing is not dead code there.

Gates after the second surface landed: `tsc --noEmit` clean, `vite build` clean, `check-locales`
passing (506 dictionary keys + 55 inline `tr()` keys; the 11 `zh` fallbacks it reports are
pre-existing and in other sections), `check-css` passing 22 assertions including the
fresh-scan-agrees-with-the-cut check on the font. **The split added no keys and no glyphs** — the
studio names the same six icons the panel did, so the cut is unchanged at 207 names / 17,576 bytes.

---

## 12. Traps, and what each one cost

- **`noUncheckedIndexedAccess` caught the one plausible failure of the generator.** Indexing a
  tuple by `number` yields `T | undefined`, so `LOBE_LIGHTNESS[index]` inside `lobe()` was three
  `TS2532`s — which, ignored, would have compiled into six `hsl(… undefined% …)` stops: an invalid
  gradient, i.e. a page with **no field at all**, from a green build. Fixed by typing the parameter
  as a literal union (`type LobeIndex = 0|1|2|3|4|5`), which is a stronger guarantee than a
  non-null assertion because it makes the call sites prove the index.
- **A `<label for>` over an `sr-only` control puts the focus stop where the control is.** Both
  labelled controls here wrap their input instead, and the seed row uses `has-[:focus-visible]:`
  rather than `focus-within:` — the latter fires on a mouse click, so the ring would flash on every
  open of the OS colour picker.
- **`aria-pressed` takes a string literal.** `aria-pressed={false}` drops the attribute entirely in
  Solid 2; it is `aria-pressed={active() ? 'true' : 'false'}` at all three sites.
- **The threshold in a verification script is a claim too.** The first numeric check of §5 failed —
  on its own 1° hue tolerance, not on the code. Reading the distribution (4.21° at chroma 5, 0.75°
  at chroma 30) is what showed the residual was the 8-bit grid. A failing assertion is not a
  failing implementation until you have looked at *which way* it fails.

---

## 13. What is not done

- ~~**The panel is desktop-only.**~~ **Done** — §10. It was, for one release: the panel lived only
  inside `Toolbar`'s desktop cluster, so below `md` a phone could pick a preset and nothing more.
  The fix was the surface rather than a resize, as predicted, but not the surface predicted: a
  `Sheet` was the wrong answer for the reason a sheet is always the wrong answer for a form, so the
  controls became `ThemeStudio` and `/settings` → Appearance → Theme mounts them in the card it
  already had. What that bullet got right is worth keeping: the gap was never a sizing problem.
- **No `--md-sys-color-*` equivalent, and no 39 roles.** Nineteen variables is this app's contract;
  a wider role set would be tokens nothing reads.
- **No contrast level.** Material's panel does not expose one either (§2), and the three text tones
  here are the shipped preset's own measured values. If it is ever wanted, `ContrastCurve`'s shape
  is the thing to port, and §5's table is the baseline to hold.
- **The consoles do not have it.** See §11 on the `cmp` loop.
