# The nav-and-scroll pass: three changes, and where every line of them is

A **change index** for one pass of work, 2026-08-23. Three things were fixed and they share one
subject — what a phone overlay is allowed to do to the shell's bar, and what a second column is
allowed to do to the first one's scroll:

| # | change | route | why it exists |
| --- | --- | --- | --- |
| 1 | the phone panel stops covering the bar | `/cards` | tapping `left_panel_open` turned iOS Safari's status band from translucent to opaque |
| 2 | the chrome sits at BOTH ends of the scroll, and the companion can move it | `/cards` | the column had to be able to open at the FOOT of its content without arriving with its toolbar already gone |
| 3 | the same pushed-screen shape on `/settings` | `/settings` | the phone list was unmounted when a section opened, so coming back lost the reader's place in it |

**This file is the map; [`fix-header.md`](fix-header.md) is the territory.** Every defect story, every
measurement and every wrong version that was tried lives there — §1 for change 1, §2 for change 2, §5
for change 3. What is here is the method in compressed form and the exact code locations, because that
is what a reader needs when they are about to touch one of these files rather than understand why it
looks like this.

Line numbers are from the state this file was written in and **will drift**; each row carries a grep
anchor that will not. `rg -n '<anchor>' design/src` finds it whatever has moved.

---

## 0 · The one rule all three obey

> **A phone overlay must not cover the shell's bar, and a column must not scroll another column's
> content.**

Both halves are the same mistake in different clothes: something taking over a surface that belongs to
somebody else. The bar owns the top band — it is the only thing painting a `backdrop-filter` into the
status area, and anything opaque on top of it makes iOS look like the browser changed. The first column
owns the reading position — a gesture in the second column may ask for the chrome, and must not move
the article to get it.

---

## 1 · `/cards`: the phone panel starts below the bar

**What was wrong.** The companion `<aside>` was `fixed inset-y-0`, i.e. it began at the viewport's top
edge and painted a flat `--aurora-gradient-2` over the 47px status band, the 76px bar and the bar's
68px blur strip. Measured at 393×852: **123 pixels of chrome covered**, against 0 for a `/settings`
section screen.

**The method.** Six changes, all in the route file except the token:

| what | where | anchor |
| --- | --- | --- |
| the panel starts at the bar's bottom instead of the viewport's top | `src/routes/cards.tsx:1109` | `top-[calc(var(--safe-top)+var(--phone-chrome-h))] md:top-0` |
| it paints nothing below `md`, so the backdrop is the page's own gradient | `src/routes/cards.tsx:1138` | `md:bg-[var(--aurora-gradient-2` |
| the article gives way, keeping its box and leaving the a11y tree | `src/routes/cards.tsx:746` | `max-md:group-has-[[data-panel-lock]:checked]:invisible` |
| the bar becomes a pushed screen's bar — back arrow, the panel's name, the article's actions gone | `src/routes/cards.tsx:582–620` | `title: panelOpen()` |
| the signal that MIRRORS the checkbox, and the one writer that moves both | `src/routes/cards.tsx:465–472` | `let panelBox` / `const setPanel` |
| the scrim exists in one band only (`md`–`lg`), because below `md` there is no page behind to dim | `src/routes/cards.tsx:1019` | `md:group-has-[[data-panel-lock]:checked]:block` |
| nothing inside the panel is sticky, bleeding or paying the safe area below `md` | `src/routes/cards.tsx:1258` and `:1268` | `md:sticky z-10` / `max-md:hidden flex items-center gap-2` |
| **the token**: the phone bar's own height, 76px and 84 from `sm` | `src/styles/index.css:501` and `:572` | `--phone-chrome-h: calc(` |

**Why one length is enough at every scroll offset.** The bar is `sticky top-[var(--safe-top)]` *and*
carries `-mt-3 sm:-mt-4`, which cancels the shell row's top padding — so its box starts at exactly
`var(--safe-top)` whether the document is scrolled or not. `Toolbar.tsx:911` is the pin, `:950` the
strip's geometry, `:983` its `blur(14px)`, `:986` its one-ended mask. None of those changed; the point
was to stop touching them.

**Confirmed on the device.** This is the only one of the three that could not be verified locally —
Chromium composites the strip correctly either way.

---

## 2 · `/cards`: the chrome at both ends, and a column that can ask for it

Three defects in sequence, each found after the previous fix shipped. The mechanisms are independent
and all three are live.

### 2a Two windows instead of one

**The method.** One scroll-driven animation per END of the prose scroll, on each of three subjects:
`0 76px` normal, and `calc(100% - 76px) 100%` reversed. Both `forwards`, and the ORDER matters — where
both are in effect the later one wins, and `forwards` is what makes the reversed one's *end boundary*
fill with the resting keyframe instead of filling nothing.

