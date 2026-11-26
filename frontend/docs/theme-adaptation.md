# Theme adaptation — what Theme Controls changed underneath, for a console that does not want it

This is the file to read if your product is built on this framework and you are **not** taking the
Theme Controls panel. Adding that panel changed the theme layer under it, and some of those changes
are not optional — they are the fifth theme id, four `localStorage` keys, a rewritten pre-paint
script and a widened type that breaks three call sites in `routes/settings/`. A console that copies
the store and skips the rest gets a working, self-consistent theme layer with no panel; a console
that copies *half* of it gets a build that compiles and boots dark on a light theme.

`theme-generation.md` is the algorithm — a seed hex in, nineteen variables out, with the solver, the
measured residuals and the aurora recipe. This file is the **delta**: the parameters and content
that moved, why each one moved, and which of them a panel-less app must still adopt.

Two commits are the whole change: `e287c12` (the engine, the store, the boot script, the toolbar
panel) and `3fd8011` (the panel split in two so a phone reaches it through `/settings`). Everything
below is a diff against `e287c12^`.

---

## 1. The verdict, in one table

| | what | why |
| --- | --- | --- |
| **MUST take** | `src/stores/theme.ts` (whole file) | the fifth id, `activeConfig()`, `clearChoice()`, the four keys. Taking part of it is the failure mode |
| **MUST take** | `src/lib/palette.ts` (whole file) | the store imports six functions from it. Zero imports of its own, so it costs nothing else |
| **MUST take** | `THEME_BOOT` in `src/Document.tsx` (one line) | the old one reads `app-theme` only, so `custom` boots as light-in-dark or dark-in-light |
| **MUST take** | the `@theme inline` block in `styles/index.css` | *already shipped separately* (`acd0ef7`) — see §8. Without it a generated seed leaves 89 utilities on the default theme's hex |
| **MUST fix** | three call sites in `routes/settings/…` + one locale key | compile errors, by design. §7 |
| **MAY skip** | `components/layout/ThemeControls.tsx`, `ThemeStudio.tsx`, their two barrel exports, the `<ThemeControls />` line in `Toolbar.tsx`, 13 of the 14 locale keys, two icon glyphs | none of it is imported by the store or the shell |
| **UNCHANGED** | the four presets, the nineteen variables and their names, every CSS rule, every dependency | §2 |

**Both consoles in this repo are on the pre-feature baseline, and `stores/theme.ts` is byte-identical
in all three** — measured today with `cmp` against `e287c12^:design/src/stores/theme.ts`, and the
`THEME_BOOT` template literal hashes the same in all three as well. That is what makes the store a
straight `cp` rather than a merge **right now**; `stores/` is in none of the sets the shared-layer
`cmp` loop checks, so it is not enforced and the next reader must measure again rather than trust
this paragraph.

---

## 2. What did not change

The reason this list matters is that the request behind the panel came with a constraint —
adjust the theme's colour *content*, delete no element, and do not turn the aurora into a flat
colour — so "what stayed" is a claim someone will want to check.

- **`themes` still holds exactly the four hand-authored presets.** `blue`, `pink`, `purple`, `dark`,
  with the same nineteen values each. Every `Object.keys(themes)` site therefore still means "the
  presets", which is why `ProfileMenu`'s picker (a module-scope `themeOptions: ThemeColor[]`) needed
  no edit at all. What widened is the *active* id, not the record.
- **The nineteen variables are the same nineteen, under the same names.** `--primary`,
  `--primary-rgb`, `--primary-hover`, `--primary-light`, `--secondary`, `--secondary-rgb`,
  `--text-primary|secondary|muted`, `--title-gradient-from|to`, `--aurora-glow-1|2`,
  `--aurora-gradient-1…6`. No variable was added, renamed or dropped, so no component reads
  anything new.
- **No CSS rule changed.** Neither commit touches `styles/index.css` (verified from both file
  lists), which is what keeps that byte-shared sheet byte-shared. The panel's slider knob, its
  colour well and its focus rings are Tailwind arbitrary-selector variants
  (`[&::-webkit-slider-thumb]:…`) *precisely* so no block had to be added to a file that is copied
  into every console.
