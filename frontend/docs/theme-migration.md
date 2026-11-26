# Migrating a theme into a console

**Which of the two files you want:** if what you are moving is a BACKGROUND — a canvas colour, the
aurora field, the envelope that holds its edges — it is
[`background-migration.md`](background-migration.md), which is self-contained and needs no theme
system at all; this file is for moving a THEME, i.e. a palette of nineteen tokens and the per-app
`stores/theme.ts` that publishes them.

The two were one document once, and the background half is the larger of the two and the part another
project can use without having themes. What is left here is the palette half: one file, one `cp`, and
one case — a console that has added a theme of its own — where the `cp` is wrong and there is a
decision to make instead.

The register is [`porting-the-shell.md`](porting-the-shell.md)'s: which files are a `cp`, what a blind
copy destroys, and the traps that cost a round each. Every number below was measured in this repo;
§5 is the list of things nobody has checked.

---

## 1. What a theme is, and what the background pass changed about it

A theme here is a **fixed set of nineteen CSS variables** — `--primary`, the `--text-*` family, the
two `--aurora-glow-*` and the six `--aurora-gradient-*` — written to the root by `stores/theme.ts`,
one set per palette, in a deliberately uniform loop with no per-theme branch. Because every component
reads the variables and none of them reads a palette, a new palette needs no component changes.
`dark` additionally toggles `html.dark`.

The background pass that produced these two documents changed **no palette value**. Its effect on
this file was comments only:

| file | kind of change | how much |
| --- | --- | --- |
| `src/stores/theme.ts` | comments only. **No palette value moved.** | 0 values |

What it changed *about* the palettes is which stop carries an obligation. The canvas colour used to
read `--aurora-gradient-2`, then stop 1, because stop 1 is the field's floor: the envelope holds the
outer 16px of the screen at exactly that value, at full alpha, top and bottom.

**Nothing reads a palette stop for the canvas colour any more.** A single CSS token,
`--page-canvas`, is the page's colour, and in the light palettes it resolves *through* stop 1 — so the
obligation on stop 1 is unchanged, and it is now one indirection away from every consumer. In `dark`
it is a literal, `#111111`, because dark has no field. The token exists because reading a stop
directly was a live defect and not merely an inelegance: `stores/theme.ts` writes its palette
variables **inline on the root**, an inline custom property beats every stylesheet rule, and `dark`
still publishes the retired charcoal field's stops — so four route fills that named stop 1 to obtain
the page colour got `rgb(44, 41, 38)` in dark. The consequence for this file is a rule:
**`stores/theme.ts` must never write `--page-canvas`.** An inline write would outrank `html.dark`'s
declaration and put that defect straight back.

The derivation, the invariants, the token's declaration and call sites, and the migration procedure
for all of it are in [`background-migration.md`](background-migration.md) §1 and §6 — this file does
not restate them, and a palette question that turns out to be a background question belongs there.

---

## 2. `stores/theme.ts` — a `cp`, unless the console has added a theme

This file is nominally per-app: it owns the four palettes, and a console is entitled to its own.
Measured today, it is **byte-identical in all three Solid apps** — `design`'s committed copy against
both consoles' working copies, `cmp`-clean. So a `cp` is correct *for the consoles as they stand*.

Because the change is comments only, a console that skips this file is **not broken** — it is merely
missing the three explanations that stop the next reader from "cleaning up":

- **`dark.auroraGradient1…6` are now unread by the shell and are kept anyway.** They are still
  written to the root as `--aurora-gradient-1…6`; nothing consults them there, because
  `html.dark .aurora` is a flat fill. Three reasons not to delete them: a theme is a fixed set of
  nineteen variables, the write loop is deliberately uniform with no per-theme branch, and the
  charcoal aurora is a design decision that has been reversed before. **The cost of keeping them was
  a shipped defect and is now paid for by a token**: `dark`'s
  `auroraGradient1: 'hsla(30, 8%, 16%, 1)'` measures `rgb(44, 41, 38)` against a page that paints
  `rgb(17, 17, 17)`, and because the store writes it INLINE on the root it beat every stylesheet rule
  — so four route fills that named it to obtain the page colour were wrong in dark. The fix is
  `--page-canvas`, which nothing in this store may write; both halves are
  [`background-migration.md`](background-migration.md) §6.
- **`auroraGlow1/2` are a different case and are still live** — `.aurora-blobs`,
  `.gradient-text-animated` and `.btn-cta-gradient` read them. Do not sweep them out with the six.
- **The `theme-color` sync reads the colour back off the root** rather than restating it, which is why
  no literal in this store can drift from the stylesheet — and why the root must keep painting a
  colour in every mode. The root is painted by ONE rule in both modes now, reading `--page-canvas`, so
  the invariant has become "every mode declares that token, to a colour that resolves":
  `background-migration.md` §5.

