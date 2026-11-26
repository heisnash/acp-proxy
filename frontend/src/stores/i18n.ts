import { createEffect, createMemo, createRoot, isPending } from 'solid-js';
import { en } from '@/locales/en';
import { settingsStore } from '@/stores/settings';
/*
 * `interpolate` is imported rather than reimplemented: `t()` and `tr()` MUST substitute
 * `{{ name }}` identically, and two copies of the same regex is how a translated string
 * and its English default end up disagreeing in one locale only. `lib/translate.ts` says
 * the same thing from the other side.
 */
import { interpolate, registerCatalogue } from '@/lib/translate';

/**
 * i18n — English is compiled in, every other locale is a JSON file.
 *
 * ── The shape, and why ───────────────────────────────────────────────────────
 *
 * `en` is a TypeScript module bundled with the app; `zh` and anything added later are
 * `public/assets/locales/<code>.json` fetched at runtime. That asymmetry is the whole
 * design:
 *
 *   · English needs no network request, no cache and no error path. A fresh clone of this
 *     template renders correctly with the `assets/locales/` folder deleted — which is the
 *     test of whether a string was put in the right place: if deleting that folder loses
 *     English text, the text was in the wrong file.
 *   · A translation file may be absent, partial, stale or fail to load, and the UI still
 *     renders — the missing keys simply read English. Translation becomes an additive
 *     activity rather than a release blocker.
 *
 * ── Three things v2 changed here, and one whole class of bug it deletes ───────
 *
 * v1 was built on `@solid-primitives/i18n`, which is not available to this project (its
 * `3.0.0-next` line peers `solid-js ^2.0.0-beta` and `package.json` is frozen). Replacing
 * it turned out to REMOVE code rather than add it, because the two things it provided were
 * `flatten()` and a translator, and this dictionary is two levels deep by rule:
 *
 * 1. **There is no `flatten()`, and therefore no flatten trap.** The library emitted BOTH
 *    the nested and the dotted form of every key — `'nav'` alongside `'nav.overview'` —
 *    so two flattened dictionaries could not be spread over each other: the loser's nested
 *    parent object survived and shadowed the winner's dotted keys, and every lookup
 *    silently returned English. v1 carried a long comment about deep-merging the raw
 *    objects and flattening ONCE to stay clear of it. `lookup()` below splits the key on
 *    its first dot and indexes twice, so the two forms never coexist and the bug is
 *    unrepresentable. It also drops the two flattened copies of the whole dictionary that
 *    v1 kept in memory.
 * 2. **The boot gate is a `<Loading>` boundary, not a promise.** v1 had to render AFTER
 *    the catalogue arrived, or a `zh` reader got a fully-rendered English shell followed
 *    by a swap. It did that with an explicit `localeReady()` — a `createRoot` wrapping a
 *    `createEffect` that polled `resource.loading` and disposed itself. Here `catalogue`
 *    is an async memo with NO `loadingValue`, so the first read of a non-English
 *    catalogue suspends and `App.tsx`'s boundary holds the boot shell until it lands.
 *    English returns `{}` synchronously and suspends nothing, so that path stays free.
 * 3. **A locale SWITCH does not suspend.** Once the memo has committed once, v2's rule is
 *    "stale value shown, `isPending` true" — so switching to Chinese keeps the English UI
 *    on screen and swaps it when the file arrives, with no flash of an empty shell. v1
 *    got the same outcome only because `createResource` kept `latest` populated; here it
 *    is the documented semantics of the primitive.
 *
 * ── No provider, still ───────────────────────────────────────────────────────
 *
 * `t()` reads a memo, so a locale change invalidates exactly the text nodes that called
 * it. A context provider would re-render its subtree instead. Import `t` and call it;
 * there is nothing to wrap.
 *
 * ── Adding a locale ─────────────────────────────────────────────────────────
 *
 * Drop `public/assets/locales/<code>.json` next to `zh.json`, add the code to `LOCALES`,
 * and translate as much or as little as you like. No build step, no codegen.
 */

/** The English dictionary's shape. Every other locale is a Partial of it. */
export type Dict = typeof en;

/**
 * A locale JSON file is a *deep partial* of `en` — that is the type-level statement of
 * "translate what you like, the rest falls back".
 */
export type PartialDict = { [K in keyof Dict]?: Partial<Dict[K]> };

export interface LocaleOption {
  code: string;
  /** Shown in the switcher, in the language itself — never translated. */
  label: string;
  /** BCP 47 tag handed to `Intl.*`, which is not always the same as `code`. */
  tag: string;
}

/**
 * Locales the switcher offers.
 *
 * `label` is deliberately in the target language: someone looking for Chinese scans for
 * "简体中文", not for "Chinese". `tag` is separate from `code` because a short code is a
 * fine filename but a poor `Intl` argument — `zh` leaves the region unspecified, so dates
 * and numbers are formatted for an unpredictable default.
 */
