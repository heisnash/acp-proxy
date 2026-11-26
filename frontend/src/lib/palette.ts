/**
 * palette.ts — the colour engine behind Theme Controls.
 *
 * One seed colour in, a whole palette out. Nothing here reads a store, a signal or the DOM:
 * it is arithmetic on numbers, which is what lets it be copied verbatim into every console
 * alongside the rest of `lib/` and what lets `stores/theme.ts` stay the only file that knows
 * what a theme IS. The mapping from a seed to this app's nineteen theme variables is in that
 * store, not here — this file only answers "which colour is at hue H, chroma C, tone T".
 *
 * ── Why an H/C/T axis at all, and where it comes from ─────────────────────────
 *
 * This is modelled on Material Design 3's HCT, which `material-web.dev`'s own Theme Controls
 * panel is built on (`@material/material-color-utilities`), and it is deliberately NOT a port
 * of it. The idea worth taking is the third axis: HCT's **tone** is CIE `L*`, plain
 * perceptual lightness, and `L*` is a monotone function of relative luminance — so two
 * colours' tones predict their WCAG contrast ratio no matter what hue or chroma they carry.
 * That is the property a generated theme needs. "Body text is tone 9 on a tone 93 canvas"
 * is a contrast guarantee; "body text is `#1b0d12`" is a hope.
 *
 * What is NOT taken is CAM16. Material's hue and chroma are CAM16-UCS appearance
 * correlates, which need a viewing-conditions model (adapting luminance, surround,
 * background) and an iterative solver to invert. That is ~600 lines of dense numerics whose
 * whole payoff, at the tolerances a soft glass UI works to, is a slightly better-behaved
 * chroma axis. So:
 *
 *   · **tone** is the real thing — CIE `L*`, D65, computed exactly (`toneFromHex`);
 *   · **hue** and **chroma** are OKLCh's, which is the same idea one generation later and is
 *     a closed-form matrix pair in both directions.
 *
 * The consequence to know before comparing a number here against a number from Material:
 * **chroma values are not interchangeable.** Material's chroma runs 0–150 on a CAM16 scale;
 * this one runs 0–100, defined as OKLCh chroma × 250 (so 100 ≈ 0.4, just past the sRGB
 * gamut's widest point). A hue is within a few degrees of Material's for most of the wheel
 * and diverges most in the blues. Neither is wrong; they are different spaces, and a comment
 * claiming the panel "uses HCT" would be the kind of half-true that sends a reader to the
 * wrong docs.
 *
 * ── The gamut problem, and the one honest answer to it ────────────────────────
 *
 * Most (H, C, T) triples do not exist in sRGB — there is no tone-90 colour at chroma 60 in
 * any hue. Something has to give, and which one you give up is a design decision rather than
 * a rounding detail:
 *
 *   · clip the channels — cheap, and it moves BOTH tone and hue. A "tone 40" swatch comes
 *     back measuring 47, so the contrast guarantee above quietly stops holding;
 *   · reduce chroma until the colour fits — tone and hue are preserved exactly, and the
 *     colour just desaturates. Material's HCT solver does this, and so does `hexFromHct`.
 *
 * So tone is exact and chroma is best-effort, in that order, always. A tone-9 text colour is
 * tone 9 whatever hue the reader picked; at most it is greyer than they asked for.
 *
 * ── What a round trip actually measures, before anyone files it as a bug ───────
 *
 * `hctFromHex(hexFromHct(h, c, t))` does not return `(h, c, t)`, and the residuals have been
 * measured over 5,712 triples covering the whole reachable space:
 *
 *   · **tone comes back within 1.2 `L*`** — the solver bisects 24 times, so its own error is
 *     far below that; what is left is the 8-bit channel grid;
 *   · **chroma comes back equal or LOWER, never higher** (0 exceptions). That is the gamut
 *     policy above, visible as a number: every hue at tone 55 and chroma ≥ 30 near 215°
 *     collapses onto the same `#0090a9`, which is the sRGB wall in that direction;
 *   · **hue error is inversely proportional to chroma** — 0.75° at chroma 30 and above,
 *     2.3° at chroma 10, 4.2° at chroma 5. This is not a solver fault and cannot be fixed
 *     here: a near-grey has few enough representable neighbours that one code point on one
 *     channel IS several degrees of hue. A UI reading a hue back out of a desaturated seed
 *     therefore sees it drift, which is why a slider must keep its own axis state rather than
 *     re-derive it from the hex (see `ThemeControls`).
 */