**`dark` is a theme, not a mode**, and that is what licenses its flat page. It is a fifth parallel
palette rather than a layer over the other four, so it is allowed a different backdrop; the flat fill
is the operator's call, not a bug fix. Mechanically it buys a dark status band and rubber-band region
that are correct by construction — one colour everywhere means no edge to disagree with and no seam to
hide. The stylesheet side of that is three declarations plus a pseudo rule, and the count is a trap:
`background-migration.md` §1.

### If the console HAS added a theme

Do not `cp`. Port the three comment blocks by hand, and then do the one thing the template cannot do
for you: **give the new palette a stop 1 that is a defensible page floor.** It is the value the
reader's status bar takes and the value the outer 16px of every screen is held at, because
`--page-canvas` resolves through it. If the new theme turns the field OFF — the shape `dark` uses —
stop 1 is not the mechanism at all: that theme needs its own `--page-canvas` declaration in a
stylesheet rule, next to `html.dark`'s, and the palette's stops then describe a field nothing paints
(`background-migration.md` §6.3). Either way the colour is one declaration, never two.

A palette whose stop 1 was chosen as "one of six lobe colours" is not automatically a floor. The
template's three light stops 1 are `hsl(210, 70%, 91%)`, `hsl(336, 83%, 91%)` and `hsl(263, 70%, 91%)`
— the darkest and most saturated member of each palette rather than the palest. Verified: blue's
renders `#d8e8f8`.

Two constraints on that value, both from the ramp that reads it: it must be **opaque** (a translucent
floor puts the browser canvas back behind it) and a **real colour, not a system keyword** (`Canvas`
follows `color-scheme` and so moves underneath the envelope, whose `rgb(from …)` needs something
resolvable). If the new palette is achromatic, `design-lite/public/backgrounds/README.md` §"Deriving
`grey`" is the worked example of building six stops around a neutral floor, with the measurements that
say what may be changed about them.

---

## 3. Proving it: `cmp` for the copy, `diff` for the exemption

The copy is proved with `cmp`, not by reading the diff:

```bash
cmp -s design/src/stores/theme.ts <app>/src/stores/theme.ts && echo IDENTICAL
```

Silence plus `IDENTICAL` is the whole result. If it differs, `diff <console> <template> | grep -c
'^[<>]'` is the cheap classifier `CLAUDE.md` prescribes: a handful of lines inside a `/** */` is
comment drift, a hundred-plus is a port that has not happened, and a one-line change buried in a
guard is the dangerous case. A console that has legitimately added a theme will show as a
palette-sized diff and belongs to §2's second half rather than to a `cp`.

Note that `stores/theme.ts` is **not** in the `cmp` loop `CLAUDE.md` publishes — that loop scans
`lib`, `components/ui` and `styles` only, so it is silent about this file. Run the single `cmp` above
explicitly. The loop itself, its load-bearing `-f` test and the warning that a console can be mid-port
while you measure are in [`background-migration.md`](background-migration.md) §9.

---

## 4. Verification

A palette change is a colour change, so the gates cannot see a wrong one:
`npx tsc --noEmit`, `npx vite build`, `node scripts/check-css.mjs`, `node scripts/check-locales.mjs`
— as FILES, because every app's `package.json` is frozen, and **in that order, because the last two
read `dist/` and lie before a build**. Run on the template with this change in place, all four are
green: `check-css` 18 assertions over 1 sheet, 154,759 bytes at 39% of its 400,000-byte tripwire;
`check-locales` clean, 494 keys plus 53 inline `tr()` keys.

What actually proves a palette is the one-pixel column, per theme, in
[`background-migration.md`](background-migration.md) §8 — which is also where the four themes'
measured canvas colours are tabulated. A green build proves only that the change did not break
something else.

---

## 5. What is known NOT to be verified

- **`stores/theme.ts` was `cp`-clean across all three apps when this was written.** If a console has
  since added a theme, §2's second half applies and has not been exercised by anyone.
- **The dark palette's six stops still do not equal anything the shell paints, and they are still
  written to the root.** That is now harmless rather than a defect, because nothing reads them for the
  page colour — see [`background-migration.md`](background-migration.md) §6 for the token that made it
  harmless, and for the one rule it imposes on this store (never write `--page-canvas` from JS). What
  nobody has checked is whether any OTHER consumer of `--aurora-gradient-*` exists in a console; the
  grep is §6's, run per app.
- Everything measured here was measured on Chromium, and no palette has been checked on iOS hardware.
  The engine-specific caveats are `background-migration.md` §10.

---

## 6. The order

1. `cp design/src/stores/theme.ts <app>/src/stores/theme.ts` — comments only — **unless** the console
   has added a theme, in which case port the three comment blocks by hand and give the new palette a
   defensible stop 1 (§2).
2. `cmp -s` the two copies and expect silence (§3).
3. If you are also moving the background — the stylesheet, `Document.tsx`'s two literals, the
   `routes/` call sites, the one-pixel column — follow
   [`background-migration.md`](background-migration.md) §11, which is the longer half of the job.