| what | where | anchor |
| --- | --- | --- |
| the two windows on both columns, plus `height: 100%` as a real declaration | `src/styles/index.css:1406` | `.col-rise {` |
| the same two windows on the shell's `<header>` | `src/styles/index.css:1416` | `[data-shell-content]:has(.col-rise) > header {` |
| the keyframes | `src/styles/index.css:1304`, `:1344` | `@keyframes col-rise` / `bar-collapse` |
| the timeline: declared on the prose, scoped to the content column | `src/styles/index.css:1358`, `:1362` | `timeline-scope: --prose` |

`height: 100%` as a plain value is the belt to that braces: **an unfilled animation phase is not a
neutral state, it is the absence of every property the animation sets.** For the bar and the article
card that is indistinguishable from resting, which is why it passed a measurement; the companion's slot
is `self-start` around an absolutely positioned box, so it collapsed to ~0px and was reported as "the
right card is almost invisible".

### 2b The tail, which is what makes an end-anchored window possible

Growing the columns gives the scroller 76px more height, which takes 76px OFF its scrollable range —
exactly the width of the window the second end is measured over, so "the last 76px" annihilates
itself. Measured: 506px of range at rest, 430 grown.

| what | where | anchor |
| --- | --- | --- |
| the spacer's travel, 0 → 76px on the same two windows | `src/styles/index.css:1335`, `:1428` | `@keyframes prose-tail` / `.prose-tail {` |
| the element, with the two figures that are the page's | `src/routes/cards.tsx:980` | `prose-tail h-0 -mt-4 shrink-0` |

`shrink-0` is load-bearing and was measured: without it the animation reported `progress: 1` while the
height computed to `0px`, because a flex column whose content overflows shrinks whatever can shrink and
an empty spacer's min-content is zero.

### 2c The second column pins the chrome, and never moves the article

**Two wrong answers came first** (forward the whole delta → it dragged the reading position; forward it
clamped to 76px → from the middle of a long article there is no nearby end, so a hidden toolbar could
not be brought back at all). Both assumed the column has to move the prose. It does not: it asks for
the chrome directly.

| what | where | anchor |
| --- | --- | --- |
| the pin: `present` / `away`, written as one attribute | `src/routes/cards.tsx:412–418` | `const pinChrome` |
| the CSS that outranks the animation — `!important`, on the columns, the tail AND the bar | `src/styles/index.css:1471–1498` | `data-chrome-pin` |
| the wheel handler: three cases, `lg` only, `preventDefault` on the unusable one | `src/routes/cards.tsx:420–452` | `const chainToProse` |
| where it is bound | `src/routes/cards.tsx:1419` | `ref={chainToProse}` |
| the hand-back — the reader's own gesture over the prose drops the pin AND disarms the anchor | `src/routes/cards.tsx:362`, bound at `:925–930` | `const takeOver` |

```
down over the second column  →  data-chrome-pin="present"   the header comes back, wherever the article is
up over the second column    →  data-chrome-pin="away"      it goes away again
any gesture over the article  →  the attribute is deleted    the two windows own the chrome again
```

`!important` is not decoration here: an animation in effect beats every normal declaration, so a pin
without it changes nothing at all. The pin covers the TAIL as well, which is what keeps the scroll
range invariant (measured: `max` 2445 in every pinned and unpinned state).

### 2d The anchor, the menu option, and the fixture

| what | where | anchor |
| --- | --- | --- |
| which end the column opens at, persisted and validated on read | `src/routes/cards.tsx:243`, `:253` | `type StartAt` |
| the apply, `lg` only (below it the prose is not a scroller) | `src/routes/cards.tsx:335` | `const anchor` |
| the `ResizeObserver` that runs it BEFORE paint, plus a `document.fonts.ready` re-anchor | `src/routes/cards.tsx:343` | `const observeProse` |
| the two menu rows, in the array that feeds both the desktop `Dropdown` and the phone overflow | `src/routes/cards.tsx` — `menu()` | `columns.startTop` |
| the dictionary | `src/locales/en.ts`, `public/assets/locales/zh.json` | `startBottom` |
| the article rendered three times, as a fixture | `src/routes/cards.tsx:176–182` | `ARTICLE_PASSES` |

A ref callback fires before the element is in the document, Solid 2 has no `onMount`, and `onSettled`
is once-per-owner — a `ResizeObserver`'s first delivery is the hook that lands after layout and before
paint. Objects with ids rather than the eight keys repeated, because `<For>` in v2 is keyed by VALUE.

---

## 3 · `/settings`: the same shape, so the list keeps its place

**What was wrong.** Below `md` the root list was `<Show when={wide() || atRoot()}>` — opening a section
unmounted it, so coming back re-rendered it at the top. A reader halfway down a long settings list had
to find their place again.

**The method.** The §1 shape, applied to the section column. All of it is in one file,
`src/routes/settings/[[section]]/[[panel]].tsx`:

