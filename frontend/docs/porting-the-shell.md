# Porting the shell into an existing console

This is the mechanical companion to [`phone-adaptation.md`](phone-adaptation.md). That file answers
*how should this page behave on a phone*; this one answers *how do I move the template's current
shell into a console that already has its own application in it*, which is a different job with
different failure modes — nearly all of them silent, and nearly all of them a file copied one
directory too widely.

It lives beside `phone-adaptation.md` rather than inside it on purpose. The shell port is not
phone-specific (the file sets, the exemptions and the gates are the same for any change to the
shared layer), and `coding-conventions.md`'s meta-rule is that a rule with two homes only ever gets
updated in one of them.

The authority for the file sets is the root `CLAUDE.md` §"The consoles". **Nothing here restates a
count**, because the consoles are ported one at a time and any number is a snapshot of somebody's
afternoon.

---

## 1. Three file sets, and only one of them is a `cp`

| set | files | how to move it |
| --- | --- | --- |
| **verbatim** | `src/components/ui/**`, `src/lib/**`, `src/styles/index.css` | copy byte-for-byte, then prove it with the `cmp` loop |
| **hand-copied** | `src/components/layout/**` | read the diff and port the CHANGE, not the file |
| **per-app, never overwritten** | `src/components/layout/nav.ts`, `src/locales/en.ts`, `src/components/ui/Logo.tsx`, `src/components/ui/index.ts`, and `src/lib/streamClient.ts` in idaas | leave alone; add to them |

The loop that proves the first set, run from the template:

```bash
cd design && for app in ../prototype/lakehouse ../prototype/idaas; do
  echo "── $app"
  for f in $(cd src && find lib components/ui styles -type f | sort); do
    if [ ! -f "$app/src/$f" ]; then echo "   MISSING  $f"
    else cmp -s "src/$f" "$app/src/$f" || echo "   DIFFERS  $f"; fi
  done
done
```

**`MISSING` is the line to read first, and the published loop could not print it.** The original
version tested `cmp -s` alone. Verified: `cmp -s present absent` exits **2** and, because `-s`
silences it, prints nothing at all — so a file the console does not have was reported as `DIFFERS`,
indistinguishable from a file it has and has edited. Those are opposite problems: one is a `cp`,
the other needs a diff read. The `-f` test above separates them, and it is what turned "this console
has 13 differing shared files" into "this console is missing four of them outright".

### What a blind `cp` over the "never overwritten" set costs

Each of these is silent or misleading, which is why they get named individually:

- **`nav.ts`** — it *is* the console's sidebar and its `/search` index, built from that app's own
  `paths`. Overwrite it and every `href` names a route the console does not have. Best case the app
  stops compiling; worst case a route name coincides and the sidebar quietly links to the
  template's demo pages.
- **`ui/index.ts`** — every console appends its own exports below a marked divider. Overwrite it and
  you delete all of them at once, so `tsc` reports dozens of errors in `routes/` and none in the
  file you actually broke.
- **`lib/streamClient.ts`** (idaas only) — it appends `unaryGet()` and `command()`, the same
  transport under names that read as a read and a mutation. **They are the last lines of the file**,
  so the diff hides below the fold and the deletion looks like a whitespace change right up until
  `tsc` names a call site.
- **`ui/Logo.tsx`** — the console renders the template's brand mark under its own hostname. Nothing
  fails; it just looks like the wrong product.

### `components/layout/` is where the same bug lands in every copy

This directory is hand-copied, and the consequence is on record: a three-line fix to
`ProfileMenu`'s disclosure reset was missing from *every* console simultaneously, because there is
no mechanism that carries it. Port the change, not the file — each console renames its own
vocabulary inside these files (a `TenantMenu` that reads `org.*` where the template reads
`tenant.*`), so a wholesale copy reverts the product's nouns.

---

## 2. What the current shell added, so you know what to look for

`Header.tsx` and `components/ui/MobileBar.tsx` were merged into one
`components/layout/Toolbar.tsx` and both are deleted; `HeaderBack`/`MobileBarBack` collapsed into
`ToolbarBack`; `createCollapsingTitle` moved to `components/ui/CollapsingTitle.ts`. A console that
still has a `Header.tsx` in `components/layout/` has not taken this pass.

New files in the verbatim set — a port that misses any of these fails at import, which is the good
failure:

| file | what it is |
| --- | --- |
| `components/ui/ButtonGroup.tsx` | the bar's trailing group: one control is a circle, two or three a capsule, past `max` the last slot is an overflow menu |
| `components/ui/CollapsingTitle.ts` | `createCollapsingTitle`, the large-title handshake |
| `components/ui/SearchInput.tsx` | now also exports `PhoneSearch` |
| `lib/createPhoneSearch.ts` | owns the rule a call site gets wrong: closing the field clears the query |
| `lib/navHistory.ts` | `noteVisit()` / `backTarget()` / `markBack()` — leaves the screen FAMILY, does not walk browser history |
| `lib/useMediaQuery.ts` | gained `SHELL_WIDE` and `createWideShell()` |

