#!/usr/bin/env python3
"""
Cut the icon font down to the glyphs this app draws — `public/assets/fonts/material-symbols-<hash>.woff2`.

WHY THIS SCRIPT EXISTS
──────────────────────
Every Solid app here used to serve the whole Material Symbols variable font: 749,756 bytes for
~4,000 icons, under a fixed name, to draw a couple of hundred of them (203 in the template, 222 in
`idaas`, 374 in `lakehouse`). It is the largest single asset in the bundle and it is preloaded from
`Document.tsx`, so every first visit paid for it before anything else could finish. Nothing about
it degrades gracefully either — icons are a TEXT CHILD, so a font that has not arrived shows the
glyph's NAME (measured elsewhere in this repo at 113px wide against 24px), which is why it is
preloaded in the first place.

This file is byte-identical in every app that carries it — `design` in the design repo, `idaas` and
`lakehouse` in the prototype repo (`products/prototype`), plus `agentx/frontend` in its own repo — and nothing
enforces that: `scripts/` is not in the verbatim-copied set CLAUDE.md's `cmp` loop checks, and the
fourth copy is outside that repo altogether. Keep them in step by hand.

So it is cut to the glyphs the code actually names. Two steps do the cutting:

  1. INSTANCE the variable font at `wght: 400`. That axis is the only one the pinned file has, and
     every call site pins it to 400 anyway — `.material-symbols-outlined` writes
     `font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24` and `font-weight:
     normal`. Worth knowing before someone "restores" an axis: `.filled` asks for `'FILL' 1` and
     that has NEVER done anything here, because the wght-only build carries no FILL axis. Pinning
     drops `fvar`/`gvar` before a single glyph is removed.
  2. SUBSET to those glyphs plus the ASCII letters their names are spelled with, keeping the `liga`
     feature so the text child `home` still forms the ligature. `layout_closure = False` is the
     load-bearing option: with closure ON, fontTools keeps every ligature whose components survive
     — and the components here are just lowercase letters, so that is every icon in the font, which
     is how a "subset" comes back the same size as its input.

WHERE THE LIST COMES FROM — AND WHY IT IS NOT IN THIS FILE
──────────────────────────────────────────────────────────
`design-lite` and the sign-in portal keep a literal `ICONS = [...]` here. That is right for them:
each is a handful of hand-written HTML documents whose every glyph is visible in one read. These
apps name icons at a couple of hundred sites each, across props, object fields, ternaries, lookup
maps, the mock fixtures under `public/mock/` and — in `lakehouse` — a 156-name picker list in
`src/data/popularIcons.json`. A literal list over that surface is a list that rots, and it rots
into the failure above, silently, with a green build.

`scripts/icon-scan.mjs` computes it instead, and this script asks that file rather than
reimplementing the scan: one scanner, used by this script, by `vite.config.ts`'s `iconFont()`
plugin and by `scripts/check-css.mjs`. Two scanners that agree today are two scanners that disagree
later.

WHERE THE BYTES COME FROM
─────────────────────────
`node_modules/@fontsource-variable/material-symbols-outlined` — a real dependency, so the version
is pinned in `package.json` and auditable rather than being a binary somebody dropped in years ago.
Its **wght-only** build specifically: the axis-complete file is 4 MB against 750 kB.

Reading from the package rather than from a sibling app's checked-in copy is deliberate. A subset of
a subset has no traceable provenance, which is why `src/generated/icon-font.ts` records a sha256 of
the package file this cut came from and `check-css` asserts it still matches.

WHEN IT RUNS
────────────
`vite.config.ts` runs it, on any build or dev start where the scanned glyph set no longer matches
the checked-in font. On a tree that is already in step it does not run at all — which is what keeps
Python off the critical path of an ordinary build and out of the Docker image, where the builder
stage is `node:24-alpine` and has no Python. Run it by hand when you want to force a re-cut:

    npm install
    pip install fonttools brotli
    python3 scripts/subset-icons.py

WHAT IT WRITES, AND WHY THE @font-face IS NOT IN `styles/index.css` ANY MORE
───────────────────────────────────────────────────────────────────────────
Four things, three of them generated:

  · `public/assets/fonts/material-symbols-<hash>.woff2` — the cut font. The name is a content hash,
    so a changed glyph set is a changed URL and a cache can never serve yesterday's font under
    today's name. That defect is not hypothetical: it was measured on the sign-in portal, where a
    browser kept rendering the WORD for a newly added icon because the fixed filename still
    resolved to the copy it already held.
  · `src/generated/icon-font.css` — the `@font-face`, which used to live in `src/styles/index.css`.
    It had to move: that stylesheet is copied BYTE-FOR-BYTE into every console built on this
    template, each console scans its own code, so each one's font hash differs — writing the hash
    into the shared sheet would make it differ between apps forever and break the `cmp` check
    CLAUDE.md prescribes. `index.css` now carries a one-line `@import` that is identical in every
    app, and the per-app part is here.
  · `src/generated/icon-font.ts` — the same filename as a typed constant, for `Document.tsx`'s
    `<link rel="preload">`, plus the cut list and the source font's hash. That metadata is what
    lets the Vite plugin decide whether a re-cut is needed WITHOUT running Python.
  · `scripts/material-symbols-glyphs.txt` — every icon name the pinned font can RENDER. This is
    the file that lets `icon-scan.mjs` resolve a candidate token against the real font with no font
    parser and no dependency in Node.

    Renderable NAMES, not glyph names, and the difference is 368 of them: an icon is drawn by a
    ligature substitution, and this font has 4,271 ligature sequences against 4,013 glyphs, so
    `smartphone` substitutes to a glyph called `mobile`, `phone` to `call`, `draft` to `note`.
    Resolving against the glyph order dropped every alias, and a dropped name renders as a word —
    five cells of the lakehouse console's icon picker, which offers `developer_mode`, `draft`,
    `location_on`, `phone` and `smartphone`. `ligature_map` below is the whole account.

VERIFY AFTERWARDS, in a browser, that every icon still draws. A missing glyph does not fail loudly;
`document.fonts.check()` returns true for a family whose `src` 404s, and a subset that is missing
one name looks perfect on every page that does not use it.
"""

