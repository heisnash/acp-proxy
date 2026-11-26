import { createEffect, createMemo, createRoot, createSignal, onCleanup } from 'solid-js';
import {
  hctFromHex,
  hexFromHct,
  hexFromHsl,
  hslHueFromHex,
  hslSaturationFromHex,
  rgbTripletFromHex,
} from '@/lib/palette';

/**
 * Theme store — four standalone presets, plus one generated from any seed colour.
 *
 * `blue`, `pink` and `purple` are light accent themes; `dark` is the dark theme. Selecting
 * `dark` adds `html.dark`, which is what switches the ~119 inversion rules in
 * `styles/index.css` over to dark glass surfaces and near-white text; selecting any light
 * theme removes it.
 *
 * The fifth id is `custom`, and it is not a palette — it is a SEED plus a mode, from which
 * `generateTheme()` computes the same nineteen variables the presets state literally. That
 * is what `Toolbar`'s Theme Controls panel drives, and the split is deliberate: `themes`
 * below still holds exactly the four hand-authored palettes, so every `Object.keys(themes)`
 * call site keeps meaning "the presets" and no caller has to filter a synthetic entry out of
 * a picker.
 *
 * ── What a theme is allowed to be ─────────────────────────────────────────────
 *
 * A theme is **nineteen CSS variables on `<html>` and nothing else**. No component reads
 * `themeStore`, no component branches on the active theme, and adding a fifth palette
 * touches this file only. That is the property worth protecting: the moment one component
 * asks "am I in dark mode?" in JavaScript, every future theme has to be taught about that
 * component. Two things legitimately cannot be expressed as a variable and are handled
 * here rather than leaking outward — the `html.dark` class, and iOS's `theme-color` meta.
 *
 * ── The v2 rewrite: state in, DOM out, one direction ──────────────────────────
 *
 * v1 had an `applyTheme()` called from THREE places — `setTheme()`, `initTheme()`, and the
 * media-query listener — each of which also had to remember to fire the
 * `app-theme-change` event afterwards. Two of the three did; `initTheme` did not, which
 * was correct but only by luck of ordering. And `initTheme()` was an imperative call the
 * mount file had to make in the right position, which v2 has no mount file to hold.
 *
 * So the DOM write is a single `createEffect` over the derived theme. Nothing calls
 * `applyTheme`; changing the signal IS applying the theme, and boot is just the effect's
 * first run. There is no `initTheme()` to forget to call and no third path to keep in step.
 *
 * ── "An explicit choice wins over the OS" is now structural ───────────────────
 *
 * v1 held one signal for the active theme and re-read `localStorage` inside the media-query
 * handler to decide whether it was allowed to move — a guard that has to be remembered by
 * every future writer of that handler. Here there are two independent inputs and a memo:
 *
 *     chosen ?? (systemDark ? 'dark' : 'blue')
 *
 * `chosen` is null until someone picks a dot. Following the OS is what happens when there
 * is no choice, rather than something a guard permits, so the rule cannot be broken by
 * adding another writer. It also makes the OS-follow live for free — the memo recomputes
 * when the media query flips, and the effect applies it.
 *
 * Persistence stays in `setTheme` alone, and that asymmetry is the point: only an explicit
 * choice is written, so following the OS never accidentally freezes the theme at whatever
 * the OS happened to be on the first visit.
 */

/** The four hand-authored presets. Still exactly the keys of `themes`. */
export type ThemeColor = 'blue' | 'pink' | 'purple' | 'dark';

/**
 * What can be ACTIVE — a preset, or the generated theme.
 *
 * Widened from `ThemeColor` rather than folded into it, so the two questions stay separate:
 * `ThemeColor` is "which palette", `ThemeId` is "what is on screen". A `Record<ThemeColor, …>`
 * lookup keyed by the active id is therefore a compile error, which is exactly what happened
 * to the three call sites in `routes/settings/` and is the failure mode this file's header has
 * always asked for.
 */
export type ThemeId = ThemeColor | 'custom';

/**
 * How a generated theme decides between light and dark.
 *
 * `auto` follows the OS, live. The presets do not need this — a preset IS its mode, which is
 * why `dark` is a theme here rather than a switch — but a seed colour is mode-agnostic, so
 * "use #ee2b6c" and "use it dark" are two independent facts.
 */
export type ThemeMode = 'light' | 'dark' | 'auto';

