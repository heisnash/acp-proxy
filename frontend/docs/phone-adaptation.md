# Adapting a page for a phone

The rules this template arrived at, each with the defect that produced it. Read
[`tailwind-v4-features.md`](tailwind-v4-features.md) §21 first for the PureCSS-first convention —
most of what follows is that rule applied to layout, and every number here was measured at 393px
(iPhone Pro width) against the deployed build rather than chosen.

The one-sentence version: **a phone screen has exactly one row of chrome, the page's tools live in
it, and every control that cannot fit is a row in its menu.**

This file is about a PAGE. If the job is moving this shell into a console that already has its own
application in it, read [`porting-the-shell.md`](porting-the-shell.md) instead — same subject, a
different failure mode: the file sets and which one is a `cp`, what a blind copy over each exemption
destroys, the locale keys, and the gates.

---

## 1. One toolbar row. Never two.

`Layout` renders `components/layout/Toolbar.tsx` for every route. Below `md` (768px) it takes the
phone shape: a leading circle, a bold leading-aligned 17px title, and a trailing `ButtonGroup`.
Above it, the traditional bar. **The two are mutually exclusive in the DOM**, decided by
`createWideShell()` — not by a `hidden md:flex` pair, which would keep both trees in the document:
every page title twice for a screen reader, two elements answering to one accessible name, and two
search affordances at the width where the whole point was to have one.

A page does **not** get to add a second row of chrome. What a desktop puts on a toolbar beside its
tabs, a phone puts *in* the toolbar:

```tsx
// The desktop toolbar, hidden below `md` — the controls have moved into the bar.
<div class="max-md:hidden flex items-center gap-2 shrink-0">
  <ExpandingSearch … />
  <SegmentedTabs iconOnly … />      {/* the view switch */}
  <Button icon="add" …>New message</Button>
</div>
```

```tsx
// …and the same actions declared on the bar.
phoneBar={{
  onSearch: phoneSearch.toggle,
  searchOpen: phoneSearch.open(),
  actions: [{ id: 'new', icon: 'add', label: t('inbox.compose'), onClick: compose }],
  menu: [ /* everything that did not fit */ ],
}}
```

**Pass the same handler, not the same call written twice.** `/inbox`'s bar action and its desktop
pill both call one `compose()`, which is what makes "the phone does what the desktop does" a
structural claim rather than an assertion that decays.

### The trailing group is at most three slots, and the third is `more_horiz`

`ButtonGroup` has three presentations and the caller chooses none of them:

| controls | shape |
| --- | --- |
| one | a bare glass circle — identical to the back button, *by construction* |
| two or three | a capsule with hairline dividers |
| more than `max` (3) | the last slot becomes `more_horiz`; the rest are menu rows |

`max` counts the overflow trigger, so five items render **two** icons plus `more_horiz` — not three
plus a fourth control. **The array order is a PRIORITY order**, because spill comes off the end:
`Layout` puts search first for exactly that reason, or a page with two actions of its own silently
pushes the app's primary way around into a menu.

Collapsing a control must not collapse its **signal**. Notifications move into the menu on a phone,
so the unread count becomes a dot on the `more` circle — hand-placed, because `NotificationBadge`
positions itself at `-top-0.5 -right-0.5` and the capsule's `overflow-hidden` (needed to clip a
press wash to the pill) would cut it off.

### App-wide rows belong to the home screen only

Notifications, Settings and Help are the *application's*, not a screen's. Repeating them behind
every screen's `more_horiz` makes the button mean "the app" on one page and "this page" on the next,
so `phoneBar.appMenu` is set by `/` alone. The cost is real and stated: on every other route those
three are one tap further away, through the drawer or through home. A native app makes the same
trade.

---

## 2. Prefer the adaptive tab row

`SegmentedTabs` defaults to `adaptive="label"`, and that default is the recommendation: it is
invisible whenever the labels fit, and when they do not it is the difference between a readable row
and a horizontally-scrolling one. Collapsed, the **selected** segment keeps its name at its own
width and the rest give theirs up.

```tsx
// The primary shape. No style props — this is the default.
<SegmentedTabs tabs={TABS()} activeTab={tab()} onTabChange={select} aria-label={…} />

// The secondary shape, one prop away: a track that floats on the page rather than sitting in a card.
<SegmentedTabs … variant="glass" />
```

Five routes demonstrate five uses of one component: `/inbox` (tabs with tools), `/records` (pure
tabs), `/collection` (tabs as filter), `/workspace` (tabs as buttons — `variant="immersive"`),
`/cards` (a tab row inside a panel that has three forms).

