/**
 * CSS gate — `node scripts/check-css.mjs`
 *
 * Reads the BUILT stylesheet, for the same reason `check-locales` reads `dist/`: the
 * questions are about what the minifier and the class scanner produced, not about what the
 * source says. Both failures it catches are silent — valid CSS, green build, and only a
 * reader on the wrong browser or at the wrong breakpoint ever notices.
 *
 * ── 1. A vendor prefix Lightning CSS removed ──────────────────────────────────
 *
 * `build.cssTarget` steers Lightning CSS's prefixing. At `esnext` it decides no prefix is
 * needed and deletes every `-webkit-backdrop-filter` in the sheet, so the whole
 * liquid-glass language degrades to a flat fill on any Safari before 18. Two assertions:
 *
 *   · **per RULE BLOCK**, `backdrop-filter` and its prefixed twin appear the same number of
 *     times. A file-level count can stay equal while one surface loses its blur.
 *   · **every prefixed property the SOURCE writes still exists in the output.** Derived from
 *     `src/styles/index.css` rather than from a list in here, so it needs no maintenance and
 *     is correct in every app that shares that stylesheet. `-webkit-background-clip` is the
 *     one to remember: `.gradient-text` pairs `background-clip: text` with a transparent
 *     colour, so losing the prefix does not degrade those headings, it makes them INVISIBLE.
 *
 * ── 2. A utility a component writes that never reached the sheet ──────────────
 *
 * A class name matching no rule is not an error to Tailwind, to `tsc` or to the bundler:
 * the element simply does not get the style. At a breakpoint nobody is looking at, that
 * survives for months — the pager's tighter desktop gap was missing from every build this
 * repo ever made, including under PostCSS, and nothing anywhere reported it.
 *
 * `WATCHED` is checked CONDITIONALLY: a class is required in the sheet only if some source
 * file writes it. That keeps one script correct across three apps whose components have
 * drifted apart, and it means adding a watched class costs nothing in the apps that do not
 * use it yet.
 *
 * ── 3. A sheet that swallowed something it should never have scanned ──────────
 *
 * Tailwind v4's automatic source detection starts at the CURRENT WORKING DIRECTORY and treats
 * every non-ignored, non-binary file as plain text. This project keeps 197 pages of offline
 * Tailwind documentation under `docs/`, i.e. a corpus of class names, INSIDE the project root
 * — so the first build here shipped a 1,264,671-byte stylesheet full of utilities nothing in
 * `src/` can spell, and `.bg-gradient-to-r` (a v3 name) was in there. `source("../")` in
 * `src/styles/index.css` fixes it: 128,382 bytes.
 *
 * Nothing else catches that. The build is green, every assertion above passes, and the
 * class-resolution half of this gate asks the opposite question — "is every class I write in
 * the sheet", not "is every rule in the sheet one I asked for". It is visible only in the byte
 * count, so the byte count is asserted.
 *
 * ── Invoked directly, not through `npm run` ───────────────────────────────────
 *
 * `package.json` is frozen in this project, so there is no `check-css` script to run. The
 * gate is `node scripts/check-css.mjs`, and `scripts/deploy.sh` calls it that way. Nothing
 * about the assertions changed; the default output directory did, because this build mode
 * emits `dist/client` (the browser bundle) and `dist/server` (deleted after it has
 * prerendered the shell).
 *
 * Usage: node scripts/check-css.mjs [outDir]
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
/* The SAME scanner the build uses, imported rather than reimplemented. Two scanners that
   agree today are two scanners that disagree later, and the disagreement would show up as a
   gate passing a font that renders words. */
import { scanIcons } from './icon-scan.mjs';

const dist = process.argv[2] ?? join('dist', 'client');
const assets = join(dist, 'assets');
const SOURCE_SHEET = join('src', 'styles', 'index.css');

if (!existsSync(assets)) {
  console.error(`No ${assets}/ — build first: npx vite build`);
  process.exit(1);
}

const sheets = readdirSync(assets).filter((f) => f.endsWith('.css'));
if (sheets.length === 0) {
  console.error(`No .css in ${assets}/ — the built sheet is what this gate reads.`);
  process.exit(1);
}