import hashlib
import io
import json
import os
import re
import subprocess
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(
    ROOT, 'node_modules', '@fontsource-variable', 'material-symbols-outlined',
    'files', 'material-symbols-outlined-latin-wght-normal.woff2',
)
FONTS = os.path.join(ROOT, 'public', 'assets', 'fonts')
GENERATED = os.path.join(ROOT, 'src', 'generated')
INVENTORY = os.path.join(ROOT, 'scripts', 'material-symbols-glyphs.txt')
SCANNER = os.path.join(ROOT, 'scripts', 'icon-scan.mjs')

# `material-symbols-<anything>.woff2`, plus the fixed name this scheme replaced. Used to prune
# every earlier cut out of `public/assets/fonts/` — a hash-named file is never overwritten (a
# changed glyph list writes a NEW name), so without this the directory grows one dead 4-50 kB font
# per change and every one of them keeps shipping in the image.
STALE = re.compile(r'material-symbols(-[A-Za-z0-9_-]+)?\.woff2')


def content_name(data):
    """`material-symbols-<hash>.woff2` — the served name for a cut.

    Twelve hex characters of SHA-256, the same length as the hashes Vite writes beside it in
    `assets/`. This is a cache key, not a security boundary.

    The name is derived from CONTENT rather than from anything descriptive for two reasons. A
    changed glyph set must produce a changed URL, or caches serve the old font (measured — see the
    module docstring). And two apps whose glyph sets happen to be identical resolve to the same
    name, so the CDN in front of them serves one file.
    """
    return 'material-symbols-%s.woff2' % hashlib.sha256(data).hexdigest()[:12]