| what | where | anchor |
| --- | --- | --- |
| the section column is a pushed SCREEN below `md`, starting at the bar's bottom | `:1406` | `fixed inset-x-0 bottom-0 top-[calc(var(--safe-top)+var(--phone-chrome-h))]` |
| the list is mounted at EVERY depth and gives way with `invisible` | `:966–1001` | `class={['flex flex-col px-1', !atRoot() && 'invisible']}` |
| the document lock, conditional so it lifts at the root and above `md` | `:1379` | `data-scroll-lock={!wide() && !atRoot()` |
| both directions animate, with `visibility` riding in the transition list | `:437` | `transition-[translate,visibility]` |
| the memos that keep the LEAVING section's content on screen for its 300ms exit | `:506–510` | `const paneSection` |
| the clip that had to become conditional | `:955` | `md:overflow-x-clip` |
| the scroll the router zeroes, remembered before it happens | `:551–553`, bound at `:1000` | `rememberListScroll` |
| the re-assert, in a `queueMicrotask` | `:562` | `queueMicrotask(() => window.scrollTo` |

Two traps in there are the transferable part:

- **`overflow: clip` paint-clips a `position: fixed` DESCENDANT.** `<main>` sits inside the shell's
  `px-3`, so an unconditional `overflow-x-clip` cut the fixed screen 12px in on both edges. It is
  `md:overflow-x-clip` now, with `[data-shell-content]` (full viewport width) still backstopping the
  axis. Same trap `CLAUDE.md` records for the bar's own blur strip, met from the other side;
- **a scroll lock does not survive a router PUSH.** `@solidjs/router` calls `scrollToHash(hash, scroll)`
  on every push — with no hash that is `window.scrollTo(0, 0)` — and its restoration only runs on a
  history traversal. A phone `/settings` pushes (`back` is an `<a href>`). Hence a handler that reads
  the offset before the router's, and a `queueMicrotask` for the re-assert: Solid 2 flushed that update
  **synchronously inside the click handler**, so a direct `scrollTo` landed *before* the router's zero
  and was overwritten.

Both are written up in [`solidjs-v2-features.md`](solidjs-v2-features.md) §10.4–§10.5 together with the
third thing that pass found — **the Solid 2 compiler does not implement JSX fragments**: `<>…</>`
typechecks and then fails `vite build` with *"Fragments and spread children are not implemented in the
AST-native milestone yet"*. `tsc` green, build red.

---

## 4 · Everything this pass touched

```
design/src/routes/cards.tsx                         changes 1, 2
design/src/routes/settings/[[section]]/[[panel]].tsx change 3
design/src/styles/index.css                         --phone-chrome-h, @property --shell-chrome-h,
                                                       @keyframes prose-tail, the two windows,
                                                       the [data-chrome-pin] block
design/src/locales/en.ts                            columns.startTop / columns.startBottom
design/public/assets/locales/zh.json                the same two
design/docs/fix-header.md                           the long form: §1, §2, §5
design/docs/phone-adaptation.md                     §4, the rule change 1 produced
design/docs/solidjs-v2-features.md                  §10.4, §10.5
design/docs/bug-fixes.md                            the dated entry for change 1
```

**`styles/index.css` is shared byte-for-byte with `lakehouse` and `idaas`**, so it
was copied to both; the parity loop in `CLAUDE.md` §The consoles reports only the documented
exemptions afterwards. Nothing in those two consoles reads `--phone-chrome-h`, `.prose-tail` or
`data-chrome-pin` yet — the CSS change is additive — but `--phone-chrome-h` is the token any of them
should reach for the next time an overlay is tempted to start at `top: 0`.

Change 3 was **not** carried to the consoles: their `/settings` pages, `nav.ts`, `Sidebar` and
dictionaries are per-app files.

---

## 5 · Verifying any of it again

Gates, from inside `design/` (the manifest is frozen, so two of them are run as FILES):

```bash
npx tsc --noEmit
npx vite build                      # into dist/, because check-locales reads it
node scripts/check-locales.mjs
node scripts/check-css.mjs
```

For the numbers, drive `playwright-core` directly against a real build — a shared `playwright-cli`
session returns other agents' pages:

```js
import { chromium } from '<global>/@playwright/cli/node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: '~/.cache/ms-playwright/chromium-1208/chrome-linux/chrome' });
const p = await b.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
await p.addStyleTag({ content: ':root { --safe-top: 47px !important; --safe-bottom: 34px !important; }' });
```

Four things to read rather than look at, each of which cost a round in this pass:

- **the SLOT's height, not the card's** (`.col-rise` at index 1, or the `aside`'s own rect). The article
  card is a stretched flex item and the bar's resting state is its own default, so both look right when
  the animation is not applying at all;
- **`prose.scrollHeight - prose.clientHeight` in BOTH states.** If it changes when the columns grow, an
  end-anchored window is annihilating itself again;
- **the ENDS, not just the middle**: sample 0, 40, 76, the middle, `max-76`, `max-36`, `max`. The first
  version of change 2 was measured at three offsets, all inside the first window;
- **`documentElement.scrollTop` before, during and after** for change 3. The first and third must be
  equal; a router push zeroes it, and nothing about the lock says so.

Kill every preview server by explicit PID. `pkill -f`/`pgrep -f` match the calling shell's own command
line and have killed an in-flight `git commit` in this repo.