/**
 * Classes worth watching, each because it has gone missing once.
 *
 * Keep this list short and specific. It is not a coverage tool: a gate that tried to assert
 * every utility in the app would fail on the first legitimate class rename and be deleted.
 */
const WATCHED = ['sm:gap-1', 'gap-3', 'touch-44', 'no-scrollbar', 'scroll-quiet'];

/**
 * Ceiling on one built stylesheet, in bytes. See §3 of the header.
 *
 * Deliberately loose. This is not a budget — a budget would fail on the next legitimate page
 * and be raised without being read, which is how a gate becomes a rubber stamp. It is a
 * TRIPWIRE for one specific failure, whose signature is an order of magnitude: 128 kB against
 * 1,265 kB. Anything between here and there is a real sheet that grew, and the right response
 * is to raise this line and say by how much in the commit.
 */
const SHEET_CEILING = 400_000;

/** Every `.tsx`/`.ts`/`.html` file, as one string, for "does anything write this class". */
function sourceText() {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (/\.(tsx?|html)$/.test(entry.name)) out.push(readFileSync(abs, 'utf8'));
    }
  };
  walk('src');
  if (existsSync('index.html')) out.push(readFileSync('index.html', 'utf8'));
  return out.join('\n');
}

/** `.sm\:gap-1` — the escapes Tailwind emits in a selector. */
const selectorFor = (utility) => `.${utility.replace(/([:./])/g, '\\$1')}`;

const failures = [];
let checks = 0;

const source = sourceText();

/* ── 0. The served font is a real subset of the pinned package, cut for THIS source ─────
 *
 * This check used to assert the served file was BYTE-IDENTICAL to the package's, because the
 * app shipped the whole 749,756-byte variable font under a fixed name and its bytes were the
 * only thing that could say which build was live. That assertion is meaningless now: the
 * served file is cut to the ~195 glyphs the code names (17 kB), so it is identical to nothing.
 *
 * Five things replace it, because each covers a failure the others cannot see:
 *
 *   a. the pinned package is still installed, and is the file the cut came from. A subset of a
 *      subset has no traceable provenance, which is the state the old fixed-name font was
 *      already in before the dependency existed — no version anywhere, 24 kB adrift from the
 *      release, traceable to nothing.
 *   b. the served file exists under the name `src/generated/icon-font.ts` records, starts with
 *      `wOF2`, and is a plausible subset size. A truncated file or an LFS pointer passes any
 *      size range on its own, and `document.fonts.check()` returns TRUE for a family whose
 *      `src` 404s — so nothing at runtime would report either.
 *   c. nothing stale is left beside it. A hash-named file is never overwritten, so an
 *      un-pruned directory ships one dead font per change, in the image, forever.
 *   d. the generated `@font-face` names that same file. Three places have to agree and none of
 *      them can see the other two: the face, the preload in `Document.tsx` (which reads the
 *      constant, so it agrees by construction) and the file on disk.
 *   e. a FRESH scan agrees with what was cut. This is the one that matters most and the only
 *      one that catches a stale commit: the Vite plugin re-scans on every build, but a tree can
 *      be committed with a regenerated font and a hand-edited component, and a glyph the font
 *      lacks renders its own NAME at 113px wide with every other gate green.
 */
const FONT_PINNED = join(
  'node_modules', '@fontsource-variable', 'material-symbols-outlined',
  'files', 'material-symbols-outlined-latin-wght-normal.woff2',
);
const FONT_DIR = join('public', 'assets', 'fonts');
const FONT_META = join('src', 'generated', 'icon-font.ts');
const FONT_FACE = join('src', 'generated', 'icon-font.css');
/* The window a cut of this app's size occupies. Wide on purpose — it is here to catch "the
   whole font came back" (750 kB) and "the file is a stub", not to police a few kB of drift. */
const SUBSET_RANGE = [4_000, 120_000];