**It turns itself off in two cases**, which is what makes the default safe: when any tab lacks an
`icon` (a collapsed segment with no glyph is an empty button), and when `iconOnly` is set (there are
no labels to give up). Opt out explicitly with `adaptive={false}` only when the segments *are* the
page's visual weight and glyphs would change what the page is.

Three things about the geometry, all of which were bugs:

- **the phone track's width is a FLOOR, not a ceiling.** `min-w-full`, with columns
  `minmax(max-content, 1fr)`: even where evenness is possible, content-sized where it is not, and
  free to exceed the row — which is what leaves the scroller a job when a set genuinely cannot fit.
  `w-full` made 100% a ceiling and a too-wide row had nowhere to go but shrink;
- **the fit test measures NATURAL widths**, assembled from padding + glyph + gap + the label span.
  A stretched box is as wide as the layout made it, so measuring boxes compared the container
  against itself and an adaptive row could never collapse;
- **a track that fills needs `flex-1` on its scroller.** Without it the scroller shrink-wraps, "fill
  your parent" fills nothing, the collapsed segments never reach their share, and the pill lands
  ~6px off the box it is drawn for. A `flex-1` *spacer* beside the tabs is the same bug wearing a
  different hat.

---

## 3. The phone's search is a full-width field, revealed

A desktop toolbar's `ExpandingSearch` is the right shape for a line holding four controls. A phone's
is not: the field opened over the title, taking away the one piece of chrome that says which page
you are on. So the bar's magnifier reveals `PhoneSearch` as the **first element of `<main>`**, at the
full width of the content column, and swaps to `close` while it is open.

`lib/createPhoneSearch.ts` owns the one rule a call site would get wrong: **closing the field clears
the query.** A field that hides while its value still narrows the list leaves the reader looking at
three rows of thirty with nothing on screen saying why — and the control that would explain it is
the one they just dismissed.

A page with nothing searchable passes `showSearch={false}` and gets no magnifier at all. A control
that reveals a field which filters nothing is worse than an absent one.

---

## 4. A second column has three forms, and a phone gets the third

`/cards` is the worked example, and it is the page to copy for any "one long thing plus a
companion" screen. **There were two of them and there is now one.** `/columns` held this archetype
first, had its phone layout declared FROZEN once phase one was signed off, and `/cards` was forked
off it so detail work had somewhere to go; `/columns` has since been removed, and `/cards` inherits
the pattern, the shared dictionary section and the file-shape rule below. Nothing here is signed off
in that sense any more.

The mechanism that made the freeze enforceable is worth keeping anyway, because it is the one this
whole file recommends: the phone form is the unprefixed BASE and every desktop rule carries a
breakpoint, so a desktop change is a prefixed declaration and never an edit to a bare utility — and
needing to edit one is the signal that the phone is about to move with it. See the note at the top of
`src/routes/cards.tsx`. **One element, three presentations**, decided by width alone:

| form | when | what it is |
| --- | --- | --- |
| **expanded** | `xl`+ | a 448px card in the row |
| **side** | `lg` | the same card at 320px — the rail has just come into flow and taken 88px, so the companion gives way rather than the article |
| **slide-over** | below `lg` | out of flow: `fixed` to the trailing edge, 448px, over a scrim, revealed by `left_panel_open` |

Below `md` that third form is the whole screen (448px capped by a 393px viewport), which is why there
is no fourth. The phone is not a special case of the pattern — it is the narrow-window case at its
limit, and the panel it gets is the panel a 900px window gets.

Three things to keep:

- **the row is `items-stretch`**, so both cards are the height of the taller one. That is what makes
  an EMPTY companion look deliberate instead of broken, and the empty tab exists to prove it;
- **neither in-flow card scrolls itself** — the document does, at every width. Two independently
  scrolling columns is the thing readers hate about split panes, and an inner scroller would also
  cost the app iOS's immersive top (§`overflow`). The slide-over is the exception and has to be: a
  `fixed` overlay cannot be as tall as a document, so it takes `overflow-y-auto`;
- **the article keeps a reading measure** (`max-w-[68ch]`) rather than filling whatever it is given.
  The reason the companion narrows first at `lg` is that the article is what the reader came for.

### The open state is a CHECKBOX, and that is what puts the trigger in the toolbar