And changes inside existing shared files that are easy to miss because they are additive rather
than structural: `MenuRow` and `Dropdown` gained the `max-md:` 44px row metrics, `Button` and
`ButtonGroup` gained `htmlFor`, `lib/utils.ts`'s `accountAppUrl()` now derives a path and a `from`
parameter rather than returning a bare origin, and `styles/index.css` carries `.glass-control` and
`.glass-control-hover`.

---

## 3. The locale keys the shared code needs

**Derive this list rather than trusting it** — it is the output of two greps, run from the app's
`src/`:

```bash
# tr() keys: the verbatim-shared layer. Untyped, so a missing one is SILENT.
grep -rhno "tr('[^']*'" components/ui/ lib/ | sed "s/.*tr('//;s/'$//" | sort -u

# t() keys: the hand-copied shell. Typed against MessageKey, so a missing one is a tsc ERROR.
grep -rhno "t('[^']*'" components/layout/ | sed "s/.*t('//;s/'$//" | sort -u
```

That asymmetry is the whole reason to run both. A `t()` key the shell needs and the app's `en.ts`
lacks is a compile error naming the exact key — the failure you want. A `tr()` key it lacks renders
the inline English and passes every gate, so a translated console shows one English word in a menu
and nothing reports it. `check-locales` recovers the `tr()` keys by scanning the shipped bundle for
`tr('…'` literals, which is the only check behind them, and it only *reports* coverage gaps rather
than failing on them.

### `t()` — must exist in the app's `en.ts` or `Toolbar.tsx` will not compile

`common.back`, `common.loading`, `common.search`, `header.closeSearch`,
`header.deleteNotification`, `header.markAllReadShort`, `header.more`, `header.noNotifications`,
`header.notifications`, `header.viewAllNotifications`, `nav.openNavigation`,
`profile.helpSupport`, `settings.title`.

The rest of `components/layout/` adds `nav.closeNavigation`, `nav.collapseSidebar`,
`nav.expandSidebar`, the `profile.*` set (`accountUnavailable`, `administrator`,
`exitFullScreen`, `fullScreen`, `fullScreenRefused`, `fullScreenUnavailable`, `language`,
`logOut`, `openMenu`) and the `tenant.*` set (`copied`, `copiedDetail`, `copyId`, `inviteMember`,
`manageTenant`, `openMenu`, `settings`, `switched`, `switchedDetail`, `switchTenant`) — but those
travel with the file that uses them, so a console that renamed the section keeps its own names.

Two of the thirteen are the ones an in-flight port is actually missing: **`header.more` and
`header.closeSearch`**, both new with the merged bar. Copy the English from the template's
`src/locales/en.ts`; do not invent it, because the Chinese file is keyed off it.

### `tr()` — silent if absent

The new bar's own keys are `actions.more` (`ButtonGroup`'s overflow trigger) and
`ui.searchPlaceholder` / `ui.clearSearch` / `ui.closeSearch` (`SearchInput`, `PhoneSearch`,
`ExpandingSearch`). The rest of the layer's `tr()` surface is unchanged by this port and is
dominated by two families that are worth knowing exist: the `table.*` set (`DataTable`'s pager,
sort and total chips) and the `time.*` set (`formatRelativeTime` — one key per plural form,
`minuteOne` / `minuteOther`, because a sentence must never be concatenated).

---

## 4. The four gates, and why they are invoked as FILES

Every app's `package.json` is the starter's, unedited. What exists is `dev`, `build`, `serve`,
`test`; what does **not** exist is `preview`, `typecheck`, `check-locales` or `check-css`. So from
inside the app:

```bash
npx tsc --noEmit                  # ~0.6s for the template — TS 7 is the native compiler
npx vite build                    # emits dist/client and dist/server, NOT dist
node scripts/check-locales.mjs    # reads dist/client — run it AFTER the build
node scripts/check-css.mjs        # reads dist/client/assets — cssTarget prefixes + the font pin
```

`node scripts/icons/check.mjs` runs from the **repo root**, not from an app, and nothing invokes it
automatically — run it by hand after touching an icon list or the font, because a name the font
does not know renders the NAME as text while `document.fonts.check()` still reports the family as
loaded.

`./scripts/deploy-all.sh --dry-run` from the repo root runs every gate for every app and deploys
nothing, which is the cheapest way to find out whether a port broke a neighbour. It probes for each
gate script *and* for the file, which is the only reason a frozen manifest does not silently skip
its own gates.