if (existsSync(FONT_META)) {
  checks += 1;
  let meta = null;
  const metaText = readFileSync(FONT_META, 'utf8');
  const open = metaText.indexOf('{');
  const close = metaText.lastIndexOf('}');
  try {
    meta = JSON.parse(metaText.slice(open, close + 1));
  } catch {
    failures.push(`${FONT_META} does not contain a readable object — re-run scripts/subset-icons.py`);
  }

  if (meta) {
    const served = join(FONT_DIR, meta.file ?? '');

    // (a) provenance
    if (!existsSync(FONT_PINNED)) {
      failures.push(
        `${FONT_PINNED} is missing — install @fontsource-variable/material-symbols-outlined; `
        + 'the served font cannot be traced to a version without it',
      );
    } else {
      const hash = createHash('sha256').update(readFileSync(FONT_PINNED)).digest('hex').slice(0, 12);
      if (hash !== meta.source) {
        failures.push(
          `${FONT_META} was cut from font ${meta.source} but the installed package is ${hash} `
          + '— re-run scripts/subset-icons.py',
        );
      }
    }

    // (b) the file is there, and is a woff2 of a plausible size
    if (!existsSync(served)) {
      failures.push(`${FONT_META} names ${served}, which does not exist — re-run scripts/subset-icons.py`);
    } else {
      const bytes = readFileSync(served);
      const magic = bytes.subarray(0, 4).toString('latin1');
      if (magic !== 'wOF2') {
        failures.push(`${served} does not start with wOF2 (found ${JSON.stringify(magic)}) — not a woff2`);
      } else if (bytes.length < SUBSET_RANGE[0] || bytes.length > SUBSET_RANGE[1]) {
        failures.push(
          `${served} is ${bytes.length} bytes, outside the ${SUBSET_RANGE[0]}–${SUBSET_RANGE[1]} a cut of `
          + `${meta.icons?.length ?? '?'} names occupies — check it is not the whole font`,
        );
      } else {
        console.log(`font — ${bytes.length} bytes, ${meta.icons?.length ?? '?'} names, cut from ${meta.source}`);
      }
    }

    // (c) nothing stale beside it
    checks += 1;
    const strays = existsSync(FONT_DIR)
      ? readdirSync(FONT_DIR).filter((name) => /^material-symbols.*\.woff2$/.test(name) && name !== meta.file)
      : [];
    if (strays.length) {
      failures.push(
        `${FONT_DIR} still holds ${strays.join(', ')} beside ${meta.file} — every one of them ships `
        + 'in the image; re-run scripts/subset-icons.py, which prunes them',
      );
    }

    // (d) the generated face points at it
    checks += 1;
    if (!existsSync(FONT_FACE)) {
      failures.push(`${FONT_FACE} is missing — src/styles/index.css imports it`);
    } else if (!readFileSync(FONT_FACE, 'utf8').includes(meta.file)) {
      failures.push(`${FONT_FACE} does not reference ${meta.file} — re-run scripts/subset-icons.py`);
    }

    // (e) the cut still matches the source
    checks += 1;
    const scanned = scanIcons();
    if (!scanned.icons) {
      failures.push('scripts/material-symbols-glyphs.txt is missing — re-run scripts/subset-icons.py');
    } else {
      const cut = new Set(meta.icons ?? []);
      const now = new Set(scanned.icons);
      const missing = scanned.icons.filter((name) => !cut.has(name));
      const unused = (meta.icons ?? []).filter((name) => !now.has(name));
      /* Asymmetric on purpose, which is the same shape `design-lite`'s gate has. A name the
         source writes and the font lacks is a WORD on the page — a failure. A name in the font
         that nothing draws is a few hundred bytes nobody sees — a report. */
      if (missing.length) {
        failures.push(
          `the source draws ${missing.length} icon(s) the font was not cut for: ${missing.join(', ')} `
          + '— re-run scripts/subset-icons.py (they will render as words)',
        );
      }
      if (unused.length) {
        console.log(`       ${unused.length} cut name(s) nothing draws any more: ${unused.join(', ')}`);
      }
      if (!missing.length && !unused.length) {
        console.log(`icons — the cut matches a fresh scan of the source (${scanned.icons.length} names)`);
      }
    }
  }
}

/** Prefixed properties the hand-written sheet declares, which the output must still carry. */
const sourcePrefixed = new Set();
if (existsSync(SOURCE_SHEET)) {
  const css = readFileSync(SOURCE_SHEET, 'utf8');
  for (const m of css.matchAll(/(-(?:webkit|moz|ms|o)-[a-z-]+)\s*:/g)) sourcePrefixed.add(m[1]);
} else {
  console.log(`(no ${SOURCE_SHEET} — skipping the prefix-inventory check)`);
}