export const LOCALES: LocaleOption[] = [
  { code: 'en', label: 'English', tag: 'en-US' },
  { code: 'zh', label: '简体中文', tag: 'zh-CN' },
];

/** Values interpolated into `{{ name }}` placeholders. */
export type MessageArgs = Record<string, string | number>;

/**
 * Every `section.key` that resolves to an actual message.
 *
 * A template-literal type over the two levels, which is also the type-level face of the
 * lookup: `t('nav')` does not compile, because a section is not a message. Under v1's
 * `flatten` it did compile and rendered `[object Object]`.
 */
export type MessageKey = {
  [S in keyof Dict]: `${S & string}.${keyof Dict[S] & string}`;
}[keyof Dict];

/**
 * Fetch one locale file.
 *
 * ── There is no `en.json`, and `check-locales` fails if one appears ───────────
 *
 * The rule is one-directional: **English is defined in the frontend; other locales
 * SUPPLEMENT it from JSON.** An `en.json` was tried in v1 and removed — it worked, but it
 * bought a rebuild-free copy edit by making the English values exist in TWO places, and
 * the second place is the one nobody validates: a mistyped key there is dead in the one
 * locale that renders correctly either way.
 *
 * ── The `?v=` is load-bearing ────────────────────────────────────────────────
 *
 * These files are NOT content-hashed — they are copied verbatim out of `public/` under a
 * fixed name — and they ship with `max-age=3600`. Without the build stamp a corrected
 * translation stays invisible to a returning visitor for up to an hour: observed on the
 * live v1 site, where a relabelled nav row kept rendering the old wording from cache
 * (`transferSize: 0`) while the server was already serving the new file. A translation fix
 * that looks like a failed deploy is worse than a slow one, so each build gets its own URL.
 * `__BUILD_ID__` is a content hash of `public/assets/locales/` — see `vite.config.ts`.
 *
 * ── Why `res.ok` is not enough ───────────────────────────────────────────────
 *
 * This app is served with an SPA fallback, so a locale file that is NOT there does not
 * 404 — it answers **200 with an HTML body**. Measured, not assumed: `GET
 * /assets/locales/fr.json` returns `200 text/html`. So `res.ok` is true for exactly the
 * case this guard exists to catch, and without the content-type check the only thing
 * standing between a missing file and a broken UI is the JSON parse throwing inside the
 * `catch` — which worked in v1, but by accident.
 *
 * It RESOLVES to `{}` on any failure rather than rejecting. A missing catalogue is a
 * content gap, not an application error, and a rejected memo would suspend or throw at
 * every `t()` call site in the app — a locale that never arrives must not be the reason
 * nothing renders.
 */
async function fetchCatalogue(code: string): Promise<PartialDict> {
  const url = `${import.meta.env.BASE_URL}assets/locales/${code}.json?v=${__BUILD_ID__}`;
  try {
    const res = await fetch(url);
    // `includes`, not `===`: servers append charset (`application/json; charset=utf-8`).
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
      console.warn(`[i18n] No catalogue at ${url} — falling back to English.`);
      return {};
    }
    return (await res.json()) as PartialDict;
  } catch (e) {
    console.warn(`[i18n] Could not load ${url}, falling back to English.`, e);
    return {};
  }
}

/**
 * Deep-merge a partial translation over the English base.
 *
 * Only two levels deep because the dictionary is deliberately two levels deep
 * (`section.key`). Sections absent from `en` are DROPPED rather than merged in, which
 * covers two real cases: the `_readme` block the locale files carry for their translators,
 * and keys left behind by a locale file that was not updated when English removed
 * something. Neither can ever be looked up — `t` is typed against `en` — so carrying them
 * would only enlarge the merged dictionary.
 */
function mergeDict(base: Dict, over: PartialDict): Dict {
  const out = { ...base } as Record<string, Record<string, string>>;
  for (const [section, entries] of Object.entries(over)) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    if (!(section in out)) continue;
    out[section] = { ...out[section], ...(entries as Record<string, string>) };
  }
  return out as Dict;
}

/**
 * Resolve `section.key` against a two-level dictionary.
 *
 * Split on the FIRST dot only, so a key containing another dot is looked up whole rather
 * than being silently truncated. Returns `undefined` for anything missing, which is what
 * both callers need: `t()` cannot miss (its keys come from `en`), and the `tr()` overlay
 * MUST report a miss so the component's own English is used.
 */
function lookup(dict: Record<string, unknown>, key: string): string | undefined {
  const dot = key.indexOf('.');
  if (dot === -1) return undefined;
  const section = dict[key.slice(0, dot)];
  if (!section || typeof section !== 'object') return undefined;
  const value = (section as Record<string, unknown>)[key.slice(dot + 1)];
  return typeof value === 'string' ? value : undefined;
}