`group-has-[[data-panel-lock]:checked]:` drives the `translate`, the scrim and the glyph — no signal,
nothing re-rendered on a click, and both directions animate (`@starting-style` cannot animate an
exit, so a panel that unmounted when closed could only ever slide one way). The half that matters:
a `<label for>` reaches its input by id from ANYWHERE, so the same checkbox is driven by a control in
the card's header on a desktop and by one in the shell's TOOLBAR on a phone — `Button`'s and
`ButtonGroup`'s `htmlFor` exist for exactly this, and a signal in the page could not be read by the
bar without threading it through `Layout`.

Two traps, both of which bit:

- **`group-has-checked:` is the wrong selector.** It compiles to `:where(.group):has(:checked) *` —
  any checked descendant — and `SegmentedTabs` is a radio group with exactly one radio checked at all
  times, so the panel was open on arrival at every width. Scope it to the panel's own control.
- **the lock is scoped to the OVERLAY's band, not the phone's.** `data-panel-lock` freezes the
  document below `lg` (`styles/index.css`), because that is where this panel is an overlay over a
  scrim. It was `< md` while the only such panel went full-screen at `md`, and at 900px the page
  scrolled behind a scrim that promises it will not.

### A phone overlay must NOT cover the shell's bar

This is the rule `/cards`' phone form produced, and the defect it was measured against is the reason
that page exists. Its predecessor's slide-over was `fixed inset-y-0` — the whole viewport, painting
its own canvas — and on an iPhone that turns the status band from translucent to opaque. The
band is translucent BECAUSE the bar's `::after` reaches 68px above itself and blurs the page's gradient
into it (§1). Paint something opaque over that and there is nothing left to see through; on iOS the
reader reads it as the browser's own bar having changed.

So below `md` a panel that is "the screen" starts at the bar's bottom edge and lets the shell keep
painting the top band, which is what a `/settings` section screen has always done:

```
top-[calc(var(--safe-top)+var(--phone-chrome-h))] md:top-0     /* not inset-y-0 */
md:bg-[var(--aurora-gradient-2,#e7f3f9)]                       /* paints nothing below md */
```

`--phone-chrome-h` is the bar's own height — 76px, 84 from `sm` — and ONE length is enough at every
scroll offset because the bar is `sticky top-[var(--safe-top)]` and cancels the shell row's top padding
with `-mt-3 sm:-mt-4`, so its box starts at exactly `var(--safe-top)` scrolled or not.

Three consequences, all measured at 393×852 in [`fix-header.md`](fix-header.md) §1:

- **the article gives way instead of the panel painting over it** —
  `max-md:group-has-[…checked]:invisible`, so the backdrop behind the panel is the page's own gradient,
  i.e. the same thing the strip samples;
- **the scrim is `md`-up only.** With the article invisible there is nothing behind to dim and a
  `bg-black/20` wash would tint the whole pushed screen;
- **nothing inside the panel is `sticky` or bleeding below `md`.** A sticky row needs an opaque fill,
  and an opaque fill inside a transparent panel is a band with a seam. Its tab row scrolls with the
  content, and its own back chevron is gone — the shell's bar carries it, which needs a signal
  MIRRORING the checkbox (§5: the tree and the title are not pixels).

The same rule read the other way: an overlay that needs to cover the bar has to reproduce the bar,
including a `backdrop-filter` that cannot work inside a promoted `fixed` layer on iOS. That is the
trade, and it is why this one gets out of the way instead.

The cost is a keyboard one, and it is stated where it is paid: a `<label>` is not focusable, so the
panel has exactly ONE focus stop — the checkbox, which is `sr-only` rather than `hidden` for that
reason, with the ring drawn on the control beside it via `has-[:focus-visible]:`. A panel that grows
a form has earned a `<button>` and a signal instead. `/labels/colours` was this example's
predecessor and used a signal, because ITS default depended on the width and CSS cannot say "checked,
but only above `md`"; this panel is closed by default at every width, which is what makes the
checkbox available.

---

## 5. Which pixels may go through JavaScript

The rule is `docs/tailwind-v4-features.md` §21, and on a phone it bites harder than it reads.

**CSS answers "how wide am I".** A size, a fill, a radius, a hover, a `:checked` state, a
`details[open]`. Prefer `@container` when the question is "how wide is my column" — but note that
container and viewport bands can OVERLAP: `/inbox`'s toolbar container is ~736–991px at 768–1023
(drawer, no rail) and ~904px at 1024 (rail in flow), so no single container threshold separates
"between md and lg" from "at lg". Measured, then swapped for `max-lg:`.