for (const name of sheets) {
  const css = readFileSync(join(assets, name), 'utf8');
  const { size } = statSync(join(assets, name));
  console.log(`${name} — ${size} bytes`);

  /* ── 0b. The scan stayed inside `src/` ──────────────────────────────────── */
  checks += 1;
  if (size > SHEET_CEILING) {
    failures.push(
      `${name}: ${size} bytes, over the ${SHEET_CEILING}-byte tripwire — check `
      + `\`@import "tailwindcss" source(…)\` in ${SOURCE_SHEET}; an unscoped import scans from the `
      + `CWD and swallows docs/, which measured 1,264,671 bytes`,
    );
  } else {
    console.log(`  ✓ under the ${SHEET_CEILING}-byte tripwire (${Math.round((size / SHEET_CEILING) * 100)}% of it)`);
  }

  /* ── 0c. …and it did not pick up a foreign vocabulary ───────────────────────
   *
   * The byte count above catches the whole `docs/` tree. This catches a SMALLER leak, where the
   * sheet stays plausible: each of these is a class v4 still honours but that no file in `src/`
   * writes, so a rule for one can only have come from text that is not this app's source. They
   * are all v3 spellings, which is what a corpus of older documentation or a copied-in component
   * is made of.
   */
  for (const stale of ['bg-gradient-to-r', 'flex-shrink-0', 'flex-grow', 'overflow-ellipsis']) {
    checks += 1;
    if (css.includes(`${selectorFor(stale)}{`) && !source.includes(stale)) {
      failures.push(
        `${name}: has a rule for "${stale}", which no file under src/ writes — the class scan is `
        + `reading something outside the app (see §3 of this script's header)`,
      );
    }
  }

  /* ── 1a. Per-block pairing ─────────────────────────────────────────────── */
  const before = failures.length;
  for (const block of css.split('}')) {
    const body = block.slice(block.lastIndexOf('{') + 1);
    const plain = (body.match(/(?:^|[;\s])backdrop-filter\s*:/g) ?? []).length;
    const webkit = (body.match(/-webkit-backdrop-filter\s*:/g) ?? []).length;
    if (plain === webkit) continue;
    const selector = block.slice(0, block.lastIndexOf('{')).split('\n').pop()?.trim().slice(-80) ?? '?';
    failures.push(`${name}: ${plain} backdrop-filter against ${webkit} prefixed, in …${selector}`);
  }
  checks += 1;
  const pairs = (css.match(/-webkit-backdrop-filter\s*:/g) ?? []).length;
  if (failures.length === before) console.log(`  ✓ ${pairs} backdrop-filter declarations, each paired in its own rule block`);

  /* ── 1b. No prefixed property vanished ─────────────────────────────────── */
  const missingProps = [];
  for (const prop of sourcePrefixed) {
    checks += 1;
    if (!css.includes(`${prop}:`)) missingProps.push(prop);
  }
  if (missingProps.length) {
    failures.push(`${name}: the source writes ${missingProps.join(', ')} and the output has none — check build.cssTarget`);
  } else if (sourcePrefixed.size) {
    console.log(`  ✓ all ${sourcePrefixed.size} prefixed properties the source writes survived minification`);
  }

  /* ── 2. Watched utilities, where a component writes them ───────────────── */
  const required = WATCHED.filter((u) => source.includes(u));
  for (const utility of required) {
    checks += 1;
    const sel = selectorFor(utility);
    if (!css.includes(`${sel}{`) && !css.includes(`${sel},`) && !css.includes(`${sel} `)) {
      failures.push(`${name}: no rule for "${utility}", which a component writes — the class scan missed it`);
    }
  }
  console.log(`  ✓ ${required.length} of ${WATCHED.length} watched utilities are used here, all present`);
}

console.log(`\n${checks} assertion(s) over ${sheets.length} sheet(s).`);
if (failures.length) {
  console.error(`\n${failures.length} failure(s):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('CSS gate passed.');