export interface ThemeConfig {
  id: ThemeId;
  /** Display label, shown in the theme picker tooltip. */
  name: string;
  /** Colour of the selector dot in the profile dropdown. */
  swatch: string;
  /** True for dark-canvas themes (toggles `html.dark`). */
  dark?: boolean;
  // Primary colours
  primary: string;
  primaryRgb: string;
  primaryHover: string;
  primaryLight: string;
  // Secondary colours
  secondary: string;
  secondaryRgb: string;
  // Text colours
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  // Title gradient colours (from → to)
  titleGradientFrom: string;
  titleGradientTo: string;
  // Aurora glow colours
  auroraGlow1: string;
  auroraGlow2: string;
  // Aurora gradient colours
  auroraGradient1: string;
  auroraGradient2: string;
  auroraGradient3: string;
  auroraGradient4: string;
  auroraGradient5: string;
  auroraGradient6: string;
}

/**
 * The palettes. Copied verbatim from v1 — these are DESIGN values, and re-deriving them
 * would change the product rather than migrate it.
 *
 * `primaryRgb`/`secondaryRgb` exist alongside the hex because `rgb(var(--primary-rgb) / .12)`
 * is how a translucent tint is written from a variable; `color-mix()` covers most of those
 * now, but the pair is what the shared stylesheet already names.
 */