- **The aurora is never flattened.** A seed produces six distinct lobes — `lobe(0…5)`, each with its
  own hue offset, saturation ratio and lightness — which flow into `--aurora-gradient-1…6` and from
  there through `--field-1…6` untouched. `--page-canvas`, `--field-*` and `--aurora-field` remain
  **set by CSS rules only** (`background-migration.md` §6, §8). The generated theme changes what the
  lobes *are*, not how many there are or who paints them.
- **No dependency was added.** The manifest is still frozen. Material Color Utilities is not
  installed and cannot be; `lib/palette.ts` is the substitute and imports nothing.

---

## 3. `stores/theme.ts` — the parameters that moved

414 lines → 785. The types first, because they are what propagates:

```ts
/** unchanged: the four hand-authored presets, still exactly the keys of `themes` */
export type ThemeColor = 'blue' | 'pink' | 'purple' | 'dark';

/** NEW: what can be ACTIVE. `custom` is not a palette — it is a seed plus a mode */
export type ThemeId = ThemeColor | 'custom';

/** NEW: light/dark/auto, for the generated theme only */
export type ThemeMode = 'light' | 'dark' | 'auto';

interface ThemeConfig {
  id: ThemeId;            // was ThemeColor
  …                       // every other field unchanged
}
```

`ThemeColor` was deliberately kept rather than widened in place. A record keyed on it still means
"the presets"; a variable typed `ThemeId` means "whatever is applied". Conflating the two is what
made this change checkable — see §7.

### New module-level parameters

All of these are the generator's; none of them is read by anything outside this file.

