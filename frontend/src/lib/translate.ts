/**
 * translate — the optional i18n seam for `components/ui/`.
 *
 * ── The rule this exists to enforce ───────────────────────────────────────────
 *
 *   **English is defined in the component. Translation is something that can be
 *   added, not something that has to be there.**
 *
 * A presentational primitive must render correctly in a project with no
 * `stores/i18n`, no `locales/en.ts` and no `zh.json` — and translate itself the moment
 * those exist. So a component writes its own English inline:
 *
 *     aria-label={tr('ui.dismiss', 'Dismiss')}
 *
 * With no translator registered that is the string `'Dismiss'`, reached without a lookup.
 * With one registered and a Chinese catalogue loaded it is `'关闭'`.
 *
 * ── Why this is not just `t()` ────────────────────────────────────────────────
 *
 * `components/ui/` and `lib/` are the two directories this repo copies verbatim between
 * consoles, and `t()` is typed against ONE app's `MessageKey`. A key present in this
 * dictionary and absent from the next app's is a compile error in whichever project the
 * file lands in next — and the file stops being copyable at all into a project with no
 * `@/stores/` (this repo has two). `tr()` makes those directories store-free, which is
 * what their own layering rule claims.
 *
 * ── Why the translator may return `undefined` ─────────────────────────────────
 *
 * It looks only at the ACTIVE LOCALE'S OVERLAY, never at an English dictionary. That is
 * what keeps a single source of English: no overlay entry means the caller's inline
 * string is used. An implementation that fell back to `en.ts` would put the same
 * sentence in two places, and the copy in `en.ts` would be the one nobody checks —
 * because English renders correctly either way.
 *
 * Keys used only through `tr()` are therefore absent from `en.ts`, so they have no
 * `MessageKey` and no compile-time check. `scripts/check-locales.mjs` recovers them by
 * scanning for `tr('…'` call sites, which is the only gate behind them — keep the key
 * and the English as LITERALS at the call site.
 *
 * ── One v2 note: what is reactive here, and what is not ───────────────────────
 *
 * `tr()` is a plain function, and the module-level `translate` binding below is a plain
 * `let` — writing it does not notify anybody. Re-rendering on a language change works
 * because the registered LOOKUP reads the i18n store's signal, and `tr()` calls it
 * synchronously: a `tr()` inside JSX therefore tracks that signal through the call, and
 * v2's tracking rules make that no different from v1's.
 *
 * What follows from it is a real constraint rather than a detail: register at MODULE
 * SCOPE, before the first render. A `registerCatalogue()` call from inside an effect or
 * a component swaps the binding with nothing tracking it, so everything already on
 * screen stays English until something else happens to invalidate it.
 */

/**
 * What the app registers. Returns `undefined` when the active locale has nothing for
 * this key, which is the signal to use the caller's English.
 */
export type Translate = (
  key: string,
  args?: Record<string, string | number>,
) => string | undefined;

let translate: Translate | null = null;

/**
 * Register (or clear) the translator. Called once at boot by an app that has an i18n
 * layer; never called at all by one that does not.
 */
export const setTranslate = (fn: Translate | null): void => {
  translate = fn;
};

/**
 * The `Intl` tag for number and date formatting, e.g. `'zh-CN'`.
 *
 * Separate from the translator because it is needed by components with no strings to
 * translate at all — a table formatting `1,284` needs the tag and nothing else.
 * Defaults to `'en-US'`, which is the correct answer for a console with one language
 * rather than a degraded one.
 */
let localeTagAccessor: () => string = () => 'en-US';

export const setLocaleTag = (fn: () => string): void => {
  localeTagAccessor = fn;
};

export const formatLocale = (): string => localeTagAccessor();

/**
 * Substitute `{{ name }}` placeholders.
 *
 * Needed on the ENGLISH path too, not only the translated one: `tr('ui.removeFilter',
 * 'Remove filter: {{ label }}', { label })` has to interpolate when no translator is
 * registered, or a project without i18n renders the placeholder verbatim on screen.
 *
 * The pattern tolerates inner spaces (`{{name}}` and `{{ name }}` both work) because the
 * dictionary uses the spaced form and hand-written defaults tend not to.
 *
 * **Exported for `stores/i18n.ts`'s `t()`, and that is the only reason.** The two must
 * substitute identically or a translated string and its English default disagree about
 * their own placeholders — a divergence that shows up in exactly one locale. This module
 * has no import of its own to add, so an app that copies it into a project with no i18n
 * layer is unaffected by the export existing.
 */
export function interpolate(template: string, args: Record<string, string | number>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) =>
    name in args ? String(args[name]) : whole,
  );
}

/**
 * `tr(key, english, args?)` — the English is the value, the key is how a locale
 * overrides it.
 */
export function tr(
  key: string,
  english: string,
  args?: Record<string, string | number>,
): string {
  const translated = translate?.(key, args);
  if (translated !== undefined) return translated;
  return args ? interpolate(english, args) : english;
}

/**
 * The convenience registration an i18n layer actually wants.
 *
 * A catalogue only knows how to look a key up; it should not also have to know how this
 * module interpolates `{{ name }}`. Handing over a raw lookup and letting `interpolate`
 * run here keeps ONE implementation of the substitution — the first version of this had
 * the same three lines copied into each project's i18n store, which is precisely how a
 * translated string and its English default end up interpolating differently.
 *
 * `lookup` must return `undefined` for a key the ACTIVE LOCALE does not define. Do not
 * pass a lookup that falls back to an English dictionary.
 */
export function registerCatalogue(
  lookup: (key: string) => string | undefined,
  tag?: () => string,
): void {
  setTranslate((key, args) => {
    const raw = lookup(key);
    if (raw === undefined) return undefined;
    return args ? interpolate(raw, args) : raw;
  });
  if (tag) setLocaleTag(tag);
}