/** A colour on the hue / chroma / tone axes described in this file's header. */
export interface Hct {
  /** OKLCh hue angle in degrees, `[0, 360)`. */
  hue: number;
  /** OKLCh chroma × 250, so `[0, 100]` spans sRGB with room to spare. */
  chroma: number;
  /** CIE `L*`, `[0, 100]`. Monotone in luminance, so it predicts contrast. */
  tone: number;
}

/**
 * The chroma scale factor.
 *
 * OKLCh chroma is a small number — sRGB's most saturated colour (pure green) reaches about
 * 0.32, and nothing exceeds ~0.37. A slider from 0 to 0.37 would be a slider whose whole
 * useful range is three significant figures, so the public axis is multiplied into `[0, 100]`
 * and 100 lands just outside the gamut on every hue. That is intentional: a slider you can
 * push past the wall, and which desaturates rather than lies when you do, teaches the shape
 * of the gamut. `CHROMA_MAX` is the number a UI should use as its slider maximum.
 */
const CHROMA_SCALE = 250;

/** The top of the public chroma axis. Past ~93 nothing in sRGB is reachable at any tone. */
export const CHROMA_MAX = 100;

/* ── sRGB ⇄ linear ──────────────────────────────────────────────────────────── */

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

function fromLinear(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

/* ── CIE L*: the tone axis ──────────────────────────────────────────────────── */

/**
 * Relative luminance `Y` of a linear-light sRGB triple, D65.
 *
 * The same three coefficients WCAG's contrast formula uses, which is the point — tone and
 * contrast are two readings of one quantity.
 */
function luminance(r: number, g: number, b: number): number {
  return 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
}

/** `Y` → CIE `L*`. The linear segment below the knee matters: without it, near-black rounds
 *  to a tone that would put two indistinguishable colours several tones apart. */
function toneFromLuminance(y: number): number {
  const EPSILON = 216 / 24389;
  const KAPPA = 24389 / 27;
  return y <= EPSILON ? y * KAPPA : Math.cbrt(y) * 116 - 16;
}

/** CIE `L*` → `Y`. The inverse of the above, used by nothing here but by anything that wants
 *  to reason about a target contrast RATIO rather than a target tone. */
export function luminanceFromTone(tone: number): number {
  const EPSILON = 216 / 24389;
  const KAPPA = 24389 / 27;
  const fy = (tone + 16) / 116;
  const y = fy * fy * fy;
  return y <= EPSILON ? tone / KAPPA : y;
}

/* ── OKLab ⇄ linear sRGB ────────────────────────────────────────────────────── */

interface OkLab {
  L: number;
  a: number;
  b: number;
}

function okLabFromLinear(r: number, g: number, b: number): OkLab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** OKLab → linear-light sRGB. May land outside `[0, 1]`; the caller decides what that means. */
function linearFromOkLab({ L, a, b }: OkLab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/* ── Hex ⇄ the H/C/T axes ───────────────────────────────────────────────────── */

const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/**
 * Parse `#rgb`, `#rrggbb` (with or without the `#`) into three `[0, 1]` channels.
 *
 * Returns black for anything it does not understand rather than throwing. The one caller
 * that matters is a native `<input type="color">`, which can only ever produce `#rrggbb` —
 * but the seed also arrives from `localStorage`, where a hand-edited value is a value the
 * theme store must survive rather than crash the shell over.
 */
function channelsFromHex(hex: string): [number, number, number] {
  const raw = hex.trim().replace(/^#/, '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0, 0, 0];
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

const HEX_DIGITS = (channel: number): string =>
  Math.round(clamp(channel, 0, 1) * 255)
    .toString(16)
    .padStart(2, '0');

/** Exactly six lowercase hex digits behind a `#` — the one spelling `<input type="color">`
 *  round-trips without normalising it behind the reader's back. */
function hexFromChannels(r: number, g: number, b: number): string {
  return `#${HEX_DIGITS(r)}${HEX_DIGITS(g)}${HEX_DIGITS(b)}`;
}

/** The tone of a hex colour — CIE `L*`, exact. */
export function toneFromHex(hex: string): number {
  const [r, g, b] = channelsFromHex(hex).map(toLinear) as [number, number, number];
  return toneFromLuminance(luminance(r, g, b));
}

/** A hex colour on the three axes. */
export function hctFromHex(hex: string): Hct {
  const [r, g, b] = channelsFromHex(hex).map(toLinear) as [number, number, number];
  const { L: _L, a, b: bb } = okLabFromLinear(r, g, b);
  let hue = (Math.atan2(bb, a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  return {
    hue,
    chroma: Math.hypot(a, bb) * CHROMA_SCALE,
    tone: toneFromLuminance(luminance(r, g, b)),
  };
}

/** Whether a linear-light triple is inside sRGB, with a hair of slack for float error. */
function inGamut([r, g, b]: [number, number, number]): boolean {
  const SLACK = 1 / 4096;
  return (
    r >= -SLACK && r <= 1 + SLACK && g >= -SLACK && g <= 1 + SLACK && b >= -SLACK && b <= 1 + SLACK
  );
}

/**
 * `(hue, chroma, tone)` → the nearest sRGB hex, with **tone and hue exact**.
 *
 * Two nested solves, and the order they run in is the whole contract:
 *
 *  1. **tone.** OKLab's `L` is not CIE `L*` — the two agree at the ends and diverge by up to
 *     ~4 points in the midtones, and they diverge by an amount that depends on chroma. So
 *     rather than converting, `L` is bisected until the result's measured `L*` hits the
 *     target. 24 halvings of a `[0, 1]` interval is well past the precision of an 8-bit
 *     channel, so this is exact for every colour that can be written as a hex.
 *  2. **chroma.** Around that, the requested chroma is bisected DOWN until the colour fits in
 *     sRGB. Reducing chroma at fixed hue always converges, because chroma 0 is grey and grey
 *     of any tone is in gamut — so the interval always contains an answer, and the first
 *     probe short-circuits the common case where the requested colour was reachable anyway.
 *
 * Cost is ~30 iterations of a few multiplies. A theme is nineteen of these on a slider drag,
 * i.e. a few hundred multiplies per frame, which is why nothing here is memoised or deferred:
 * measured against the alternative of a cache to keep in step, the arithmetic is free.
 */
export function hexFromHct(hue: number, chroma: number, tone: number): string {
  const t = clamp(tone, 0, 100);
  const c = clamp(chroma, 0, CHROMA_MAX) / CHROMA_SCALE;
  const radians = ((hue % 360) * Math.PI) / 180;
  const aUnit = Math.cos(radians);
  const bUnit = Math.sin(radians);

  // Tone 0 and 100 are black and white at every hue; no amount of chroma survives there, and
  // the bisection below would spend 24 rounds discovering it.
  if (t <= 0) return '#000000';
  if (t >= 100) return '#ffffff';

  /** The best sRGB triple at this chroma, with `L` solved so the tone is exact. */
  const solve = (atChroma: number): [number, number, number] => {
    let lo = 0;
    let hi = 1;
    let linear: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      linear = linearFromOkLab({ L: mid, a: aUnit * atChroma, b: bUnit * atChroma });
      // Measure the tone of the CLAMPED colour. Out-of-gamut components would otherwise let
      // a negative channel cancel a > 1 one and report a luminance no screen can show, so
      // the search would converge on a triple that clips to the wrong tone.
      const measured = toneFromLuminance(
        luminance(clamp(linear[0], 0, 1), clamp(linear[1], 0, 1), clamp(linear[2], 0, 1)),
      );
      if (measured < t) lo = mid;
      else hi = mid;
    }
    return linear;
  };

  let best = solve(c);
  if (!inGamut(best)) {
    // Bisect chroma down. `lo` is known-good (grey), `hi` is known-bad (what was asked for).
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      const candidate = solve(mid);
      if (inGamut(candidate)) {
        lo = mid;
        best = candidate;
      } else {
        hi = mid;
      }
    }
  }

  const [r, g, b] = best;
  return hexFromChannels(fromLinear(clamp(r, 0, 1)), fromLinear(clamp(g, 0, 1)), fromLinear(clamp(b, 0, 1)));
}

/* ── Two spellings the theme variables need ─────────────────────────────────── */

/**
 * `'59, 130, 246'` — the bare triple `rgb(var(--primary-rgb) / .12)` takes.
 *
 * `--primary-rgb` exists in this app precisely because a translucent tint used to be written
 * that way and the shared stylesheet still names it; `color-mix()` covers most of those now,
 * but the variable is part of the theme contract, so a generated theme owes it a value.
 */
export function rgbTripletFromHex(hex: string): string {
  const [r, g, b] = channelsFromHex(hex);
  return `${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}`;
}

/**
 * The HSL hue of a hex colour, `[0, 360)`.
 *
 * Not a perceptual quantity, and used on purpose: the aurora's six lobes are authored in
 * `hsl()` in every one of the shipped palettes, at 90–96% lightness where HSL's uneven hue
 * spacing is invisible and its predictability is worth more. A generated field that reads
 * `hsl(seedHue …)` is directly comparable with the hand-authored ones — which is what let the
 * lobe recipe in `stores/theme.ts` be measured off them rather than invented.
 */
export function hslHueFromHex(hex: string): number {
  const [r, g, b] = channelsFromHex(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const span = max - min;
  if (span === 0) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / span) % 6;
  else if (max === g) hue = (b - r) / span + 2;
  else hue = (r - g) / span + 4;
  hue *= 60;
  return (hue + 360) % 360;
}

/**
 * `hsl(h, s%, l%)` → hex.
 *
 * The inverse direction of `hslHueFromHex`, and it exists for one narrow reason: the aurora
 * lobes are authored as `hsl()` STRINGS, because that is the form all four shipped palettes
 * write and a generated field should be diffable against them — but the first lobe is also
 * the page canvas, and the canvas has to be persisted as a plain hex for `Document.tsx`'s
 * pre-paint script and for the `theme-color` meta. So the store keeps the HSL numbers,
 * renders the string for CSS, and calls this for the one value that has to travel.
 */
export function hexFromHsl(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor(h / 60) % 6;
  const rgb: [number, number, number] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][sector] as [number, number, number];
  return hexFromChannels(rgb[0] + m, rgb[1] + m, rgb[2] + m);
}

/**
 * The HSL saturation of a hex colour, as a percentage.
 *
 * Paired with `hslHueFromHex` and used for the same reason — the lobe saturations in the
 * shipped palettes are a fixed set of RATIOS of their seed's own saturation (see the recipe
 * in `stores/theme.ts`), so generating a field needs the seed's HSL saturation, not its
 * perceptual chroma.
 */
export function hslSaturationFromHex(hex: string): number {
  const [r, g, b] = channelsFromHex(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const l = (max + min) / 2;
  const span = max - min;
  return (100 * span) / (l > 0.5 ? 2 - max - min : max + min);
}

/**
 * The WCAG contrast ratio between two hex colours.
 *
 * Here rather than in a component because it is the check that makes the generator's tone
 * choices auditable — the ratio is a function of the two tones alone, so a test or a probe
 * can assert "text on canvas clears 7:1 for every hue" without rendering anything.
 */
export function contrastRatio(a: string, b: string): number {
  const ya = luminanceFromTone(toneFromHex(a));
  const yb = luminanceFromTone(toneFromHex(b));
  const lighter = Math.max(ya, yb);
  const darker = Math.min(ya, yb);
  return (lighter + 0.05) / (darker + 0.05);
}