| name | value | what it is |
| --- | --- | --- |
| `DEFAULT_SEED` | `'#3b82f6'` | the default theme's accent, so a fresh panel opens on a colour the app already ships |
| `LOBE_SATURATION_RATIO` | `[0.78, 0.66, 0.66, 0.66, 0.78, 0.88]` | each lobe's saturation as a fraction of the seed's, measured off `blue` and `purple` |
| `LOBE_LIGHTNESS` | `[91, 94, 94, 94, 90, 96]` | already identical in all three shipped light palettes, so this is the design language parameterised, not a new one |
| `LOBE_HUE_OFFSET` | `[0, -25, 8, -40, -2, 6]` | the lobes' hue spread |
| `DARK_LOBE_SATURATION` / `DARK_LOBE_LIGHTNESS` | `[8,9,7,8,6,7]` / `[16,15,17,12,13,11]` | generated for completeness; the dark shell does not read them (see the `dark` preset's own note) |
| `DARK_CANVAS` | `'#111111'` | the flat dark canvas a CSS rule already paints |

### New exports and new reactive graph

- **`generateTheme(seed, dark): ThemeConfig`** — the whole nineteen-variable config from one hex.
  Exported so a downstream app can pre-compute a palette (a build step, a tenant brand colour)
  without mounting anything.
- **`seed()` / `mode()`** — signals, read from `localStorage` at boot.
- **`customDark()`** — memo: `mode === 'dark' || (mode === 'auto' && systemDark())`.
- **`activeConfig()`** — memo, and **this is the important one**: `id === 'custom' ?
  generateTheme(seed(), customDark()) : themes[id]`. It is now the single answer to "what is
  applied", and the DOM-writing effect drives off it rather than off `currentTheme()`.
- **`setSeed(hex)` / `setMode(mode)`** — validate, persist, and **select `custom`** if it is not
  already selected. That last clause is why the panel never has to call `setTheme`.
- **`clearChoice()`** — clears the choice, the seed, the mode and the cached canvas, and returns the
  app to following the OS. **This fills a gap that predates the panel**: no value of the old
  `ThemeColor` meant "no choice", so a reader who had ever touched a swatch was pinned to a mode
  for good and the state a first-time visitor arrives in was unreachable from inside the app. Worth
  taking even with no panel — it is the only correct implementation of a "system default" row.

### The API surface, before and after

```ts
// before
{ currentTheme, setTheme, getThemeConfig, isDark, themes }
// after
{ currentTheme, activeConfig, setTheme, getThemeConfig, isDark, themes,
  seed, mode, setSeed, setMode, clearChoice }
```

Nothing was removed. Three signatures changed, and all three widen safely:

| member | before | after | breaks a caller? |
| --- | --- | --- | --- |
| `currentTheme()` | `ThemeColor` | `ThemeId` | **yes** if the value indexes `themes` or a `Record<ThemeColor, …>` |
| `setTheme(id)` | `(id: ThemeColor)` | `(id: ThemeId)` | no — a parameter widening accepts every existing argument |
| `getThemeConfig()` | `themes[currentTheme()]` | `activeConfig()` | no — same type, and now correct for `custom` |
| `isDark()` | `themes[currentTheme()].dark === true` | `activeConfig().dark === true` | no |

So the whole cost of the widening lands on **reads of `currentTheme()` used as a key**, which is
exactly where you want it: `themes['custom']` is `undefined` at runtime and a type error at build.

---

## 4. Four `localStorage` keys, and why persistence is the INPUTS

| key | value | written by |
| --- | --- | --- |
| `app-theme` | one of `blue pink purple dark custom` | `setTheme`, `setSeed`, `setMode` |
| `app-theme-seed` | `#rrggbb`, lower-cased | `setSeed` |
| `app-theme-mode` | `light` \| `dark` \| `auto` | `setMode` |
| `app-theme-canvas` | `#rrggbb`, the canvas tint | the apply effect, **only** when `id === 'custom'` |

Three are new; `app-theme` is the old one with a fifth legal value. Every read is validated against
a literal list or `/^#[0-9a-f]{6}$/i`, and every read goes through one `readStored()` helper —
private-mode Safari throws on **access**, not on write, so the guard has to wrap the getter.

**material-web.dev's panel stores the OUTPUT; this one stores the INPUTS, and that is forced by this
repo's rules.** The reference panel keeps the finished `:root{…}` string and replays it into a
constructable `CSSStyleSheet`. Here `--page-canvas`, `--field-*` and `--aurora-field` are set by CSS
rules only, so an inline write of a saved sheet would outrank `html.dark`'s own rule and survive a
mode change — a wrong colour that compiles, which is the whole failure class
`background-migration.md` §6 exists to prevent. Two inputs and a cached hex reproduce the palette
instead.

`app-theme-canvas` is the one value that is a **cache, not a fact**. It is written by the store on
every apply and read by the pre-paint script (§5). Deriving it there instead would mean an
sRGB → L\* → OKLab round trip inlined into the `<head>` of every page, kept in step with
`lib/palette.ts` forever, to answer a question the store already answered on the previous visit. A
stale value costs one frame of the wrong tint — the same cost the two hard-coded literals in that
script already carry.

---

## 5. `Document.tsx` — the one rewritten line

`THEME_BOOT` is a single-line IIFE in the `<head>`, and it is the file's only pre-paint work. It
grew from four jobs to six. Before, in effect:

```js
s = localStorage['app-theme'];
d = s === 'dark' || (!s && prefersDark);
html.classList.toggle('dark', d);
if (weChat) html.classList.add('wechat');
meta[theme-color] = d ? '#111111' : '#d8e8f8';
```

After, the two lines that changed:

```js
o = s === 'custom' ? localStorage['app-theme-mode'] : null;
d = s === 'custom' ? (o === 'dark' || (o !== 'light' && prefersDark))
                   : (s === 'dark' || (!s && prefersDark));
…
c = d ? '#111111' : '#d8e8f8';
if (s === 'custom') { v = localStorage['app-theme-canvas'];
  if (/^#[0-9a-f]{6}$/i.test(v)) { c = v; if (!d) html.style.setProperty('--aurora-gradient-1', v); } }
meta[theme-color] = c;
```

Three things a downstream copy must not get wrong:

- **the `custom` branch must not read `s === 'dark'`.** `app-theme` is `custom`, not `dark`, so the
  old test is false for every generated theme and a dark generated theme boots light — the flash
  this script exists to prevent, in the one case that has no CSS fallback.
- **`--aurora-gradient-1` is the only variable this script may set, and only when `!d`.** It is an
  inline write on the root, which is the sanctioned entry point; `--page-canvas`, `--field-1…6` and
  `--aurora-field` are CSS-rules-only. In dark, the canvas is a flat literal a CSS rule already
  paints, so setting the variable there would tint a surface meant to be flat with nothing to undo
  it before the bundle runs. **The `!d` guard is load-bearing.**
- **no gate reads this file.** Not the shared-layer `cmp` loop (it scans `lib`, `components/ui`,
  `styles`), not `check-css`, not `check-locales`. The `wechat` coupling documented above it is held
  by a grep, and so are these four key literals — they are spelled out here *and* in
  `stores/theme.ts`, with nothing checking that the two agree.

A panel-less console still needs this line. It is what makes a seed set by anything — a tenant
brand colour, a build-time default, a future panel — survive the first paint.

---

## 6. `lib/palette.ts` — a new file in the verbatim-shared layer

403 lines, **zero imports**, ten exports: `Hct`, `CHROMA_MAX`, `luminanceFromTone`, `toneFromHex`,
`hctFromHex`, `hexFromHct`, `rgbTripletFromHex`, `hslHueFromHex`, `hexFromHsl`,
`hslSaturationFromHex`, `contrastRatio`. Tone is real CIE `L*`; hue and chroma are OKLCh's; the
public chroma axis is 0–100 and is **not interchangeable with Material's 0–150**.
`theme-generation.md` §4–§5 is the solver and its measured residuals.

Two consequences for a downstream app, both mechanical:

- **`lib/` is one of the three verbatim-shared directories**, so until this file exists in your app
  the repo's `cmp` loop reports `MISSING lib/palette.ts` — which is a `cp`, not a diff to read. Take
  it whether or not you take the panel: the store imports six of its functions.
- **an unreferenced export in this file costs nothing at runtime.** It has no side effects and no
  imports, so Rolldown drops what nothing reaches. If it matters to you, grep the built chunk for a
  function you do not use rather than assuming either way.

---

## 7. The three compile breakages, and the locale key

These are the whole cost of the widening, and they are compile errors on purpose — the alternative
was a theme label silently rendering as `undefined`. In `routes/settings/…`, which is **per-app**
(the route table is the directory), so your file will differ in shape but not in kind:

1. **`Record<ThemeColor, MessageKey>` → `Record<ThemeId, MessageKey>`**, plus the new member.
   `THEME_LABEL` is keyed on the active id, so it must name `custom`:
   ```ts
   const THEME_LABEL: Record<ThemeId, MessageKey> = { …, custom: 'theme.custom' };
   ```
   **This is the one locale key a panel-less console still needs** — the label for a theme the store
   can now report as active. The other 13 belong to the panel (§9).
2. **`themes[themeStore.currentTheme()].swatch` → `themeStore.activeConfig().swatch`.** The
   generated theme has no entry in `themes`, and its swatch is its own computed accent. Any read of
   the form `themes[<the active id>]` is this bug.
3. **an iteration that assumed four.** Here it is `Object.keys(themes) as ThemeColor[]` feeding both
   a sheet and a card grid; it became a `themeIds()` accessor that appends `'custom'` only when it
   is active, with a `themeSwatch(id)` that routes `custom` through `activeConfig()`. A console with
   no panel can keep iterating `themes` and never show a fifth card — the store stays correct
   either way; the reader just has no way back to a generated theme, which is right if there is no
   way to make one.

`ProfileMenu`'s picker needed no change (its list is a module-scope `ThemeColor[]`, and
`setTheme` widened its parameter). Expect the same in your shell.