**JavaScript answers "which TREE am I".** `createMediaQuery` exists for a structural difference — a
`<button>` against a field with its own input and submit handler — not for a size. Phrase the query
as `min-width` and negate it, never as `max-width`: `createMediaQuery` reports a MATCH when there is
no `window`, so a max-width form puts the phone shape in the prerendered HTML and every desktop
first paint starts with a phone bar and swaps.

**There is ONE shared query**, `SHELL_WIDE` in `lib/useMediaQuery.ts`, and it is shared because it
is not a page's opinion: `Layout` decides which chrome to render and a page decides whether to draw
its own toolbar, and those two answers must be the same answer. A page hiding its search at 640
while the shell takes over at 768 leaves 128px with no search anywhere, and nothing reports it.

---

## 6. Targets, overflow and the things that do not announce themselves

- **44px, and the box should not change to get there.** `.touch-44` grows a transparent `::before`
  on the element that handles the click — on a wrapper the region hits a `div` and does nothing.
  Wherever the visual size is deliberately smaller, the hit region is a **separate decision that has
  to be made**: read `::before` (`content: none` means no grown region) and call `elementFromPoint`
  2px outside the box to see what actually receives the tap.
- **A menu row is 44px below `md`** and stays 36–40 above it, through a `max-md:` variant rather
  than a branch: iOS's own metrics are a 44pt row, a 17pt label, 16pt of padding, a 250pt minimum
  width. A menu of PILLS also needs a gap — two 44px pills sharing an edge put a 22px curve against
  a 22px curve and the two hover fills read as one shape, which no box measurement finds.
- **The shell owns the gutter on all four sides; a page must not add its own bottom padding.** The
  row pays `py-3 sm:py-4`, the column `px-3 sm:px-4`, and the sidebar's sticky height is DERIVED
  from the same figure (`calc(100dvh - 2rem - safe)`) — which is what makes the rail's bottom edge
  and the last card land on one line at the end of a long page. A page-level `pb-6` moves one side
  of that pair: measured at 1280×800, the content's inset became 40px against the rail's 16px, the
  document grew by exactly the difference, and the rail overshot the card on every long page in
  every app (42 wrappers had copied it). The general form is the useful one — **a figure the shell
  derives another figure from cannot be adjusted at one end only.** See
  [`bug-fixes.md`](bug-fixes.md).
- **Check `scrollWidth - clientWidth` on the document after any toolbar change.** Inline-END
  overflow is scrollable; inline-start is merely clipped, which is why a field whose leading edge
  sat at −13px was invisible to every measurement until someone looked.
- **A stacking context you did not ask for.** `glass-panel` sets `backdrop-filter`, which creates
  one — so a `Select`'s listbox cannot escape its own card. Fix it where the contexts are siblings,
  not by raising the popup.
- **A scrim DIMS; it does not blur.** `backdrop-filter` on a full-viewport scrim makes Chromium
  resample the backdrop MIRRORED. Tested twice, no CSS-side mitigation.
- **A `backdrop-filter` inside a promoted compositing layer samples the LAYER, not the page** — and
  a `transition` on a transform property is enough to promote it. The shell column's push transition
  cost the app its translucent iOS status band that way: invisible in Chromium, reported from
  hardware. Declare such a transition only in the state that needs it.
- **De-promotion is not something to depend on — and painting a band for the layer to sample is not
  the fix.** Declaring that transition only while the drawer is open fixes the FIRST paint and
  nothing after it: the band is translucent on load and flat from the first open-and-close. The
  obvious remedy was tried and **reverted from hardware**: 68px (the bar's own strip height) of the
  canvas colour painted inside the layer by a `fixed`, `z-index: -1` `[data-shell-content]::before`,
  behind a `no-top-bleed` switch. It measured invisible in Chromium (YMAX 3, the antialiasing floor)
  and made the reported symptom WORSE on an iPhone, so it is gone. Whoever picks this up should
  treat "give the promoted layer something to sample" as ruled out and start from de-promotion or
  from moving the blur strip out of the pushed column.

---

## 7. When a phone should NOT get the phone shape

`Toolbar`'s `phoneShape={false}` (exposed as `Layout`'s `phoneShape`) forces the traditional bar at
every width: the notifications popover, the avatar, and desktop geometry. `/404` is the worked
example in this template, because a 404 is chrome and nothing else; `lakehouse` sets it as its
`Layout` default for the whole console, so everything here describes a shipped app rather than an
escape hatch.