export const themes: Record<ThemeColor, ThemeConfig> = {
  // Blue — the default theme
  blue: {
    id: 'blue',
    name: 'Blue',
    swatch: '#3b82f6',
    primary: '#3b82f6',
    primaryRgb: '59, 130, 246',
    primaryHover: '#2563eb',
    primaryLight: '#60a5fa',
    secondary: '#bfdbfe',
    secondaryRgb: '191, 219, 254',
    textPrimary: '#0f172a',
    textSecondary: '#334155',
    textMuted: '#64748b',
    titleGradientFrom: '#0f172a',
    titleGradientTo: '#3b82f6',
    auroraGlow1: '#93c5fd',
    auroraGlow2: '#a5f3fc',
    auroraGradient1: 'hsl(210, 70%, 91%)',
    auroraGradient2: 'hsla(200, 60%, 94%, 1)',
    auroraGradient3: 'hsl(215, 60%, 94%)',
    auroraGradient4: 'hsla(190, 60%, 94%, 1)',
    auroraGradient5: 'hsla(210, 70%, 90%, 1)',
    auroraGradient6: 'hsla(205, 80%, 96%, 1)',
  },

  // Pink
  pink: {
    id: 'pink',
    name: 'Pink',
    swatch: '#ee2b6c',
    primary: '#ee2b6c',
    primaryRgb: '238, 43, 108',
    primaryHover: '#d6265f',
    primaryLight: '#f472b6',
    secondary: '#f5d0dc',
    secondaryRgb: '245, 208, 220',
    textPrimary: '#1b0d12',
    textSecondary: '#5f303f',
    textMuted: '#9a4c66',
    titleGradientFrom: '#1b0d12',
    titleGradientTo: '#ee2b6c',
    auroraGlow1: '#ffc8dd',
    auroraGlow2: '#bde0fe',
    auroraGradient1: 'hsl(336, 83%, 91%)',
    auroraGradient2: 'hsla(250, 60%, 94%, 1)',
    auroraGradient3: 'hsl(339, 74%, 94%)',
    auroraGradient4: 'hsla(280, 60%, 94%, 1)',
    auroraGradient5: 'hsla(335, 80%, 90%, 1)',
    auroraGradient6: 'hsla(340, 100%, 96%, 1)',
  },

  // Purple
  purple: {
    id: 'purple',
    name: 'Purple',
    swatch: '#8b5cf6',
    primary: '#8b5cf6',
    primaryRgb: '139, 92, 246',
    primaryHover: '#7c3aed',
    primaryLight: '#c4b5fd',
    secondary: '#ddd6fe',
    secondaryRgb: '221, 214, 254',
    textPrimary: '#1e1b4b',
    textSecondary: '#4c3d8f',
    textMuted: '#7c6bb5',
    titleGradientFrom: '#1e1b4b',
    titleGradientTo: '#8b5cf6',
    auroraGlow1: '#c4b5fd',
    auroraGlow2: '#a5b4fc',
    auroraGradient1: 'hsl(263, 70%, 91%)',
    auroraGradient2: 'hsla(240, 60%, 94%, 1)',
    auroraGradient3: 'hsl(270, 60%, 94%)',
    auroraGradient4: 'hsla(250, 60%, 94%, 1)',
    auroraGradient5: 'hsla(263, 70%, 90%, 1)',
    auroraGradient6: 'hsla(270, 80%, 96%, 1)',
  },

  /*
   * Dark — a standalone theme, not a modifier on another one. Accent is the dark
   * systemBlue (#0A84FF); the text variables are near-white HIG label colours. The dark
   * glass surfaces themselves come from the `html.dark` rules in `styles/index.css`, so
   * nothing here describes a surface. Dark is one palette rather than four, which is why
   * `Document.tsx`'s pre-paint script can hardcode one dark canvas colour.
   *
   * **`auroraGradient1…6` below are UNREAD by the shell, and are kept anyway.** The dark
   * theme's page is now FLAT — `--page-canvas`, `#111111`: `html.dark .aurora` in
   * `styles/index.css` is a solid fill with `background-image: none`, and the two drifting
   * glow pseudos are switched off with it. (There used to be a second such rule, `html.dark
   * .aurora-page`, because the landing page painted its own copy of the field over body's;
   * that element paints no background at all now, so the flat dark fill has one home.)
   * So the six values are still written to the root as `--aurora-gradient-1…6` and nothing
   * consults them there.
   *
   * **Unread is not harmless, and they have already misled a call site.** These six are
   * written INLINE on the root, so they resolve in dark to the removed charcoal aurora's
   * stops — and four fills in `routes/` were naming `--aurora-gradient-1` in order to get
   * "the colour the page paints at this edge", which in dark it no longer is. That is what
   * `--page-canvas` exists for: anything that wants the canvas colour reads that token, and
   * nothing outside the aurora's own gradients should name a stop.
   *
   * They stay for three reasons: a theme is a fixed set of nineteen variables and dropping
   * six of them for one palette would make `ThemeConfig` partial; the write loop in the
   * effect below is uniform and a per-theme branch in it is exactly the "one component
   * asks am I dark" leak this file's header exists to prevent; and the charcoal aurora is
   * a design decision that has been reversed before. Deleting the values is the change to
   * make only if the whole `auroraGradient*` family goes.
   *
   * `auroraGlow1/2` are a DIFFERENT case and are still live: `.aurora-blobs` (the landing
   * hero's drifting depth), `.gradient-text-animated` and `.btn-cta-gradient` all read
   * them, and none of those is the page backdrop.
   */
  dark: {
    id: 'dark',
    name: 'Dark',
    swatch: '#3a3a3c',
    dark: true,
    primary: '#0a84ff',
    primaryRgb: '10, 132, 255',
    primaryHover: '#409cff',
    primaryLight: '#64b5ff',
    secondary: '#2c2c2e',
    secondaryRgb: '44, 44, 46',
    textPrimary: '#e9e9e9',
    textSecondary: '#a2a2a2',
    textMuted: '#a2a2a2',
    titleGradientFrom: '#e9e9e9',
    titleGradientTo: '#0a84ff',
    auroraGlow1: 'hsl(40, 6%, 42%)',
    auroraGlow2: 'hsl(220, 7%, 38%)',
    auroraGradient1: 'hsla(30, 8%, 16%, 1)',
    auroraGradient2: 'hsla(220, 9%, 15%, 1)',
    auroraGradient3: 'hsla(40, 7%, 17%, 1)',
    auroraGradient4: 'hsla(210, 8%, 12%, 1)',
    auroraGradient5: 'hsla(30, 6%, 13%, 1)',
    auroraGradient6: 'hsla(225, 7%, 11%, 1)',
  },
};