---

## 5. The traps that cost a round each

- **`cd X && a & b` runs `b` in the OLD directory.** `&` binds tighter than `&&`, so only `a` gets
  the `cd`. This started a preview server for the wrong app on a port that was then tested against
  — a console's build answering questions about the template, which reads as the template being
  broken. Put each half in its own command, or brace the group.
- **`pkill -f` and `pgrep -f` match your own shell's command line.** `pgrep -f "tsc --noEmit"`
  reports the typecheck still running long after it finished, because the pattern matches the
  `bash -c` wrapper containing it; worse, `pkill -f "vite preview --outDir /tmp/vb-"` once killed
  the very shell that ran it and took an in-flight `git commit` with it. Poll a completion marker
  instead of a process:

  ```bash
  setsid nohup sh -c 'npx tsc --noEmit > /tmp/tsc.log 2>&1; echo "RC=$?" >> /tmp/tsc.log' \
    </dev/null >/dev/null 2>&1 &
  # then poll for `^RC=`, which cannot match anything but itself
  ```

- **A failed build leaves a partial `file-routes.d.ts`, and the errors point everywhere except at
  it.** That file is generated by `filesystem-routing`, it is COMMITTED rather than ignored, and
  `paths` is typed off the `pageRoutes` tuple inside it (`src/router.ts` re-exports
  `Router.paths`). A build that dies partway through regeneration therefore leaves a route table
  missing entries, and the next `tsc` reports an error at every `paths.foo()` call site — i.e. all
  over `nav.ts` and `routes/` — with nothing wrong in any of them. If a port suddenly produces
  dozens of `paths` errors, `git diff -- file-routes.d.ts` before reading a single one of them.
- **`check-locales` reads `dist/`, so it LIES after a build into another output directory.** It
  parses the shipped bundle rather than the source, which is the point — the gate sees what ships —
  and it means an out-of-tree build silently validates whatever `dist/` was left from before. One
  run reported two keys as untranslated that had already been fixed, and would as happily have
  passed a broken one. Both gates take the dist path as `argv[2]` if you genuinely need to point
  them elsewhere; otherwise build into `dist` when you want the verdict to mean anything.
- **In these apps `--outDir` is IGNORED anyway.** `@solidjs/vite-plugin` pins the output per
  environment, so `vite build --outDir /tmp/x` writes to `dist/` while printing paths under
  `dist/` in its own log, and `vite preview --outDir` serves `dist/client` regardless. `dist/`
  cannot be isolated, so parallel agents must take turns: build immediately before measuring and
  hold the tree still while you do. A build landing under someone else's running preview server
  makes it 404 mid-measurement, which reads as a broken app.
- **`components/layout/` and the exemption set are the two places a port is "done" and wrong.**
  The `cmp` loop only scans `lib`, `components/ui` and `styles`, so it goes green while the shell
  is still half-ported. `ls src/components/layout/` and check for a leftover `Header.tsx`.

---

## 5b. Porting the PHONE NAV MODE specifically, and the technique that made it cheap

This section is the worked example the rest of the file describes in the abstract. The phone nav mode
— the drawer with no surface, the page slab that slides aside and goes behind glass — was built in the
template and then moved into both consoles, and the move is worth writing down because almost none of
the effort was in the CSS.

### The mode is four files, and each one belongs to a different set

| file | set | how it moved |
| --- | --- | --- |
| `styles/index.css` | verbatim | `cp`, then `cmp` — it holds the three `@custom-variant`s and the `unglass` utility |
| `Layout.tsx` | hand-copied | one class ARRAY transplanted, the old push entries deleted |
| `Sidebar.tsx` | hand-copied | one class entry replaced, plus a prop, a union type and a literal map |
| `Toolbar.tsx` | hand-copied | one CONSTANT's value |

Reading that table is the technique: **three of the four are a paragraph of work, and the fourth is a
`cp`.** What made it that small is a decision taken earlier for a different reason — every part of the
mode is expressed as a class on an element the console already had, keyed off two `data-*` attributes
the console already wrote. There is no store, no signal, no media-query hook and no new component to
wire, so the port has nothing to wire.

### Name the cross-boundary selector in CSS, not at the call site

The mechanism reaches across a sibling boundary: the drawer is the previous sibling of the content
column, and the things that react live inside that column. Written at the call site that is ~60
characters of arbitrary variant, and it appeared NINE times across two files before it was named. As
three `@custom-variant`s in the shared sheet it became `nav-open`, `nav-moving` and `nav-open-inside`,
and the port stopped being "reproduce this selector correctly nine times" — a job where one wrong
character is a silent no-op — and became "copy a file, then use three words".

