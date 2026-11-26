/**
 * Locale gate — `node scripts/check-locales.mjs`
 *
 * ── Why this script has to exist ─────────────────────────────────────────────
 *
 * The English-fallback design has one blind spot, and it is inherent rather than a
 * bug: a mistyped key in a locale file does not fail. `t('settings.langauge')` is a
 * compile error because `t` is typed against `en`, but `"langauge"` sitting inside
 * `zh.json` is just a key nobody looks up — it falls back to English, renders
 * perfectly, and nothing anywhere reports that the translation is dead. Left alone,
 * a locale file rots silently: keys renamed in English keep their old spelling here
 * and quietly stop being used.
 *
 * So the gate is: every key in every locale file must exist in the English contract.
 * That is checked as an ERROR (exit 1). Coverage, by contrast, is only REPORTED —
 * an incomplete translation is the design working as intended, not a failure.
 *
 * ── How it reads the English dictionary ──────────────────────────────────────
 *
 * From `dist/`, not from the TypeScript source. Parsing `src/locales/en.ts` would
 * mean either a TS parser or an `eval` that breaks the first time someone adds a
 * comment or a computed value; the built bundle is plain JSON-ish data that is also,
 * by definition, what actually ships. Run `npx vite build` first.
 *
 * ── Two things that moved from v1, both of them paths ─────────────────────────
 *
 * `package.json` is frozen here, so this is invoked as `node scripts/check-locales.mjs`
 * rather than through an npm script — and the bundle it reads is `dist/client`, because the
 * client build is one of two environments in this mode. The v1 warning still applies with
 * the new default: this gate reads a BUILD, so it lies about whatever build is on disk. It
 * once reported two keys as untranslated that had already been fixed, because a
 * `--outDir /tmp/x` build had left the previous `dist/` in place.
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = process.argv[2] ?? join('dist', 'client');
// `public/assets/locales/` in the source tree, so `<outDir>/assets/locales/` after a
// build — Vite copies `public/` verbatim and does not flatten it.
const LOCALES_DIR = join(DIST, 'assets', 'locales');

if (!existsSync(LOCALES_DIR)) {
  console.error(`No ${LOCALES_DIR}. Run "npx vite build" first.`);
  process.exit(1);
}

/**
 * Recover the English dictionary from the built bundle.
 *
 * The minifier renames variables but keeps object literals intact, so the dictionary
 * is findable by a key that only it contains. `fullScreenRefused` is used as the
 * anchor because it is long, unique and unlikely to be deleted; if it ever is, this
 * script fails loudly rather than silently passing, which is the correct direction
 * for a gate to fail.
 */