/* ────────────────────────────────────────────────────────────────────────────
 * The generated theme
 * ────────────────────────────────────────────────────────────────────────────
 *
 * `generateTheme(seed, dark)` answers the same question the four objects above answer
 * literally: what are the nineteen variables? Everything downstream is unchanged — the
 * effect writes a `ThemeConfig` and does not care whether it was authored or computed.
 *
 * ── Why tones, and why these tones ────────────────────────────────────────────
 *
 * Every accent, text and glow value is `hexFromHct(hue, chroma, TONE)`, and the tone is the
 * design decision. Tone is CIE `L*` (see `lib/palette.ts`), so it is monotone in luminance —
 * which means a tone is a **contrast promise** that survives any hue the reader picks, and a
 * hex is not. The alternative, scaling a hand-picked palette's channels toward a new hue,
 * produces a theme that looks right for hues near the original and illegible near yellow,
 * where the same channels carry twice the luminance.
 *
 * The numbers are MEASURED off the three shipped light palettes and the shipped dark one
 * rather than chosen, so a generated theme sits in the same product as the presets. `#3b82f6`
 * as a seed reproduces something very close to `blue`, which is the check that matters.
 *
 * ── Where this differs from Material's scheme generation ──────────────────────
 *
 * `material-web.dev`'s panel feeds its seed to `SchemeContent`, which derives five tonal
 * palettes and reads 39 role tokens off fixed tone stops (primary = tone 40 light / 80 dark,
 * and so on). The idea is the same and two things are not:
 *
 *  · **there are nineteen variables here, not thirty-nine**, and they are not roles. This
 *    app's contract is `--primary`, `--text-muted`, `--aurora-gradient-4`; there is no
 *    `on-primary-container`, because the glass surfaces come from the stylesheet's own alpha
 *    washes rather than from opaque role fills. A port of the role set would add twenty
 *    variables nothing reads;
 *  · **chroma is kept, not normalised.** `SchemeContent` is the "fidelity" variant precisely
 *    because it preserves the seed's chroma where `SchemeTonalSpot` clamps to 36; the same
 *    choice is made here, for the same reason — a reader who picks a muted seed asked for a
 *    muted theme. `hexFromHct`'s gamut mapping is what keeps that safe: it gives chroma up
 *    before it gives tone up, so the promise above holds even when the request cannot.
 *
 * ── The aurora, which is the part with a real constraint ──────────────────────
 *
 * The six lobes are authored in `hsl()`, matching the presets exactly in form, and their
 * SATURATIONS turned out to be a fixed set of ratios of the seed's own HSL saturation. That
 * is not a guess — `blue` and `purple` are reproduced to the percentage point by
 * `seedSaturation × [0.78, 0.66, 0.66, 0.66, 0.78, 0.88]` (91% → 71/60/60/60/71/80 against a
 * shipped 70/60/60/60/70/80; 90% → 70/59/59/59/70/79 against 70/60/60/60/70/80). `pink` is
 * hand-punched above the ratio and stays as authored. The lightnesses are simply IDENTICAL in
 * all three presets — `[91, 94, 94, 94, 90, 96]` — so they are a constant here too.
 *
 * A grey seed therefore yields a grey field rather than a flat fill, which is the same shape
 * `html.wechat` ships deliberately. **The field is never replaced by a solid colour**: six
 * distinct stops go out for every seed, `--field-1…6` pick them up through the stylesheet's
 * own rules, and `.aurora`'s radial stack is untouched.
 */

/** The seed a fresh Theme Controls panel opens on — the default theme's accent. */
export const DEFAULT_SEED = '#3b82f6';

/** Lobe saturation as a fraction of the seed's, measured off `blue` and `purple`. */
const LOBE_SATURATION_RATIO = [0.78, 0.66, 0.66, 0.66, 0.78, 0.88] as const;

/** Lobe lightness, identical in all three shipped light palettes. */
const LOBE_LIGHTNESS = [91, 94, 94, 94, 90, 96] as const;

/**
 * Lobe hue offsets from the seed's HSL hue.
 *
 * Lobes 1, 3, 5 and 6 sit on the seed; 2 and 4 swing to a neighbour, which is what makes the
 * field shimmer rather than read as one wash. The shipped palettes disagree about how far —
 * `blue` swings −17/−27, `purple` −18/−8, `pink` a dramatic −90/−60 — so these are the middle
 * of that range rather than any one palette's.
 */
const LOBE_HUE_OFFSET = [0, -25, 8, -40, -2, 6] as const;

/** Dark-mode lobes. Unread by the shell (see the `dark` preset's note) and generated anyway,
 *  because the write loop in the effect is uniform and a per-theme branch in it is the leak
 *  this file exists to prevent. Shaped after the shipped dark values. */
const DARK_LOBE_SATURATION = [8, 9, 7, 8, 6, 7] as const;
const DARK_LOBE_LIGHTNESS = [16, 15, 17, 12, 13, 11] as const;

/** Which of the six lobes. A union, not `number` — see `lobe()` below. */
type LobeIndex = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * Build a full `ThemeConfig` from a seed hex and a mode.
 *
 * Pure, and exported so a probe or a test can assert the contrast of what it produces
 * (`contrastRatio` in `lib/palette.ts`) without mounting anything.
 */