Two things about doing that safely:

- **the variants live in the VERBATIM file, so they travel with a `cp`.** That is the whole reason the
  win compounds: a console that copies the shared sheet gets the vocabulary for free and cannot get the
  selector wrong, because it never writes it;
- **do not collapse them into one.** A direct child is also a descendant, so the descendant form alone
  would serve all three call sites — and it would silently widen two selectors. Keeping three is what
  let the refactor that introduced them be proved style-neutral rule for rule.

### Prove the port with the emitted CSS, not with a screenshot

A visual check cannot distinguish "the class is applied and the rule exists" from "the class is applied
and the rule was never emitted", and this repo's failure mode is overwhelmingly the second. The check
that works, per app, after `vite build`:

1. every rule whose selector mentions the two `data-*` attributes, reduced to a SIGNATURE — media
   query, combinator chain, pseudo-element, sorted declarations — with the class NAME stripped. The
   template's signature is the specification; a console whose signature set matches has the mechanism,
   whatever its class names look like. In the template's own refactor the same technique proved 14 rules
   unchanged while every one of their selectors had been rewritten;
2. every candidate of any enumerated prop. The drawer's rhythm prop admits four steps, so **eight**
   margin rules must exist; a missing one is a value the type system accepts and the stylesheet cannot
   express;
3. the cancel utility's rule must carry the prefixed AND unprefixed `backdrop-filter` in ONE block.
   Two blocks is what `check-css` fails on, correctly;
4. the previous values must be GONE from the sheet rather than merely unreferenced. A stale rule with
   no call site is usually harmless and occasionally is the thing that was still winning.

### Print the brace balance of whatever parses the sheet

Four separate agents in one session wrote a CSS walker for the checks above, and four of them got the
same class of bug: Tailwind's escaped selectors (`\:`, `\[`, `\,`, `\"` inside a class name) either
opened a phantom string or consumed a brace, and the walker silently swallowed tens of kilobytes —
including the region holding the rules under test. Each one then reported REAL RULES AS MISSING, which
is a false negative shaped exactly like the defect being hunted.

Every one of them was detectable the same way: **the final brace depth was not zero.** So a sheet
parser here prints its block count and final depth beside its verdict, and a verdict of "missing" from
an unbalanced parse is not a result. The same rule as the one CLAUDE.md states for an injected CSS
probe that does not win the cascade: a negative has to be shown to be sound before it counts.

### What was NOT copied, and why the list is short

`nav.ts`, the brand mark, the app's vocabulary, and — for the console that forces the traditional bar
at every width — that setting. The nav drawer and the bar SHAPE are separate decisions, so the mode
lands on a console whose bar looks nothing like the template's; what has to survive is that the bar's
blanking covers both shapes, which is a defect this repo fixed once already (search, notifications and
the avatar stayed in a 393px bar while the drawer covered the page they act on).

### The distance is the one figure to re-read

The push moved the CONTENT 289px throughout — the card's 8px inset, its 280px width, 1px of air — but
it is paid as a 273px translate plus a gated 16px inline-start padding, so the BOX travels 16px further
than its text and the frost's edge meets the drawer instead of standing the shell's gutter off it. A
port that copies "289" from an older console keeps the number and loses the reason. Copy the pair.

## 6. The order

1. Copy the verbatim set, **except** `ui/index.ts` and `ui/Logo.tsx` (and `lib/streamClient.ts` in
   idaas). Run the loop; expect exactly those, plus `ui/TabPanel.tsx` for the reason CLAUDE.md
   gives.
2. Merge the template's new `ui/index.ts` exports ABOVE the app's own divider, keeping the app's
   extras.
3. Port `components/layout/` by reading diffs. Delete the app's `Header.tsx`; add `Toolbar.tsx`.
   Leave `nav.ts` alone.
4. Add the missing `t()` keys to `en.ts` — `tsc` will name them — and their Chinese counterparts to
   `public/assets/locales/zh.json`.
5. `npx tsc --noEmit`, then `npx vite build`, then both gate files. In that order: the gates read
   the build.
5b. For anything expressed as CLASSES rather than as code — the phone nav mode is the worked example
   in §5b — read the emitted stylesheet and compare rule SIGNATURES against the template's, and print
   the brace balance of whatever parsed it. No gate here can see a class whose rule was never emitted,
   and a parser that mis-handles Tailwind's escaped selectors reports real rules as missing.
6. Then check what no gate can see, per `coding-conventions.md` §D: request counts in the network
   panel, `scrollWidth - clientWidth === 0` at 393px, a tap 2px outside every deliberately-small
   target, and every overlay opened from inside every other overlay.