---

## 8. The sibling prerequisite: `@theme inline`

`acd0ef7` is not part of this feature and is **already in all three apps here**, but it is the
thing that makes a generated theme *visible*, so a project adopting the framework from outside this
repo has to check for it.

The store writes `--primary`, `--primary-hover` and `--text-primary|secondary|muted` inline on the
root. Tailwind generates `bg-primary`, `hover:text-text-primary` and the rest from the `@theme`
**namespace**, which is a different variable — `--color-primary`, declared as a literal and
rewritten by nothing. So the utility half of every one of those tokens meant the *default* theme's
colour in every theme. Measured in the three built sheets: **29 pinned utilities in `design`, 36 in
`lakehouse`, 24 in `idaas`** — including `peer-checked:bg-primary`, i.e. every checked `Checkbox`
and `Radio`. Declaring those five tokens in an `@theme inline` block substitutes the value into
each utility, so `bg-primary/25` emits a `color-mix()` over `var(--primary)` and every variant and
alpha step follows the runtime token with nothing to keep in step.

If your sheet does not have that block, a seed will move the aurora and the text and leave dozens of
accents blue.

---

## 9. What to skip, exactly

| what | where |
| --- | --- |
| the panel's frame | `src/components/layout/ThemeControls.tsx` (94 lines) |
| the panel's controls | `src/components/layout/ThemeStudio.tsx` (408 lines) |
| both barrel exports | `src/components/layout/index.ts` |
| the toolbar mount | one `<ThemeControls />` line + its import in `Toolbar.tsx` |
| 13 locale keys | `theme.controls`, `controlsHint`, `seed`, `hue`, `chroma`, `tone`, `appearance`, `light`, `auto`, `presets`, `reset`, `copy`, `copied` — in `locales/en.ts` **and** every `public/assets/locales/*.json` |
| the second surface | the `<ThemeStudio />` block in the settings route's theme card, and the `settingsHref('appearance','theme')` push it needs |
| two icon glyphs | `light_mode` and `brightness_medium` |