export function generateTheme(seed: string, dark: boolean): ThemeConfig {
  const { hue, chroma } = hctFromHex(seed);
  const hslHue = hslHueFromHex(seed);
  const hslSaturation = hslSaturationFromHex(seed);

  /** Text carries a trace of the accent — measurably so in `purple`'s `#1e1b4b` — but a
   *  fraction of it, and capped, or a saturated seed tints body copy. */
  const textChroma = Math.min(chroma * 0.4, 16);

  /**
   * One radial lobe of the aurora field, as the `hsl()` string the presets write.
   *
   * The index is a literal union rather than `number` so the tuple lookups resolve without
   * `noUncheckedIndexedAccess` handing back `string | undefined` — which would have compiled
   * into six `undefined%` stops, i.e. an invalid gradient and a page with no field. The one
   * failure this generator could plausibly have had, caught by the type.
   */
  const lobe = (index: LobeIndex): string => {
    const hue360 = Math.round((((hslHue + LOBE_HUE_OFFSET[index]) % 360) + 360) % 360);
    const saturation = dark
      ? DARK_LOBE_SATURATION[index]
      : Math.round(Math.min(100, hslSaturation * LOBE_SATURATION_RATIO[index]));
    const lightness = dark ? DARK_LOBE_LIGHTNESS[index] : LOBE_LIGHTNESS[index];
    return `hsl(${hue360}, ${saturation}%, ${lightness}%)`;
  };

  const primary = hexFromHct(hue, chroma, dark ? 56 : 53);
  const textPrimary = dark
    ? hexFromHct(hue, 0, 92)
    : hexFromHct(hue, Math.min(textChroma, 12), 8.7);

  return {
    id: 'custom',
    name: 'Custom',
    swatch: primary,
    dark: dark || undefined,

    primary,
    primaryRgb: rgbTripletFromHex(primary),
    primaryHover: hexFromHct(hue, chroma, dark ? 63 : 46),
    primaryLight: hexFromHct(hue - 8, chroma * 0.72, dark ? 71 : 70),

    // Dark's `--secondary` is a neutral SURFACE (`#2c2c2e`), not a tint of the accent, which
    // is why the chroma goes to zero here rather than merely down.
    secondary: dark ? hexFromHct(hue, 0, 18) : hexFromHct(hue, chroma * 0.25, 87),
    secondaryRgb: rgbTripletFromHex(dark ? hexFromHct(hue, 0, 18) : hexFromHct(hue, chroma * 0.25, 87)),

    textPrimary,
    textSecondary: dark ? hexFromHct(hue, 0, 66.6) : hexFromHct(hue, textChroma, 28.4),
    textMuted: dark ? hexFromHct(hue, 0, 66.6) : hexFromHct(hue, textChroma, 46.9),

    titleGradientFrom: textPrimary,
    titleGradientTo: primary,

    // The glows are `.aurora-blobs`' drifting depth and the animated gradient text — live in
    // BOTH modes, unlike the six lobes. Dark's shipped pair is nearly neutral (`hsl(40 6% 42%)`),
    // so dark keeps that shape and only takes the seed's hue.
    auroraGlow1: dark ? `hsl(${Math.round(hslHue)}, 6%, 42%)` : hexFromHct(hue, chroma * 0.6, 80),
    auroraGlow2: dark
      ? `hsl(${Math.round((((hslHue - 60) % 360) + 360) % 360)}, 7%, 38%)`
      : hexFromHct(hue - 60, chroma * 0.5, 90),

    auroraGradient1: lobe(0),
    auroraGradient2: lobe(1),
    auroraGradient3: lobe(2),
    auroraGradient4: lobe(3),
    auroraGradient5: lobe(4),
    auroraGradient6: lobe(5),
  };
}

/**
 * `html.dark`'s `--page-canvas`, restated.
 *
 * The stylesheet owns this value and this constant is a COPY of it, which is a drift risk
 * taken on purpose and in exactly one direction: it is only ever used to persist a
 * `theme-color` for the next boot, so a drift shows as one wrong status-bar tint for one
 * frame, never as a wrong page. `Document.tsx`'s pre-paint script carries the same literal
 * for the same reason. Grep `#111111`.
 */
const DARK_CANVAS = '#111111';

/**
 * The flat hex of the colour a generated theme paints behind everything.
 *
 * Light: lobe 1, which is what `--page-canvas` resolves to through `--aurora-gradient-1`.
 * Dark: the literal above, which is the one place a JS-side copy of it is unavoidable — the
 * pre-paint script cannot read a stylesheet that has not loaded.
 */