Reach for it when the narrow viewport is not a phone — an embedded panel, a kiosk, an iframe driven
by a mouse — or when an app's phone traffic is incidental and one bar to reason about is worth more
than a bar tuned for a width nobody uses. Two things to know: the desktop geometry exists **twice**
in the source (prefixed `md:` and unprefixed), because Tailwind's scanner reads source text and a
prefix chosen at runtime is a class that never reaches the stylesheet; and it does **not** change
the nav drawer, which is still the push drawer below `md` — a narrow viewport cannot hold a 280px
rail beside content whatever the bar looks like.

### It is not a licence to ignore the phone: four things it does not switch

**Three of the four are the bar's DEFAULT, not this flag's special case**, and that is deliberate:
they are declared once, unconditionally, so a new bar shape or a new console inherits them without
asking. Below `md` `Toolbar` always shrinks its title, drops its subtitle (`hidden md:block` on the
`<p>`) and centres its row (`max-md:items-center` on the root — a no-op for the phone shape, whose
grid line already centres, and kept unconditional anyway so the rule has one home). What the two
shapes disagree about is the FIGURE and nothing else: 17px is the iOS bar-title metric the phone
shape is built around, 20px is one step down the desktop type scale. Verified as a pure refactor when
the conditionals came out — every phone-shape route measured 17px / 38-38-38 before and after, and
`/404` 20px / 44-44-44 in both.

Measured on lakehouse at 393px, the unqualified version of this bar was a 24px title over a 12px
subtitle in a 369px row, with a search field that expanded over the title, and its three parts
disagreeing about the middle — leading `menu` circle at centre y **30**, `<h1>` at **27**, trailing
cluster at **44**. So:

| what | how | why the phone shape did not need it |
| --- | --- | --- |
| title 20px, not 24 | `max-md:text-xl` in `titleClass()` | it is 17px there |
| no subtitle | `hidden md:block`, now at both settings | never had one |
| the row centres | `max-md:items-center` on the root | its grid line is `items-center`, unprefixed |
| search NAVIGATES | `HeaderSearch` reads `createWideShell()` and takes no prop | its magnifier already did |

After: 20px, subtitle gone, **44/44/44**, and the circle lands on `/search`. Two notes. 17px was
tried for that title first and reverted — it is the phone bar's own size, and a bar claiming to be
the desktop one should not wear it; 20px shipped, with the other two rows of the table, which the
first attempt lacked. And the centring is `max-md:` deliberately: at `md` and up this bar's title
block is still top-aligned (title cy 31 against a cluster at 48, at 768 and at 1280), and centring
it there moves every title in a console that uses this bar down by 8px.

---

## 8. The nav has four modes, one per width band

| width | mode | shape |
| --- | --- | --- |
| `xl`+ (1280+) | expanded | 280px rail, labels, in the flow |
| `lg` (1024–1279) | collapsed | 72px icon rail, in the flow |
| below `lg` | **floating** | the same inset glass card at every drawer width; `display: none` at rest |

**There were four, and the fourth was PUSH** — edge-to-edge below `md`, with the whole content column
(toolbar included) sliding right by the panel's width. It is gone from this template and
[`phone-nav-upgrade.md`](phone-nav-upgrade.md) is the record: what the card does instead, why only the
PAGE moves now, the two windows `display: none` needs at each end, and the fact that the three
consoles still push — which is why the shared stylesheet still carries their rule and copying this
app's copy over theirs deletes it silently.

What did NOT change is the drawer's content below `md`, and that is deliberate: it still drops its
close button and its tenant card and still carries one settings glyph at the top of the panel. The
page beside it is a dismiss target the width of the screen, and `/settings` is the only thing that
footer carried which a phone could not otherwise reach.

---

## The order to work in

1. **Build it at 393px**, in the theme you ship dark. Nothing off screen, nothing under 44px,
   `scrollWidth - clientWidth === 0`.
2. **Name the row's job.** One label, one value, one affordance. Two actions is two rows or a menu.
3. **Choose the control by LEVEL.** First-level → `ActionSheet`. Nested in a popup, or on a pushed
   screen → the dropdown.
4. **Then widen.** `@container` for "how wide is my column"; CSS unless the two widths render
   different trees.
5. **Check the desktop against the deployed build** at 768/1024/1280/1440. A 4px shift hides in a
   screenshot and shows in a diff.
6. **Verify what a phone actually does**: tap 2px outside a target, open every overlay from inside
   every other overlay, and count requests in the network panel.