**Keep `theme.custom`.** It is the only key §7 forces.

**Only two glyphs are genuinely the panel's.** Measured against `e287c12^`: `palette`,
`content_copy`, `check` and `dark_mode` were already named elsewhere in `design`'s source, so
dropping the panel removes at most `light_mode` and `brightness_medium` from the cut. Your app's
icon set differs anyway — the font is cut per app from a fresh scan, so run
`node scripts/check-css.mjs` and let the build tell you whether a re-cut is needed rather than
reasoning about byte counts. (`design`'s went 17,312 → 17,576 bytes over this feature.)

**Do not skip the sheet-vs-screen decision if you keep the second surface.** `3fd8011` deleted the
`ActionSheet` the phone's theme row used to open and made the row **push** instead. The rule is the
repo's: a first-level *choice* is a sheet, a **form is a screen**, and three sliders plus a colour
well is a form. If you keep a theme row that only picks among presets, the sheet is still right.

---

## 10. Two recipes

### A. The store, no panel — recommended

1. `cp design/src/lib/palette.ts src/lib/`
2. `cp design/src/stores/theme.ts src/stores/` — **`cmp` your current file against
   `git show e287c12^:design/src/stores/theme.ts` first.** Identical means the copy is safe; a diff
   means you have a local change to re-apply on top.
3. Replace `THEME_BOOT` in `src/Document.tsx` with the new literal (§5). It is one line and the
   only thing in that file that changes.
4. Confirm `styles/index.css` has the `@theme inline` block (§8).
5. `npx tsc --noEmit` and fix what it names — that is §7, and it is the whole list.
6. Add `theme.custom` to `locales/en.ts` and to each locale JSON.

You now have: seed and mode persisted, `light`/`dark`/`auto` for a generated theme,
`activeConfig()` as the one answer to "what is applied", `clearChoice()` as a working
system-default, and a boot script that cannot flash the wrong mode. No new UI, no new dependency,
no CSS change.

### B. The panel as well

Add, after A: `ThemeControls.tsx` and `ThemeStudio.tsx` (both `components/layout/`, i.e.
**hand-copied and adapted**, not verbatim — they read stores and reach your `t()`), the two barrel
exports, one `<ThemeControls />` in your `Toolbar`'s desktop cluster, the 13 locale keys in every
locale, and the `<ThemeStudio />` block in your settings route's appearance card.

Two things to check in your own shell rather than assume:

- **`ThemeControls` is desktop-only by construction**, because it lives in the trailing cluster the
  phone shape does not render. If your console forces the traditional bar at every width
  (`phoneShape={false}` — `lakehouse` does this console-wide), that popover *will* appear on a
  393px screen. It fits: `w-80`, and every row inside `ThemeStudio` carries `max-md:` phone
  metrics. But it is then the fourth control on that row, and the settings surface is the better
  one.
- **two mounted copies need no sync mechanism.** Each instance keeps its three axes local and
  re-reads the store only when the seed changes to something *it* did not produce, so a drag in one
  moves the other's thumbs with the store as the single fact. The reason the axes are local at all
  is the gamut: a hex cannot represent every (H, C, T), so a slider that read its position back out
  of the seed would jump backwards under the thumb on every drag past the wall.

---

## 11. The invariants that will bite

- **`--page-canvas`, `--field-1…6` and `--aurora-field` are set by CSS rules only.** The one
  sanctioned inline write in the whole app is the boot script's `--aurora-gradient-1`, guarded by
  `!d`. No gate can see a violation: it is a wrong colour, and a wrong colour compiles.
- **`app-theme-change`'s `detail` can now be `'custom'`.** It is dispatched with `theme.id`, and
  `ThemeId` has five members. Nothing in this repo listens (`design`, `lakehouse` and `idaas` all
  dispatch and none subscribes — measured), but a `switch` over four ids in your own chart or
  canvas code is a silent default branch.
- **The canvas cache is only written for `custom`.** Switching from a generated theme to a preset
  leaves the stale hex in `app-theme-canvas`, and that is correct — the boot script reads it only
  when `app-theme === 'custom'`. `clearChoice()` removes it.
- **The four key literals are spelled twice**, in `stores/theme.ts` and in `Document.tsx`'s
  template literal, with nothing checking that they agree. Rename one and the pre-paint script
  silently stops recognising the theme.
- **`getThemeConfig()` and `isDark()` are the migration-safe reads.** Anything that reaches
  `themes[…]` with a runtime id is the bug §7 is about; anything that calls these two is already
  correct for the generated theme.
- **The panel writes no CSS and touches no DOM.** `stores/theme.ts` owns the only DOM write in the
  app — nineteen `setProperty` calls, the `html.dark` toggle and the `theme-color` meta, which is
  read back from `getComputedStyle(root).backgroundColor` rather than computed. Keep it that way: a
  second writer is how a variable ends up with two owners and one of them wins by source order.

---

## 12. Checklist

```bash
# 1. is your store the file this change was made against?
cmp src/stores/theme.ts <(git -C <this-repo> show e287c12^:design/src/stores/theme.ts) && echo "safe to cp"

# 2. the shared layer, after copying palette.ts — want: nothing
#    (run the loop in the repo-root CLAUDE.md; MISSING is a cp, DIFFERS needs the diff read)

# 3. the widening's blast radius — every one of these must be a compile error or already correct
grep -rn "themes\[" src --include=*.ts --include=*.tsx

# 4. the boot script agrees with the store about the key names
grep -o "app-theme[a-z-]*" src/Document.tsx src/stores/theme.ts | sort -u

# 5. the gates, in this order, building into dist so check-locales means anything
npx tsc --noEmit && npx vite build && node scripts/check-locales.mjs && node scripts/check-css.mjs
```

What none of that can tell you, and what to look at on a device instead: that the aurora still has
six lobes and the canvas still matches the page at the outer 16px (`background-migration.md`'s
one-pixel column), and that a dark generated theme does not flash light on a cold load. Both are
wrong *colours*, and a wrong colour compiles.