function createI18n() {
  /**
   * The active locale.
   *
   * Deliberately NOT a signal of its own: `settingsStore.language` already existed,
   * already persists to `localStorage`, and is already what `/settings/general`'s Language
   * select writes. A second signal here would have made that select and the switcher in
   * `ProfileMenu` disagree — the select would move a value nothing read, and the switcher
   * would not survive a reload.
   *
   * An unknown code (a hand-edited `localStorage`, or a locale removed from `LOCALES`
   * since it was saved) reads as English rather than fetching a file that is not there.
   */
  const locale = (): string => {
    const saved = settingsStore.language();
    return LOCALES.some((l) => l.code === saved) ? saved : 'en';
  };

  const setLocale = (code: string): void => settingsStore.setLanguage(code);

  /** The active locale's `Intl` tag, for `toLocaleString` and friends. */
  const localeTag = () => LOCALES.find((l) => l.code === locale())?.tag ?? 'en-US';

  /** The active locale's own label, for the switcher's trailing text. */
  const localeLabel = () => LOCALES.find((l) => l.code === locale())?.label ?? 'English';

  /**
   * The active locale's overlay, fetched. English is `{}` with no request.
   *
   * No `loadingValue` on purpose — see point 2 in the header. This is the one place in the
   * app where suspending the FIRST render is the correct behaviour, because rendering
   * English and swapping is exactly the flash v1 added `localeReady()` to remove.
   */
  const catalogue = createMemo<PartialDict>(() => {
    const code = locale();
    return code === 'en' ? {} : fetchCatalogue(code);
  });

  /**
   * Whether a catalogue is in flight. English is never loading.
   *
   * Nothing in the boot path needs this any more (the boundary handles it), so it is here
   * for a UI that wants to caption a switch — "translating…" beside the language select.
   * `isPending` is false during the FIRST flight by v2's rules, which is right for that
   * use: there is nothing on screen to caption yet.
   */
  const localeLoading = () => isPending(catalogue);

  /** The merged dictionary `t()` reads. English underneath, the overlay on top. */
  const dict = createMemo(() => mergeDict(en, catalogue()));

  /**
   * `t('section.key')`, with `{{ name }}` interpolation.
   *
   * The narrowed signature is the point: a mistyped key is a compile error rather than a
   * blank space someone notices in production, and the return is `string` rather than
   * `string | undefined`, so call sites need no assertions. Every key comes from `en` and
   * `en` is always fully populated — a `zh.json` missing that key falls back — so the
   * fallback below is unreachable for real, not merely appeasing the compiler.
   */
  const t = (key: MessageKey, args?: MessageArgs): string => {
    const message = lookup(dict() as Record<string, unknown>, key) ?? key;
    return args ? interpolate(message, args) : message;
  };

  /**
   * Bridge the catalogue into the components that must not import it.
   *
   * Registered at module scope (this factory runs at import) rather than from an effect,
   * for the reason `lib/translate.ts` states: the binding it writes is a plain `let` that
   * notifies nobody, so a registration after first paint leaves everything already on
   * screen in English. An app WITHOUT this module registers nothing and every `tr()`
   * returns its inline English, which is the whole design.
   *
   * The lookup reads the OVERLAY, never the merged dictionary. That is what keeps one
   * source of English: `components/ui/` passes its own, and a lookup that fell through to
   * `en.ts` would make the same sentence exist twice with the `en.ts` copy being the one
   * nobody checks.
   */
  registerCatalogue(
    (key) => lookup(catalogue() as Record<string, unknown>, key),
    localeTag,
  );

  /**
   * Keep `<html lang>` in step with the active locale.
   *
   * ── Why this is a defect and not a nicety ─────────────────────────────────────
   *
   * Nothing set it in v1 for a long time, so the document claimed `lang="en"` while the
   * whole console rendered Chinese — observed on the deployed site. Four things read that
   * attribute and all four get it wrong:
   *
   *   · a screen reader picks its voice and its pronunciation rules from it, so Chinese
   *     text is read out with English phonetics — the most user-visible consequence, and
   *     invisible to anyone not using one;
   *   · Chrome's page translator offers to translate a page it believes is in another
   *     language, so a Chinese reader is offered a translation INTO Chinese;
   *   · `:lang()` selectors and font fallback pick the wrong CJK face where one is
   *     installed;
   *   · `text-wrap` and hyphenation rules differ per language.
   *
   * v1 wrote this as a `createMemo` read once at module scope, because a `createEffect`
   * outside a component had no owner. Here the whole store is a `createRoot`, so the
   * effect has one and the intent is stated by the primitive rather than by a comment
   * apologising for a memo used as a side effect. The compute reads the tag; the effect
   * writes the attribute, guarded because the shell is also prerendered under Node.
   *
   * `localeTag()` is the BCP 47 tag (`zh-CN`), not the internal code (`zh`) — that is what
   * the attribute is specified to carry and what a screen reader matches against.
   */
  createEffect(
    () => localeTag(),
    (tag) => {
      if (typeof document !== 'undefined') document.documentElement.lang = tag;
    },
  );

  return { locale, setLocale, localeTag, localeLabel, localeLoading, t };
}

export const { locale, setLocale, localeTag, localeLabel, localeLoading, t } =
  createRoot(createI18n);