function loadEnglish() {
  const bundles = readdirSync(join(DIST, 'assets')).filter((f) => f.endsWith('.js'));
  for (const f of bundles) {
    const code = readFileSync(join(DIST, 'assets', f), 'utf8');
    const anchor = code.indexOf('fullScreenRefused');
    if (anchor === -1) continue;

    // Walk back to the start of the enclosing object, then match braces forward.
    let start = code.lastIndexOf('{', code.lastIndexOf('{', anchor) - 1);
    // The dictionary's own opening brace is the one whose first key is a section.
    while (start > 0 && !/^\{\s*[A-Za-z_$]+\s*:\s*\{/.test(code.slice(start, start + 40))) {
      start = code.lastIndexOf('{', start - 1);
    }
    let depth = 0, end = start;
    for (; end < code.length; end++) {
      if (code[end] === '{') depth++;
      else if (code[end] === '}' && --depth === 0) break;
    }
    try {
      // eslint-disable-next-line no-eval
      const dict = eval(`(${code.slice(start, end + 1)})`);
      if (dict?.profile?.fullScreenRefused) return dict;
    } catch { /* not it — try the next bundle */ }
  }
  return null;
}

const en = loadEnglish();
if (!en) {
  console.error('Could not locate the English dictionary in dist/. Did `profile.fullScreenRefused` get renamed?');
  process.exit(1);
}

const enKeys = new Set(
  Object.entries(en).flatMap(([s, entries]) => Object.keys(entries).map((k) => `${s}.${k}`)),
);

/**
 * Keys that exist ONLY as `tr()` call sites, recovered by scanning the source.
 *
 * ── Why the dictionary is not the whole contract any more ────────────────────
 *
 * `components/ui/` and `lib/` must run in a project with no i18n layer at all, so they
 * carry their English inline: `tr('ui.dismiss', 'Dismiss')`. Those keys are deliberately
 * absent from `locales/en.ts` — putting them there would mean two homes for one English
 * string, and the dictionary copy would be the one nobody validates.
 *
 * The cost is that they get no `MessageKey`, so nothing catches a typo. This scan is the
 * replacement: a `tr()` key is added to the contract, so a `zh.json` entry that matches
 * none of them is still reported DEAD. It reads the SOURCE rather than the bundle
 * because the minifier inlines and reorders these calls beyond recognition — and unlike
 * the dictionary, which is recovered from `dist/` precisely so the gate sees what ships,
 * a `tr()` key is a literal in a file and cannot differ between the two.
 *
 * It only matches LITERAL first arguments. A computed key is invisible here, which is
 * why `lib/translate.ts` tells callers to keep them literal.
 */
function trKeys(dir) {
  const found = new Set();
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const abs = join(d, entry);
      if (statSync(abs).isDirectory()) { walk(abs); continue; }
      if (!/\.(ts|tsx)$/.test(entry)) continue;
      const code = readFileSync(abs, 'utf8');
      for (const m of code.matchAll(/\btr\(\s*'([a-zA-Z0-9_.]+)'/g)) found.add(m[1]);
    }
  };
  walk(dir);
  return found;
}

const inlineKeys = trKeys('src');
for (const k of inlineKeys) enKeys.add(k);
console.log(`Contract: ${enKeys.size - inlineKeys.size} dictionary keys + ${inlineKeys.size} inline tr() keys`);

/** Brand names and terms that are correctly identical in every locale. */
const SAME_IN_EVERY_LOCALE = new Set(['nav.github', 'nav.gitlab', 'home.api', 'home.workers']);

let failed = false;

for (const file of readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json'))) {
  const code = file.replace(/\.json$/, '');
  const locale = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'));

  const orphans = [];
  const present = new Set();
  for (const [section, entries] of Object.entries(locale)) {
    // `_readme` and friends are notes for translators; the loader drops them.
    if (section.startsWith('_')) continue;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      orphans.push(section);
      continue;
    }
    for (const key of Object.keys(entries)) {
      const path = `${section}.${key}`;
      if (enKeys.has(path)) present.add(path);
      else orphans.push(path);
    }
  }

  const missing = [...enKeys].filter((k) => !present.has(k) && !SAME_IN_EVERY_LOCALE.has(k));

  /**
   * An `en.json` should not exist.
   *
   * English is defined in `src/locales/en.ts` and other locales only SUPPLEMENT it, so a
   * JSON file for English would be a second home for values that already have one — and
   * the second home is the one nobody validates, because English renders correctly
   * whether its override loaded or not. One was tried and removed; this fails the gate
   * rather than trusting the next person to remember why.
   */
  if (code === 'en') {
    failed = true;
    console.error(`\n${file} — ERROR: English belongs in src/locales/en.ts, not in a locale file.`);
    console.error('  Locale files SUPPLEMENT the compiled English. Delete this one.');
    continue;
  }

  console.log(`\n${file} — ${present.size}/${enKeys.size} keys translated`);
  if (missing.length) {
    console.log(`  falls back to English (${missing.length}): ${missing.join(', ')}`);
  }
  if (orphans.length) {
    failed = true;
    console.error(`  ERROR — ${orphans.length} key(s) with no English counterpart. These are DEAD:`);
    for (const o of orphans) console.error(`    ${code}.json → ${o}`);
  }
}

if (failed) {
  console.error('\nFix the dead keys: either correct the spelling, or delete them.');
  process.exit(1);
}
console.log('\nAll locale keys map to a real English message.');