function canvasHex(seed: string, dark: boolean): string {
  if (dark) return DARK_CANVAS;
  return hexFromHsl(
    hslHueFromHex(seed) + LOBE_HUE_OFFSET[0],
    Math.min(100, hslSaturationFromHex(seed) * LOBE_SATURATION_RATIO[0]),
    LOBE_LIGHTNESS[0],
  );
}

/**
 * The `localStorage` key.
 *
 * **`Document.tsx`'s pre-paint script names this same string as a literal**, and it has to:
 * that script runs before any module exists, so it cannot import a constant. A rename here
 * without a rename there does not fail anything — it just means the first paint disagrees
 * with the bundle, i.e. a dark reader gets one white frame. Grep for `app-theme`.
 */
const STORAGE_KEY = 'app-theme';

/**
 * The three keys a generated theme needs, and why there are three rather than one blob.
 *
 * `material-web.dev` persists the whole computed CSS string (`localStorage['material-theme']`)
 * and its pre-paint script replays it into a constructable stylesheet — which is elegant, and
 * the wrong shape here. This app's canvas colour is not a variable JS may write: `--page-canvas`
 * and `--field-1…6` are set by CSS RULES ONLY (see `docs/background-migration.md` §6/§8),
 * because a theme-mode retirement lives in a rule and an inline write outranks it. So what is
 * persisted are the INPUTS — a seed and a mode — from which the boot script re-derives the
 * one variable it is allowed to touch, plus a cached canvas hex so it does not have to carry
 * the colour maths.
 *
 * All four names are literals in `Document.tsx` too, for the same reason `STORAGE_KEY` is.
 */
const SEED_KEY = 'app-theme-seed';
const MODE_KEY = 'app-theme-mode';
const CANVAS_KEY = 'app-theme-canvas';

const THEME_IDS: readonly ThemeId[] = ['blue', 'pink', 'purple', 'dark', 'custom'];
const MODE_IDS: readonly ThemeMode[] = ['light', 'dark', 'auto'];

/** The `matchMedia` query the OS-follow behaviour watches. Named once, used twice. */
const DARK_QUERY = '(prefers-color-scheme: dark)';

/** `localStorage` reads are guarded as a group: private-mode Safari throws on ACCESS, not on
 *  write, so one `try` per read site is one `try` too few. */
function readStored(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * The saved explicit choice, or `null` for "no choice made — follow the OS".
 *
 * Validated against `THEME_IDS` rather than cast: a hand-edited `localStorage`, or a theme
 * removed since it was saved, would otherwise index `themes` with a key it does not have
 * and every variable below would be written `undefined`.
 */
function readChoice(): ThemeId | null {
  const saved = readStored(STORAGE_KEY);
  return saved && (THEME_IDS as readonly string[]).includes(saved) ? (saved as ThemeId) : null;
}

/**
 * The saved seed, or the default.
 *
 * Validated to exactly `#rrggbb`. `lib/palette.ts` survives nonsense by returning black, and
 * a black seed is a legal theme — so a hand-edited value would silently become a design
 * choice rather than an error. Rejecting it here is what makes that impossible.
 */
function readSeed(): string {
  const saved = readStored(SEED_KEY);
  return saved && /^#[0-9a-f]{6}$/i.test(saved) ? saved.toLowerCase() : DEFAULT_SEED;
}

function readMode(): ThemeMode {
  const saved = readStored(MODE_KEY);
  return saved && (MODE_IDS as readonly string[]).includes(saved) ? (saved as ThemeMode) : 'auto';
}

function prefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(DARK_QUERY).matches;
}