def scan_icons():
    """The icon-NAME list, from `scripts/icon-scan.mjs` — the one scanner.

    Shelling out to Node rather than porting the scan into Python is the point: the Vite plugin and
    `check-css` both need this answer at times when Python may not be installed, so Node has to own
    it, and a second implementation here would be a second implementation to keep in step.

    The scanner needs `material-symbols-glyphs.txt` to resolve candidates, and this script is what
    writes that file — so on a first run the inventory is written FIRST (see `main`) and the scan
    happens after. A failure here is fatal rather than falling back to a literal list: a silent
    fallback would cut a font for the wrong app.
    """
    result = subprocess.run(
        ['node', SCANNER, '--json'],
        cwd=ROOT, capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        sys.stderr.write(result.stderr)
        raise SystemExit('scripts/icon-scan.mjs failed — cannot decide what to cut')
    return json.loads(result.stdout)['icons']


def ligature_map(font):
    """Every icon name the font can RENDER, mapped to the glyph it substitutes to.

    ── Why this is not `font.getGlyphOrder()`, which is what it used to be ──────────────────

    An icon is drawn by writing its name as text and letting the `liga` feature substitute the
    letters for one glyph. The obvious assumption is that the name and the glyph are the same
    string, and for most of this font they are — but measured on the pinned file: **4,271
    renderable names against 4,013 glyph names, so 368 names are ALIASES.** `smartphone`
    substitutes to a glyph called `mobile`, `phone` to `call`, `draft` to `note`, `location_on`
    to `place`, `developer_mode` to `mobile_code`.

    Resolving candidates against the glyph order therefore DROPPED every one of those names, and
    a dropped name renders as a word. It was not hypothetical: the lakehouse console's
    `InlineIconPicker` offers 156 icons and five of them (`developer_mode`, `draft`,
    `location_on`, `phone`, `smartphone`) are in that alias set, so five cells of its picker
    would have shown their own names. The identity assumption held for `design`'s own 195 by
    luck — the eight aliases it matches are all false-positive candidates (`class`, `clear`,
    `create`, `email`, `message`, `people`, `phone`) rather than icons it draws.

    Two traps in reading the table, both of which produced a confidently wrong answer first:

      · the substitution rules are wrapped in `ExtensionSubst`, so a walk that only looks at
        `LigatureSubst` finds ZERO ligatures in a font with 4,271 of them;
      · a ligature's components are GLYPHS, and this font maps both cases of every letter to the
        same glyph. A reverse cmap built with `setdefault` therefore hands back the UPPERCASE
        character (codepoints are visited in order, so `A` beats `a`), which produces an
        inventory of 4,271 names that are all spelled `SMARTPHONE` and match nothing.
    """
    reverse = {}
    for codepoint, name in font.getBestCmap().items():
        reverse.setdefault(name, chr(codepoint))

    names = {}

    def read(subtable):
        kind = type(subtable).__name__
        if kind == 'LigatureSubst':
            for first, ligatures in subtable.ligatures.items():
                for ligature in ligatures:
                    chars = [reverse.get(g) for g in [first] + list(ligature.Component)]
                    if all(chars):
                        names[''.join(chars).lower()] = ligature.LigGlyph
        elif kind == 'ExtensionSubst':
            read(subtable.ExtSubTable)

    for lookup in font['GSUB'].table.LookupList.Lookup:
        for subtable in lookup.SubTable:
            read(subtable)
    return names


def write_inventory(names):
    """Every icon name the pinned font can render, one per line.

    This exists so `icon-scan.mjs` can resolve its candidate tokens against the real font in
    Node, with no font parser and no dependency. It is a derived file with a recorded provenance
    (the sha256 of the package woff2, in `src/generated/icon-font.ts`), not a hand-kept list — if
    the package version moves, that hash stops matching and the Vite plugin demands a re-run.

    What it holds is the LIGATURE names, not the glyph order — see `ligature_map` for the 368
    aliases that distinction is worth, and for the five cells of the lakehouse picker that read
    as words before it was fixed.
    """
    with open(INVENTORY, 'w', encoding='utf-8') as fh:
        fh.write(
            '# GENERATED by scripts/subset-icons.py — every icon name that\n'
            '# @fontsource-variable/material-symbols-outlined (wght-only build) can RENDER,\n'
            '# i.e. every ligature input sequence, which is 4271 names against 4013 glyphs:\n'
            '# 368 of them are aliases (smartphone -> glyph mobile, phone -> call, draft -> note).\n'
            '# Read by scripts/icon-scan.mjs to resolve a candidate token against the real font.\n'
            '# Do not edit; re-run the script.\n'
        )
        fh.write('\n'.join(sorted(names)))
        fh.write('\n')


def write_css(filename):
    """The `@font-face`, generated per app.

    Everything here used to be a hand-written block in `src/styles/index.css` and the two
    deliberate differences from the package's own `wght.css` survive the move: the family is named
    `Material Symbols Outlined` (the package appends `Variable`, and every component and the
    `.material-symbols-outlined` class spell it without), and the source is asked for as `woff2`
    rather than with the legacy `woff2-variations` hint.

    One thing DID change. The old face declared `font-weight: 100 700`, describing the variable
    file's axis; this one is instanced at 400 and says so. Nothing requests another weight — the
    class pins `font-weight: normal` and `'wght' 400` — and a face that claims a range it does not
    have would make the browser pick this file for a 700 request and then synthesise faux-bold from
    it, which is worse than not matching.

    `format('woff2')` and nothing else, on purpose: every browser that can render this app's
    stylesheet (`color-mix()`, `:has()`, container queries — see `build.cssTarget` in
    `vite.config.ts`) has supported woff2 for years, so a `woff`/`ttf` fallback would be two more
    files nothing ever fetches.
    """
    path = os.path.join(GENERATED, 'icon-font.css')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(
            '/* GENERATED by scripts/subset-icons.py — do not edit.\n'
            '   ────────────────────────────────────────────────────────────────────────────\n'
            '   The `@font-face` for the cut icon font. It lives here rather than in\n'
            '   `src/styles/index.css` because that sheet is copied byte-for-byte into every\n'
            '   console built on this template, while the filename below is a hash of THIS app\'s\n'
            '   glyph set — so it differs per app by construction. `index.css` imports this file\n'
            '   with a line that is identical everywhere; see `scripts/subset-icons.py`.\n'
            '\n'
            '   The face is instanced at wght 400 and there is no `woff`/`ttf` fallback: modern\n'
            '   engines only, which is the same window `build.cssTarget` already assumes. */\n'
            '@font-face {\n'
            "  font-family: 'Material Symbols Outlined';\n"
            '  font-style: normal;\n'
            '  font-display: swap;\n'
            '  font-weight: 400;\n'
            "  src: url('/assets/fonts/%s') format('woff2');\n"
            '}\n' % filename
        )


def write_ts(filename, source_hash, icons):
    """The filename as a typed constant, plus the metadata the build reads.

    Three consumers, and each needs a different field. `Document.tsx` builds its `<link
    rel="preload">` from `file` — a preload URL cannot be written by hand once the name is a
    content hash. `vite.config.ts`'s `iconFont()` plugin compares `icons` with a fresh scan and
    `source` with the installed package, which is how it decides whether Python needs to run at all
    — so this file is the reason an ordinary build does not need Python. `check-css` asserts all of
    it agrees with what is on disk.

    `icons` holds NAMES, not glyph names, which is the distinction 368 of this font's icons turn
    on (see `ligature_map`). It is what a fresh scan produces, so it is the only list the two
    Node-side consumers can compare against without a font parser.

    Emitted as a plain JSON array so the plugin can `JSON.parse` the object literal without a
    TypeScript parser, and so a diff on this file reads as "these icons changed" rather than as a
    binary blob moving.
    """
    path = os.path.join(GENERATED, 'icon-font.ts')
    payload = json.dumps(
        {'file': filename, 'source': source_hash, 'icons': icons},
        indent=2, ensure_ascii=False,
    )
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(
            '/* GENERATED by scripts/subset-icons.py — do not edit.\n'
            ' *\n'
            ' * `file`   — the cut font in `public/assets/fonts/`, named by its own content hash.\n'
            ' *            `Document.tsx` preloads it from here, because a hashed name cannot be\n'
            ' *            written by hand.\n'
            ' * `source` — sha256 (12 hex) of the `@fontsource-variable/material-symbols-outlined`\n'
            ' *            file this was cut from. `check-css` asserts the installed package still\n'
            ' *            matches, so "a subset of unknown provenance" is not a state this can\n'
            ' *            reach.\n'
            ' * `icons`  — the NAMES the source writes, from `scripts/icon-scan.mjs`. Not glyph\n'
            ' *            names: 368 of the icon names in this font are aliases for a\n'
            ' *            differently named glyph (smartphone -> mobile), and the cut carries\n'
            ' *            fewer glyphs than names whenever two names share one. The Vite plugin\n'
            ' *            compares a fresh scan against this on every build and re-cuts when they\n'
            ' *            differ; that is the whole reason an ordinary build needs no Python.\n'
            ' */\n'
            'export const ICON_FONT = %s as const;\n' % payload
        )


def main() -> int:
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
        from fontTools.varLib import instancer
    except ImportError:
        print('fontTools is missing. `pip install fonttools brotli`, then run this again.')
        return 1

    if not os.path.exists(SRC):
        print('source font not found: %s\nrun `npm install` first.' % SRC)
        return 1

    os.makedirs(FONTS, exist_ok=True)
    os.makedirs(GENERATED, exist_ok=True)

    pinned = open(SRC, 'rb').read()
    source_hash = hashlib.sha256(pinned).hexdigest()[:12]

    font = TTFont(SRC)
    ligatures = ligature_map(font)
    # The inventory FIRST: the scanner cannot resolve a single candidate without it, so on a fresh
    # clone the order here is the difference between working and reporting an empty icon set.
    write_inventory(ligatures)

    icons = scan_icons()
    # Belt and braces. `icon-scan.mjs` already resolves against the inventory this run just wrote,
    # so a name outside the font can only mean the two files disagree — which would come back from
    # fontTools as an opaque KeyError several frames deep.
    unknown = sorted(set(icons) - set(ligatures))
    if unknown:
        print('the font cannot render: %s' % ', '.join(unknown))
        return 1
    if not icons:
        print('the scan found no icon names — refusing to cut an empty font')
        return 1

    # NAMES in, GLYPHS out. The subsetter takes glyph names, and 368 of this font's icon names are
    # not glyph names — see `ligature_map`. Passing the names straight through is what dropped
    # `smartphone` and four of its neighbours out of the lakehouse picker.
    #
    # It is a set, and smaller than `icons` whenever two names alias the same glyph: an app that
    # draws both `phone` and `call` cuts in ONE glyph and keeps both ligature rules for it.
    glyphs = sorted({ligatures[name] for name in icons})

    static = instancer.instantiateVariableFont(font, {'wght': 400}, inplace=False)
    # `recalcTimestamp = False`, and it is load-bearing rather than tidy.
    #
    # `TTFont.save()` stamps `head.modified` with the current time by default, so an identical
    # glyph list produced a DIFFERENT file on every run — and since the served name is a hash of
    # that file, a re-cut that changed nothing still changed the URL. Measured before this line:
    # two runs over the same 195 glyphs gave `6cd634148ade` at 17,008 bytes and `fcd3c0905a2c` at
    # 17,016 (the timestamp is a fixed-width field, but brotli compresses the two differently, so
    # even the SIZE moves).
    #
    # That made the whole scheme dishonest in the one way that matters: a content-addressed name
    # has to be a function of content alone, or `git status` is dirty after every build and the
    # cache key stops meaning "these are the same bytes".
    static.recalcTimestamp = False
    tmp = os.path.join(FONTS, 'instanced.tmp.ttf')
    static.save(tmp)

    options = subset.Options()
    options.layout_features = ['liga', 'rlig', 'ccmp']
    options.layout_closure = False
    options.notdef_outline = True
    options.drop_tables += ['STAT', 'gasp', 'prep']

    subsetter = subset.Subsetter(options=options)
    out = TTFont(tmp)
    out.recalcTimestamp = False  # see the note above — the served name is a hash of these bytes
    # `text=` keeps the letters, `glyphs=` keeps the icon glyphs; the ligature rules that join the
    # two survive because both ends of them are retained.
    #
    # The letters come from the NAMES rather than from the glyphs, and that is the load-bearing
    # half of the alias fix: the rule for `smartphone` is spelled out of the letters of
    # `smartphone`, so cutting the letters of `mobile` would keep the target glyph and throw away
    # the only way to reach it.
    subsetter.populate(glyphs=glyphs, text=''.join(sorted(set(''.join(icons)))))
    subsetter.subset(out)
    out.flavor = 'woff2'
    # Written to a buffer FIRST, because the file's name is its content's hash and there is no name
    # to write to until the bytes exist. `fontTools` takes any binary file object.
    buffer = io.BytesIO()
    out.save(buffer)
    data = buffer.getvalue()
    os.remove(tmp)

    # ── Prove it, on the artefact ────────────────────────────────────────────────────────────
    #
    # Read the file that was just produced and assert every requested NAME still has a ligature
    # rule in it. Nothing else in this repo can catch a failure here: the build is green, the page
    # renders, and the only symptom is one cell showing the word `smartphone` on whichever screen
    # happens to use it.
    #
    # It is a check on OUTPUT rather than a check that the inputs looked right, which matters
    # because the thing being trusted is fontTools' pruning — "the target glyph and the component
    # letters both survive, therefore the rule survives" is a claim about someone else's code, and
    # `layout_closure = False` is explicitly telling that code to be aggressive about dropping
    # layout rules.
    cut = ligature_map(TTFont(io.BytesIO(data)))
    lost = sorted(set(icons) - set(cut))
    if lost:
        print('the cut font can no longer render %d name(s): %s' % (len(lost), ', '.join(lost)))
        return 1

    filename = content_name(data)
    with open(os.path.join(FONTS, filename), 'wb') as fh:
        fh.write(data)
    write_css(filename)
    write_ts(filename, source_hash, icons)

    aliases = sorted(name for name in icons if ligatures[name] != name)
    print('%d names / %d glyphs -> %s (%.1f kB, from %.0f kB — %.1f%% of the full font)' % (
        len(icons), len(glyphs), filename, len(data) / 1024, len(pinned) / 1024,
        100.0 * len(data) / len(pinned),
    ))
    if aliases:
        # Named out loud because they are the class of name that used to be silently dropped, and
        # because a reader checking "did my icon get cut in" will not find it in the glyph list.
        print('   %d alias name(s): %s' % (
            len(aliases), ', '.join('%s→%s' % (n, ligatures[n]) for n in aliases),
        ))

    for stale in sorted(os.listdir(FONTS)):
        if STALE.fullmatch(stale) and stale != filename:
            os.remove(os.path.join(FONTS, stale))
            print('   pruned  %s' % stale)
    return 0


if __name__ == '__main__':
    sys.exit(main())