function createThemeStore() {
  /** An explicit user choice. `null` means nobody has picked, so the OS decides. */
  const [chosen, setChosen] = createSignal<ThemeId | null>(readChoice());

  /** The OS appearance, kept live by the listener below. */
  const [systemDark, setSystemDark] = createSignal(prefersDark());

  /** The generated theme's two inputs. Read at boot, so a reload restores what was picked. */
  const [seed, setSeedSignal] = createSignal(readSeed());
  const [mode, setModeSignal] = createSignal<ThemeMode>(readMode());

  /**
   * The active theme.
   *
   * `blue` is the light default rather than "the first light theme in the list" so that
   * adding a palette cannot change what a first-time visitor sees.
   */
  const currentTheme = createMemo<ThemeId>(() => chosen() ?? (systemDark() ? 'dark' : 'blue'));

  /**
   * Whether the generated theme is dark right now.
   *
   * `auto` reads `systemDark()`, so it is live for free through the same memo chain that made
   * the preset OS-follow live — no second listener, and no guard to remember.
   */
  const customDark = createMemo(() => {
    const m = mode();
    return m === 'dark' || (m === 'auto' && systemDark());
  });

  /**
   * The nineteen values to apply — authored for a preset, computed for `custom`.
   *
   * A memo rather than a function so a slider drag recomputes the palette once per change
   * instead of once per reader, and so the effect below tracks exactly this.
   */
  const activeConfig = createMemo<ThemeConfig>(() => {
    const id = currentTheme();
    return id === 'custom' ? generateTheme(seed(), customDark()) : themes[id];
  });

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    // The store is a root that lives as long as the page, so this never runs in practice
    // — it is here so the listener is not a leak if the root is ever disposed in a test.
    onCleanup(() => mq.removeEventListener('change', onChange));
  }

  /**
   * The one place the DOM is touched.
   *
   * The COMPUTE phase reads the theme; the EFFECT phase writes the document. That split is
   * v2's replacement for v1's `untrack`: writing 19 custom properties and dispatching an
   * event inside a compute would have tracked anything those reads touched (and
   * `getComputedStyle` below reads plenty).
   *
   * The second parameter is the PREVIOUS value, and it is what distinguishes boot from a
   * switch: on the first run there is no previous theme, so nothing is notified. v1 got
   * this by having a separate `initTheme()` that happened not to dispatch.
   */
  createEffect(
    /* The seed is read HERE, in the compute, because the effect below caches a canvas colour
       derived from it. Reading `seed()` inside the effect phase instead read it untracked, which
       Solid 2 reports as `STRICT_READ_UNTRACKED` on every custom-colour change. */
    () => ({ theme: activeConfig(), seed: seed() }),
    ({ theme, seed: seedHex }, previous) => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;

      // Dark is a standalone theme: this switches the dark glass surfaces on and off.
      root.classList.toggle('dark', theme.dark === true);

      root.style.setProperty('--primary', theme.primary);
      root.style.setProperty('--primary-rgb', theme.primaryRgb);
      root.style.setProperty('--primary-hover', theme.primaryHover);
      root.style.setProperty('--primary-light', theme.primaryLight);

      root.style.setProperty('--secondary', theme.secondary);
      root.style.setProperty('--secondary-rgb', theme.secondaryRgb);

      root.style.setProperty('--text-primary', theme.textPrimary);
      root.style.setProperty('--text-secondary', theme.textSecondary);
      root.style.setProperty('--text-muted', theme.textMuted);

      root.style.setProperty('--title-gradient-from', theme.titleGradientFrom);
      root.style.setProperty('--title-gradient-to', theme.titleGradientTo);

      root.style.setProperty('--aurora-glow-1', theme.auroraGlow1);
      root.style.setProperty('--aurora-glow-2', theme.auroraGlow2);

      root.style.setProperty('--aurora-gradient-1', theme.auroraGradient1);
      root.style.setProperty('--aurora-gradient-2', theme.auroraGradient2);
      root.style.setProperty('--aurora-gradient-3', theme.auroraGradient3);
      root.style.setProperty('--aurora-gradient-4', theme.auroraGradient4);
      root.style.setProperty('--aurora-gradient-5', theme.auroraGradient5);
      root.style.setProperty('--aurora-gradient-6', theme.auroraGradient6);

      /*
       * iOS Safari tints its own chrome — the status bar above the page and the collapsed
       * bottom toolbar — with `theme-color`. It has to be the colour the page paints BEHIND
       * that chrome, or the seam the safe-area work removes comes straight back as a
       * two-tone edge.
       *
       * Read the value back off the ROOT rather than restating it. The canvas colour is
       * declared in `styles/index.css` as `--page-canvas` — resolving through
       * `--aurora-gradient-1` in light and to one literal under `html.dark` — and `html`'s
       * single `background-color` paints it, so reading the computed style means there is
       * exactly one declaration and no literal here to drift from it. It also normalises
       * whatever the palette wrote (`hsl(…)`) into the `rgb(…)` every engine parses in an
       * attribute.
       *
       * This only works while `html` actually PAINTS a colour, in both modes. Move the
       * flat dark fill onto `body`/`.aurora` and leave the root transparent and the guard
       * below sees `rgba(0, 0, 0, 0)`, the sync silently stops updating, and the status
       * bar keeps whatever `Document.tsx`'s boot script set for the rest of the session.
       *
       * SET, never created: the meta lives in `Document.tsx` so Safari has it before the
       * bundle exists. If it is missing this does nothing, rather than adding a second one.
       */
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        const canvas = getComputedStyle(root).backgroundColor;
        if (canvas && canvas !== 'rgba(0, 0, 0, 0)') meta.setAttribute('content', canvas);
      }

      /*
       * Notify theme-sensitive renderers — charts, diagrams, syntax highlighters — that
       * painted a colour into a canvas or an SVG attribute and cannot re-read a CSS
       * variable on their own. Dispatched AFTER the variables are written, because a
       * listener's first move is to read them back.
       *
       * Skipped on the first run: nothing has rendered yet, and a listener attached later
       * would have missed it anyway.
       */
      if (previous !== undefined) {
        window.dispatchEvent(new CustomEvent('app-theme-change', { detail: theme.id }));
      }

      /*
       * Cache the canvas colour for the NEXT boot.
       *
       * `Document.tsx`'s pre-paint script has to tint the status bar and pre-seed the canvas
       * before any module exists, and it cannot run the colour maths — so the value is written
       * here, once per theme change, and read there as a literal string. Only the generated
       * theme needs it: a preset's canvas is a constant the boot script already carries.
       */
      if (theme.id === 'custom') {
        try {
          localStorage.setItem(CANVAS_KEY, canvasHex(seedHex, theme.dark === true));
        } catch {
          // One un-tinted status bar on the next load. Not worth a console line.
        }
      }
    },
  );

  /**
   * Pick a theme. An explicit choice, so it persists and stops the OS-follow.
   *
   * Nothing is applied here — the effect above does that when the memo recomputes. In v2
   * that is a microtask later, which is before the next paint and therefore invisible; do
   * not add a `flush()` to make it synchronous, and above all do not read a variable back
   * off the document on the next line expecting the new value.
   */
  const setTheme = (themeId: ThemeId): void => {
    setChosen(themeId);
    try {
      localStorage.setItem(STORAGE_KEY, themeId);
    } catch (e) {
      // A failed write costs the choice on the next reload and nothing else. Not fatal.
      console.error('Failed to save theme:', e);
    }
  };

  /**
   * Set the seed colour, which also SELECTS the generated theme.
   *
   * The two are one action on purpose: a reader dragging a hue slider while `blue` is active
   * expects the page to move, and a store where the seed changes but nothing is applied until
   * a separate "use it" step is a store with two ways to be in an inconsistent state. Picking
   * a preset dot is what leaves again.
   */
  const setSeed = (hex: string): void => {
    const normalised = /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : DEFAULT_SEED;
    setSeedSignal(normalised);
    try {
      localStorage.setItem(SEED_KEY, normalised);
    } catch (e) {
      console.error('Failed to save theme seed:', e);
    }
    if (currentTheme() !== 'custom') setTheme('custom');
  };

  /** Set light/dark/auto for the generated theme, and select it, for the same reason. */
  const setMode = (next: ThemeMode): void => {
    setModeSignal(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch (e) {
      console.error('Failed to save theme mode:', e);
    }
    if (currentTheme() !== 'custom') setTheme('custom');
  };

  /**
   * Forget every stored preference and go back to following the OS.
   *
   * The one transition nothing else here can make: `setTheme` records a choice and there is no
   * value of `ThemeId` that means "no choice", so before this existed a first click was
   * irreversible — a reader who had ever touched a swatch was pinned to a mode for good, and
   * the state a visitor arrives in was unreachable from inside the app. All four keys go,
   * including the cached canvas: leaving that behind would have the pre-paint script tint the
   * first frame with a theme that no longer exists.
   */
  const clearChoice = (): void => {
    setChosen(null);
    setSeedSignal(DEFAULT_SEED);
    setModeSignal('auto');
    try {
      for (const key of [STORAGE_KEY, SEED_KEY, MODE_KEY, CANVAS_KEY]) localStorage.removeItem(key);
    } catch (e) {
      console.error('Failed to clear theme:', e);
    }
  };

  /**
   * The config that is actually on screen.
   *
   * `getThemeConfig` keeps its name and its callers — it was already "the applied theme", it
   * just can no longer be spelled `themes[id]`.
   */
  const getThemeConfig = (): ThemeConfig => activeConfig();

  /** True when what is applied has a dark canvas. Covers the generated theme too. */
  const isDark = (): boolean => activeConfig().dark === true;

  return {
    currentTheme,
    activeConfig,
    setTheme,
    getThemeConfig,
    isDark,
    themes,
    seed,
    mode,
    setSeed,
    setMode,
    clearChoice,
  };
}

export const themeStore = createRoot(createThemeStore);
