import type { Component } from 'solid-js';
import { For, Show, Switch, Match, createSignal, createMemo } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Card } from './Card';
import { Icon } from './Icon';
import { Button } from './Button';
import { Dropdown, type DropdownItem } from './Dropdown';
import { Select } from './Select';
import { SkeletonRows } from './Skeleton';
import { cn } from '@/lib/utils';
import { tr, formatLocale } from '@/lib/translate';

/**
 * DataTable — the one table shape in this design system.
 *
 * Cards are the default for a collection of a few rich, heterogeneous objects (see the note
 * in the console's `primitives.tsx`). This is the opposite case and needs the opposite
 * treatment: many rows of the SAME few fields, read by scanning one column at a time. Every
 * list of that shape in the app renders through here, so column alignment, hover behaviour,
 * the empty state and the pager are defined once.
 *
 * ── Built for streamed data ────────────────────────────────────────────────────
 *
 * These lists are windows onto a server-side stream, not arrays the page owns. Two
 * consequences are baked into the API rather than left to each caller:
 *
 *   · `total` is separate from `rows`. The count in the toolbar is what the SERVER says the
 *     collection holds; a count taken from the rows in hand reads 120 when the tenant has
 *     142,517, and every judgement made against it (is the filter narrow enough? is the page
 *     size sane?) is then made against the wrong number. Pass `total` when you know it; omit
 *     it and the component falls back to `rows.length` and says so honestly.
 *   · Paging is internal by default (`rows` is sliced here) but can be handed over: supply
 *     `page`/`onPageChange` and `pageCount` and the component drives a server cursor instead.
 *     "Last page" is only offered when a page count is known — a pure cursor stream cannot
 *     answer it, and an arrow that silently does nothing is worse than an absent one.
 *   · Page SIZE is handed over the same way, and a controlled caller MUST take it. The size is
 *     what the caller slices (or fetches) by, so a size change the caller never hears about
 *     leaves the footer select showing one number while the grid keeps paging by another — the
 *     select reads as inert. Pass `pageSize`/`onPageSizeChange` whenever you pass
 *     `page`/`onPageChange`.
 *
 * ── Layout ────────────────────────────────────────────────────────────────────
 *
 * A flex row per record, not a `<table>`. Columns drop out one at a time as the container
 * narrows (`hidden @lg:block` on a column's `class`), which `colgroup` cannot express, and
 * each cell renders arbitrary JSX — a status pill, an avatar pair, a mono id — which is most
 * of why the tables in this app existed as hand-written flex rows to begin with.
 */

export interface DataTableColumn<T> {
  id: string;
  /** Column heading. Omit for a control column (row actions). */
  label?: string;
  /**
   * Width and responsive visibility, e.g. `'w-36 shrink-0 hidden @lg:block'`. Exactly one
   * column should grow — give it `'flex-1 min-w-0'`.
   */
  class?: string;
  /** Cell renderer. Return any JSX; there is no implicit text coercion. */
  cell: (row: T) => JSX.Element;
  /** Right-align the heading, for numeric columns. */
  align?: 'left' | 'right';
  /**
   * The wire field this column sorts by, e.g. `'requests'`. Opt-in: a column without it
   * renders a plain heading and cannot be clicked.
   *
   * Opt-in rather than derived from `id` on purpose. `id` is a display concern — `'latency'`
   * for a column showing `latencyMs` — and guessing that the two agree would emit
   * `sort: ['latency']`, which a server answers by ignoring, so the column would look
   * sortable and silently do nothing. It also keeps this component's markup byte-identical
   * for every existing caller, which matters because both consoles that share
   * this file have a frozen appearance.
   */
  sortKey?: string;
}

export interface DataTableProps<T> {
  rows: T[];
  /**
   * The column set, READ REACTIVELY — so a caller whose `label`s come from `t()` must pass
   * `columns={cols()}` from an accessor, not a `const` array built once.
   *
   * That is not a style note. A `label` is a plain string, so an array built at setup holds
   * the locale that happened to be active when the page mounted, and every heading in the
   * table then stays in that language for the lifetime of the route — permanently, not one
   * update behind. It survives a build and a typecheck, it survives a screenshot in a single
   * locale, and it is invisible in the diff: `label: t('col.name')` looks correct at the call
   * site either way. Six of this project's seven callers were written that way, measured
   * wrong, and fixed; the seventh (`/`'s activity feed) is a const because it has no headings.
   * (`cell` is exempt — it is a closure, so it re-runs with the row.)
   *
   * The heading band keys on `col.id` for exactly this reason: the array may be rebuilt on
   * every read without remounting the sort buttons inside it.
   */
  columns: DataTableColumn<T>[];
  /**
   * Stable identity per row — the `For` key.
   *
   * **In v1 this prop was documented and then never used.** `For` there keyed by object
   * REFERENCE with no way to override it, so a stream that re-delivered the same records as
   * fresh objects (every poll, every refetch) unmounted and rebuilt every row: hover lost,
   * focus lost, a click landing on a node that had just been replaced. The prop was declared,
   * described as "used as the `For` key", and consumed by nothing — invisible to `tsc`,
   * because an unread prop is not an error.
   *
   * v2's `For` takes `keyed` as a KEY FUNCTION, so the prop now does what it always said it
   * did: rows survive a refetch and their cells update in place.
   */
  rowKey: (row: T) => string;

  /** Controls on the toolbar's left (search, Filter, …). */
  toolbar?: JSX.Element;
  /**
   * Secondary actions — declared ONCE, rendered two ways.
   *
   * Inline buttons from `sm` up; a single `more_vert` menu below it. A phone toolbar has room
   * for a search circle, a filter and one primary action, and "Export" beside those was what
   * pushed the row to a second line. Passing them here instead of as `toolbar` JSX lets the
   * component make that call, so every table folds the same way rather than each page
   * inventing its own breakpoint.
   *
   * For a PRIMARY action (New item, Invite) keep using `toolbar`: it should stay visible at
   * every width. This is for the ones a reader goes looking for.
   */
  actions?: DropdownItem[];
  /**
   * A chip row under the toolbar, for active filters.
   *
   * Pass `undefined` when there is nothing to show — NOT a `<Show>` that renders nothing. A
   * JSX element is always truthy, so a self-hiding child still leaves this band's padding and
   * border behind as an empty strip between the toolbar and the column headings.
   * `filterBarWhen` exists for exactly that: it gates the band on a boolean the caller
   * already has.
   */
  filterBar?: JSX.Element;
  /** Gate for `filterBar`. Defaults to true when a filterBar is supplied. */
  filterBarWhen?: boolean;
  /**
   * Server-reported size of the whole collection. Shown in the toolbar as "Total <label>".
   * Omit when only the loaded rows are known.
   */
  total?: number;
  /**
   * Noun for the count chip — "users", "items". Defaults to "records".
   *
   * A DISPLAY string, so a caller that passes a literal bypasses i18n entirely and the chip
   * comes out half-translated. That is not hypothetical: `/records` passed
   * `totalLabel="records"` and the Chinese UI rendered **"records总数"**, because the sentence
   * frame was translated and the noun inside it was not.
   *
   * Pass `t('...')`, or omit it and take the default — which IS translated, because it goes
   * through `tr()` like every other string in this file.
   */
  totalLabel?: string;
  /**
   * True when a filter or search is narrowing the set, so the chip should show the match
   * count rather than the collection total.
   */
  filtered?: boolean;

  /** Clicking a row (opens a detail view). Row action menus should stop propagation. */
  onRowClick?: (row: T) => void;

  /**
   * `total` is the server's ESTIMATE, so the chip says `≈`.
   *
   * The server decides this, not the page: `QueryMeta.totalIsEstimate` explains why a large
   * collection cannot afford an exact count behind every page turn. Before this it was a
   * hard-coded `≈` on one panel of `/explore`, while the chip beside it printed the same
   * number with no qualifier — one fact rendered two ways, one of them claiming a precision
   * nobody had.
   */
  totalIsEstimate?: boolean;
  /**
   * The newest query FAILED, so an empty row area means "not answered", not "nothing here".
   *
   * ── Why the table has to be told ──────────────────────────────────────────────
   *
   * The branch below cannot distinguish a collection with no rows from a query that never
   * came back — both arrive as `rows.length === 0` with `loading` false. So a failed load
   * rendered the graded error notice the page had written AND, directly underneath it, "No
   * matches". Measured on `/explore/data` with `?mockFail=unavailable`: an error and a claim
   * that the filter matched nothing, on screen together, one of them false.
   *
   * "No matches" is the most expensive wrong answer this component can give: a reader who
   * believes it goes and changes their filter, or concludes the data is missing. The error
   * notice above says what actually happened, so the row area's job is to say NOTHING.
   *
   * Not inferred from `rows.length === 0 && error`: this component takes no error object, and
   * giving it one would put error rendering in two places — the page's notice and the table.
   * A boolean says only what the table needs to know.
   */
  failed?: boolean;
  /** Empty state, shown when `rows` is empty. */
  emptyIcon?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  /** An action offered in the empty state, e.g. "Clear filters". */
  emptyAction?: JSX.Element;

  /**
   * Drop the surrounding Card. For a table embedded in a panel that already has its own card
   * and heading — nesting one glass card in another gives a doubled border and a radius that
   * does not line up with anything.
   */
  bare?: boolean;
  /** Set false to hide the pager entirely (a short, complete list). */
  paginate?: boolean;
  /** Initial rows per page, when the size is left uncontrolled. Defaults to 10. */
  defaultPageSize?: number;
  pageSizes?: number[];

  /**
   * Controlled paging. Provide all three to page a server cursor: `rows` is then taken as
   * ALREADY being the current page and is not sliced here.
   */
  page?: number;
  onPageChange?: (page: number) => void;
  pageCount?: number;

  /**
   * Controlled page size, the same bargain as `page`. Supply it and the footer select
   * displays YOUR size and reports changes through `onPageSizeChange` instead of mutating a
   * signal only this component can see; omit both and the size stays internal, seeded from
   * `defaultPageSize`.
   *
   * `onPageSizeChange` alone is also useful uncontrolled — a caller that only wants to
   * persist the choice gets told about it while the component keeps slicing.
   */
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;

  /**
   * Cursor paging, for rows that are a window onto a SERVER-SIDE STREAM.
   *
   * Mutually exclusive with `page`/`onPageChange`/`pageCount`, and the distinction is about
   * what the caller can actually answer rather than about style:
   *
   *   · **offset mode** (`page`, `pageCount`) — the caller owns an indexable set, either a
   *     local array or a backend that will do `COUNT` and `OFFSET`. It can say which page
   *     this is and how many there are, so the pager shows `3 / 12` and `21–30 of 118`.
   *   · **cursor mode** (`cursor`) — the caller holds one window of a stream and an opaque
   *     token. There IS no page number: the protocol's moves are relative, and asking "which
   *     page is this" of a keyset cursor over UUID-keyed rows has no answer. So the pager
   *     shows what is true — how many rows are on screen, how many match in total, and which
   *     of the four moves are available.
   *
   * Getting this wrong is not cosmetic. The earlier version of this component ran a stream
   * through offset mode by having the caller synthesise a page index out of the page token;
   * the range then read `11–20 of 24` by reconstructing an offset as `page × pageSize`, which
   * is a number the server never sent and cannot promise.
   */
  cursor?: {
    /** No page before this one — disables First and Previous. */
    atStart: boolean;
    /** No page after this one — disables Next and Last. */
    atEnd: boolean;
    onFirst: () => void;
    onPrev: () => void;
    onNext: () => void;
    onLast: () => void;
  };

  /**
   * The rows are in flight.
   *
   * Replaces the ROW AREA with a placeholder and leaves everything else — toolbar, filter
   * chips, column headings, pager — mounted and interactive. That is the difference between
   * this and wrapping the whole table in a `SkeletonTable`: the search box keeps its focus
   * and its text, the pager does not jump, and a reader who has just typed a filter watches
   * the rows change rather than the page.
   *
   * The previous arrangement — `DeferredContent skeleton={<SkeletonTable/>}` around the whole
   * component — was written for a table whose data was a synchronous array and whose only
   * cost was the first paint. Once the rows arrive over a wire, EVERY filter keystroke is a
   * load, and swapping the panel on each one throws away the control the reader is typing
   * into.
   *
   * `rows` is kept on screen while `loading` is true if there are any: showing the previous
   * page greyed is a better answer than a placeholder for the common case of paging a stream.
   * v2 has a first-class name for that value — `latest()` from `solid-js` — and
   * `createStreamQuery` is where it is read; this component only needs the boolean.
   */
  loading?: boolean;
  /**
   * Sort keys, most significant first, `-` for descending — the wire form: `['-requests']`.
   * Supply with `onSortChange` to make headings that declare a `sortKey` clickable.
   *
   * Only the FIRST key is reflected in the heading UI, because that is the only one a
   * single-click control can express. A caller may hold a longer list (a stable tiebreaker,
   * say) and it is passed through untouched; clicking a heading replaces the whole list
   * rather than pushing onto it, which is what a reader expects from a column header and what
   * keeps the control honest about what it shows.
   */
  sort?: string[];
  onSortChange?: (sort: string[]) => void;

  class?: string;
}

const DEFAULT_PAGE_SIZES = [10, 25, 50, 100];

/**
 * The `class` for a trailing row-actions column — the `⋮` menu that appears on hover.
 *
 * A named export rather than a string each page repeats, because it is not arbitrary styling:
 * `sm:group-hover:opacity-100` only resolves against the `group` class on `DataTable`'s OWN
 * row, so the value is coupled to markup the caller does not own. Three pages had it written
 * out verbatim, and a typo in any of them would have left the menu permanently invisible —
 * hover-revealed UI fails silently by definition.
 *
 * Hover-reveal is `sm:`-prefixed on purpose: there is no hover on a touch device, so below
 * `sm` the control stays visible instead of being unreachable.
 *
 * ── The trigger owes itself `touch-44`, and this class is why ─────────────────
 *
 * That `sm:` prefix is what makes the omission bite. Below `sm` the `⋮` is not hover-revealed,
 * it is simply THERE — a 32px `icon-sm` control (`w-8` is this class's own width) sitting 12px
 * under the platform floor, on the one input where the floor matters. Above `sm` it is a
 * pointer target and 32px is correct, which is exactly why the defect is invisible to everyone
 * who checks it on a desktop.
 *
 * So a trigger in this column takes `class="touch-44"`. That grows a transparent `::before`
 * below `sm` only and leaves the box alone — the visual design is byte-identical at every
 * width, which is the whole reason it is a hit region and not a size. `notifications`' dismiss
 * cross and `/`'s card-header menu both do this and say so at the call site; the action COLUMNS
 * were the sites that never got it, in all three apps at once (eight of them), because the
 * trigger is a one-line `trigger={<Button …/>}` inside a `columns` array rather than markup
 * anyone lays out.
 *
 * **One caveat, and it is measured** — see the pager below: `touch-44` on ADJACENT 32px
 * controls with less than 12px between them makes their regions OVERLAP, and the later sibling
 * wins, so a tap near the edge of one fires the next. Four overlapping targets are worse than
 * four small ones. A lone `⋮` in this column has no neighbour and is safe; a ROW of small
 * controls needs `max-sm:gap-3` with it.
 */
export const ACTIONS_COLUMN_CLASS =
  'w-8 shrink-0 flex justify-end sm:opacity-0 sm:group-hover:opacity-100 transition-opacity';

export function DataTable<T>(props: DataTableProps<T>): JSX.Element {
  const [innerPageSize, setInnerPageSize] = createSignal(props.defaultPageSize ?? 10);
  const [innerPage, setInnerPage] = createSignal(0);

  /** Cursor mode: `rows` is one window of a stream and there is no page index. */
  const cursorMode = () => props.cursor !== undefined;

  /**
   * Controlled when the caller pages the data itself — either mode.
   *
   * `rows` is then ALREADY the page and must not be sliced again. Cursor mode is included here
   * for exactly that reason; everything downstream that asks "is this the whole set or one
   * page" wants one answer, and splitting the question into two flags is how one of the two
   * gets forgotten.
   */
  const controlled = () => cursorMode() || (props.page !== undefined && props.onPageChange !== undefined);

  /**
   * The size everything below pages by. Controlled and uncontrolled sizes are read through
   * this ONE accessor, so the slice, the page count and the "1–25 of N" range can never
   * disagree about which number is in force — they did while a controlled caller sliced by 100
   * and this component's own signal still said 10, which is what printed "11–100 of 41,204"
   * on page two.
   */
  const pageSize = () => props.pageSize ?? innerPageSize();

  const setPageSize = (n: number) => {
    // Tell the caller first: when the size is controlled, the new slice has to be in place
    // before `setPage(0)` clamps against a page count derived from it.
    props.onPageSizeChange?.(n);
    if (props.pageSize === undefined) setInnerPageSize(n);
  };

  const paginate = () => props.paginate !== false;

  const pageCount = () => {
    if (props.pageCount !== undefined) return Math.max(1, props.pageCount);
    if (controlled() || !paginate()) return 1;
    return Math.max(1, Math.ceil(props.rows.length / pageSize()));
  };

  // A filter can shrink the result set below the current page; clamp rather than render an
  // empty page nobody asked for.
  //
  // `props.page ?? 0` where v1 wrote `props.page!`. The assertion was safe — `controlled()`
  // implies the prop is set — but only because a reader can hold two accessors in their head
  // at once; the fallback is the same behaviour with nothing to verify.
  const page = () => Math.min(controlled() ? (props.page ?? 0) : innerPage(), pageCount() - 1);

  const setPage = (n: number) => {
    const clamped = Math.max(0, Math.min(n, pageCount() - 1));
    if (controlled()) props.onPageChange?.(clamped);
    else setInnerPage(clamped);
  };

  // In controlled mode `rows` IS the page — slicing it again would show a page of a page.
  const visibleRows = createMemo(() =>
    controlled() || !paginate()
      ? props.rows
      : props.rows.slice(page() * pageSize(), page() * pageSize() + pageSize()),
  );

  const firstShown = () => (props.rows.length === 0 ? 0 : page() * pageSize() + 1);
  /**
   * Controlled mode counts from the page's OFFSET, not from zero. `rows.length` alone answers
   * "how many rows are on screen", which is the right answer to a different question: on page
   * 2 of 25 it printed "26–25", a range that runs backwards. A short last page is handled by
   * the same expression, since the caller hands over fewer rows than the size.
   */
  const lastShown = () =>
    controlled()
      ? page() * pageSize() + props.rows.length
      : Math.min(props.rows.length, (page() + 1) * pageSize());

  /** Rows in the whole collection, as opposed to rows loaded. */
  const totalRows = () => props.total ?? props.rows.length;

  /**
   * The denominator of the "1–25 of N" range, which is NOT `total`. The range describes the
   * set being paged: uncontrolled, that is the rows in hand; under controlled paging `rows` is
   * only the current page, so the collection total is the right figure. Using `total` in both
   * cases claimed "1–25 of 142,517" over five pages of loaded rows, which is a contradiction
   * on its face.
   */
  const rangeTotal = () => (controlled() ? totalRows() : props.rows.length);

  /**
   * The size in force is always one of the options. `Select` matches by value and falls back
   * to its placeholder on no match, so a caller whose size is outside `pageSizes` — easy to do
   * now that the size can be controlled — would render a pager reading "Select..." with no
   * size shown at all.
   */
  const sizeOptions = () => {
    const sizes = props.pageSizes ?? DEFAULT_PAGE_SIZES;
    const withCurrent = sizes.includes(pageSize()) ? sizes : [...sizes, pageSize()].sort((a, b) => a - b);
    return withCurrent.map((n) => ({ id: String(n), label: String(n) }));
  };

  /**
   * Capture the caller's slot JSX ONCE, here in the component body where nothing is tracked.
   *
   * `props.toolbar` is a getter that re-evaluates the caller's JSX expression on every read.
   * Reading it straight from the markup below puts that read inside a reactive scope, so any
   * signal the caller's toolbar touches — a filter count, a popover's own `open` flag —
   * re-runs the getter and builds a brand-new subtree, throwing away the live one. That is
   * what made the Filter popover flash open and vanish: opening it set `filterOpen`, the
   * toolbar was rebuilt, and the freshly-mounted Popover started out closed again.
   *
   * Capturing once keeps ONE element per slot. Fine-grained reactivity inside it still works —
   * those bindings belong to the caller's own JSX, not to this read.
   *
   * **v2 does not change this.** Props are still getters over the caller's expression, so the
   * failure mode is identical; the only thing v2 adds is `resolve()`, which would memoise the
   * read rather than freeze it, and a memo still re-runs when the caller's signal changes. A
   * slot that must not be rebuilt has to be read outside the graph, and the component body is
   * the only place that is.
   */
  const toolbarSlot = props.toolbar;
  const filterBarSlot = props.filterBar;

  const hasToolbar = () => toolbarSlot !== undefined || props.total !== undefined;
  /**
   * True when the toolbar band holds NOTHING a phone shows — no controls, no actions, only the
   * count chip, which is desktop-only.
   *
   * The band then has to collapse rather than merely empty out: `/collection` passes a `total`
   * and no toolbar, so hiding the chip with `sm:` left a 44px strip of border and padding
   * above the column headings with nothing in it.
   */
  const toolbarIsDesktopOnly = () =>
    toolbarSlot === undefined && !props.actions?.length && props.total !== undefined;
  /** A heading band is pointless when no column has a label. */
  const hasHeadings = () => props.columns.some((c) => c.label);

  /**
   * Whether a given column is the one currently sorted, and which way.
   *
   * Reads only `sort[0]` — see the note on the prop. `undefined` means this column is not the
   * sort key, which is different from "sorted ascending" and has to stay different: an arrow
   * on every heading tells the reader nothing about which one is in force.
   */
  const sortState = (col: DataTableColumn<T>): 'asc' | 'desc' | undefined => {
    const key = props.sort?.[0];
    if (!key || !col.sortKey) return undefined;
    const desc = key.startsWith('-');
    return (desc ? key.slice(1) : key) === col.sortKey ? (desc ? 'desc' : 'asc') : undefined;
  };

  const sortable = (col: DataTableColumn<T>) => col.sortKey !== undefined && props.onSortChange !== undefined;

  /**
   * Cycle a column: unsorted → ascending → descending → unsorted.
   *
   * Three states, not two. A two-state toggle gives no way back to the collection's own order,
   * which for a stream is the only order with a stable cursor — so a reader who sorts by one
   * column to check something has no way to undo it short of a reload. Clearing emits `[]`,
   * which the server reads as "your default".
   */
  const cycleSort = (col: DataTableColumn<T>) => {
    const key = col.sortKey;
    if (key === undefined || props.onSortChange === undefined) return;
    const state = sortState(col);
    props.onSortChange(state === undefined ? [key] : state === 'asc' ? [`-${key}`] : []);
  };

  const body = () => (
    <>
      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <Show when={hasToolbar()}>
        <div
          class={cn(
            'flex items-center gap-3 flex-wrap px-4 sm:px-5 py-3.5 border-b border-black/5',
            toolbarIsDesktopOnly() && 'max-sm:hidden',
          )}
        >
          {toolbarSlot}

          {/* Secondary actions: buttons from `sm`, one menu below it. Both trees are in the
              DOM and one is `display: none`, which keeps it out of the accessibility tree —
              cheaper than a media-query signal for two presentations of the same list, and
              there is no state to keep in step. */}
          <Show when={props.actions?.length}>
            <div class="hidden sm:flex items-center gap-2">
              {/* `keyed={false}`: the caller rebuilds this array from `t()` calls on every
                  read, so keying by object identity would remount every button whenever
                  anything else on the page moved. */}
              <For each={props.actions} keyed={false}>
                {(action) => (
                  <Show when={!action().divider}>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={action().icon}
                      disabled={action().disabled}
                      onClick={() => action().onClick?.()}
                    >
                      {action().label}
                    </Button>
                  </Show>
                )}
              </For>
            </div>
            {/* `order-last`, so the menu lands at the card's TOP-RIGHT.

                DOM order puts the actions beside the toolbar's own controls, which is where
                the inline buttons belong on a desktop. On a phone the count chip is gone and
                the spacer would leave the trigger floating in the middle of the row, so this
                jumps it past the spacer. `order` and not a second DOM position: one
                declaration, no duplicate trigger to keep in step, and the desktop branch is
                `display: none` here anyway. */}
            <div class="sm:hidden order-last">
              <Dropdown
                align="right"
                items={props.actions ?? []}
                trigger={
                  <Button variant="ghost"
                    icon="more_vert"
                    size="icon-sm"
                    class="touch-44"
                    aria-label={tr('table.moreActions', 'More actions')}
                  />
                }
              />
            </div>
          </Show>

          <div class="flex-1" />

          {/* The count chip is DESKTOP ONLY.
              It restates what the pager's range already says, and on a phone it was spending
              a whole line of a 393px toolbar to do it — the row read "TOTAL RECORDS 5" above
              a five-row table. The number that matters on a phone is in the rows themselves. */}
          <Show when={props.total !== undefined}>
            <div class="hidden sm:flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/40 border border-white/50">
              <span class="text-2xs font-bold uppercase tracking-wider text-text-muted">
                {/* Through the dictionary, not a template string. `Total ${label}` puts the
                    caller's noun inside an English sentence frame, so a translator gets
                    "Total" and "records" as two unconnected fragments and cannot reorder them
                    — which Chinese needs. */}
                {props.filtered
                  ? tr('table.matching', 'Matching')
                  : tr('table.total', 'Total {{ label }}', {
                      label: props.totalLabel ?? tr('table.rowsLabel', 'records'),
                    })}
              </span>
              <span class="text-sm font-bold text-primary tabular-nums">
                {/* `totalRows()` in BOTH branches. This read `props.rows.length` when
                    filtered, which was right while this component sliced its own rows —
                    `rows` was then the whole filtered set — and became wrong the moment
                    paging was handed over, because `rows` is one page. Measured: with a
                    filter matching 15 rows and a page size of 10, the chip said "MATCHING 10"
                    beside a pager that said "of 15". `total` already means "matching the
                    filters" when a filter is on, so one expression serves both.

                    An em dash rather than `0` when the query FAILED and nothing was retained.
                    `0` is a measurement: it says the server looked and found nothing. Beside
                    an error notice that says the server could not be reached, it is the more
                    specific of the two claims and therefore the one a reader believes —
                    measured as "TOTAL TASKS 0" under a forced `unavailable` on
                    `/operations/tasks`. A retained window keeps its own total, because that
                    number was really measured, just not now. */}
                {props.failed && visibleRows().length === 0
                  ? '—'
                  : `${props.totalIsEstimate ? '≈' : ''}${totalRows().toLocaleString(formatLocale())}`}
              </span>
            </div>
          </Show>
        </div>
      </Show>

      {/* ── Active filters ──────────────────────────────────────────────── */}
      <Show when={filterBarSlot !== undefined && props.filterBarWhen !== false}>
        <div class="px-4 sm:px-5 py-2.5 border-b border-black/5">{filterBarSlot}</div>
      </Show>

      {/* ── Column headings ─────────────────────────────────────────────── */}
      <Show when={hasHeadings()}>
        <div class="flex items-center gap-3 px-4 sm:px-5 py-2.5 bg-white/30 border-b border-black/5">
          {/* Keyed by `id`, which is what a column's identity actually is. The definitions
              themselves are rebuilt per read (each carries a `cell` closure over the page's
              own signals), so object identity would remount the whole heading band — and the
              sort button inside it — on every unrelated update. */}
          <For each={props.columns} keyed={(col) => col.id}>
            {(col) => (
              <div class={cn(col().class, col().align === 'right' && 'text-right')}>
                {/* A plain span unless the column opts into sorting AND the caller supplied a
                    handler. Keeping the non-sortable branch as the exact markup it has always
                    been is what lets this component be synced into the two consoles whose
                    appearance is frozen without moving a pixel there. */}
                <Show
                  when={sortable(col())}
                  fallback={
                    <span class="text-2xs font-bold uppercase tracking-wider text-text-muted">{col().label}</span>
                  }
                >
                  <button
                    type="button"
                    onClick={() => cycleSort(col())}
                    // `aria-sort` belongs on the header CELL in a real table; this is a flex
                    // grid with no `role="columnheader"` to put it on, so the state is
                    // announced through the accessible NAME instead. A silent sort control is
                    // worse than a slightly verbose one.
                    aria-label={
                      sortState(col()) === 'asc'
                        ? `${col().label} — ${tr('table.sortDescending', 'Sort descending')}`
                        : `${col().label} — ${tr('table.sortAscending', 'Sort ascending')}`
                    }
                    class={cn(
                      'group/sort inline-flex items-center gap-1 rounded-full -mx-1 px-1',
                      'text-2xs font-bold uppercase tracking-wider transition-colors',
                      'focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30',
                      col().align === 'right' && 'flex-row-reverse',
                      sortState(col()) ? 'text-primary' : 'text-text-muted hover:text-text-primary',
                    )}
                  >
                    {col().label}
                    {/* The glyph is always PRESENT and only its opacity changes, so the
                        heading does not reflow by the icon's width when a column becomes
                        sorted — a 16px shift on every other column is how a sortable table
                        ends up feeling loose. */}
                    <Icon
                      name={sortState(col()) === 'desc' ? 'arrow_downward' : 'arrow_upward'}
                      size="xs"
                      aria-hidden="true"
                      class={cn(
                        'transition-opacity',
                        sortState(col()) ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-40',
                      )}
                    />
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>

      {/* ── Rows ──────────────────────────────────────────────────────────
          Four states, in priority order:

            1. loading with nothing to show  → placeholder bands
            2. failed with nothing to show   → nothing; the caller's notice explains it
            3. rows                          → the rows, dimmed while reloading
            4. none of the above             → the empty state

          The order matters at both boundaries. An empty result that is ALSO loading must read
          as loading, not as "nothing here": showing the empty state during a fetch is how a
          reader concludes their filter matched nothing when it has not been asked yet, and the
          two look identical, so there is no recovering from it afterwards. And an empty result
          that FAILED must say nothing at all — "No matches" beside an error notice is a false
          statement about the data, and it is the one a reader acts on.

          `Switch`, where v1 nested three `Show`s with `fallback`s to express the same
          priority. That form inverted the reading order — the LAST fallback was the highest
          priority state — and one of the three existed only to render `null`. A `Switch` reads
          top to bottom in the order the states actually take precedence, which is the order
          the comment above has always been written in. */}
      <Switch
        fallback={
          <div class="flex flex-col items-center justify-center gap-3 py-14 px-6 text-center">
            <Icon name={props.emptyIcon ?? 'inbox'} size="lg" class="text-text-muted opacity-50" />
            <div>
              <p class="text-sm font-medium text-text-primary">{props.emptyTitle ?? tr('table.noRows', 'Nothing here')}</p>
              <Show when={props.emptyDescription}>
                <p class="text-xs text-text-muted mt-0.5 max-w-[42ch]">{props.emptyDescription}</p>
              </Show>
            </div>
            {props.emptyAction}
          </div>
        }
      >
        <Match when={props.loading && visibleRows().length === 0}>
          <SkeletonRows rows={pageSize()} />
        </Match>
        <Match when={props.failed && visibleRows().length === 0}>{null}</Match>
        <Match when={visibleRows().length > 0}>
          {/* Dimmed, not replaced, while a NEW page is loading over an old one. The reader
              keeps the shape and the scroll position they had; the dim says the values are one
              request out of date. `pointer-events-none` stops a click landing on a row that is
              about to be replaced by a different one. */}
          <div
            class={cn(
              'divide-y divide-black/5 transition-opacity duration-150',
              props.loading && 'opacity-50 pointer-events-none',
            )}
            aria-busy={props.loading ? 'true' : undefined}
          >
            {/* `keyed={props.rowKey}` — the whole reason that prop exists, and the thing v1
                declared but could not do. A refetch that returns the same records as new
                objects now updates cells in place instead of rebuilding every row. */}
            <For each={visibleRows()} keyed={props.rowKey}>
              {(row) => (
                <div
                  class={cn(
                    'flex items-center gap-3 px-4 sm:px-5 py-3 transition-colors group',
                    props.onRowClick ? 'hover:bg-white/40 cursor-pointer' : 'hover:bg-white/40',
                  )}
                  onClick={props.onRowClick ? () => props.onRowClick?.(row()) : undefined}
                >
                  <For each={props.columns} keyed={(col) => col.id}>
                    {(col) => (
                      <div class={cn(col().class, col().align === 'right' && 'text-right')}>{col().cell(row())}</div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>
        </Match>
      </Switch>

      {/* ── Pager ───────────────────────────────────────────────────────── */}
      <Show when={paginate()}>
        {/*
          On a phone the footer is the RANGE on the left and the ARROWS on the right.

          "Show per page" is the one thing that goes: it is the control a reader changes least
          on a phone, and it was spending a line of a 393px card on a select. The range readout
          stays — "1–10 of 24" is the one fact the rows cannot show — and `justify-between` puts
          the two survivors at the card's two bottom corners.

          Unconditional rather than `max-sm:`: on a desktop the `flex-1` spacer already absorbs
          the row, so `justify-between` has nothing left to distribute and the layout is
          unchanged.
        */}
        <div class="flex items-center gap-3 flex-wrap justify-between px-4 sm:px-5 py-3 border-t border-black/5">
          <div class="hidden sm:flex items-center gap-2.5">
            <span class="text-sm text-text-muted">{tr('table.showPerPage', 'Show per page')}</span>
            {/* `w-fit`, not a hardcoded width.
                This was `w-[88px]`, which fits a two- or three-digit value and clips a
                four-digit one: the trigger's label carries `truncate`, so a page size of 1000
                rendered as "100…" — measured on Explore, whose sizes are [100, 250, 500,
                1000], as scrollWidth 23 against clientWidth 22 at just "100". A page-size
                control that misreports the page size is worse than an ugly one.
                `w-fit` lets the trigger size to its own content, and `min-w-22` keeps the row
                from twitching narrower as the value changes — the widest option sets the
                floor, so the control is stable while every value stays legible. */}
            <Select
              fullWidth
              class="w-fit min-w-22"
              /* The same words as the visible label above. Below `sm` this control is an action
                 sheet, detached from that label, and without a title it reads "Select…" over
                 four bare numbers. */
              label={tr('table.showPerPage', 'Show per page')}
              position="top"
              value={String(pageSize())}
              options={sizeOptions()}
              onChange={(v) => {
                setPageSize(Number(v));
                setPage(0);
              }}
            />
          </div>

          {/* Hidden below `sm`: with the left-hand block gone there is nothing to push against,
              and a `flex-1` here pinned four arrows to the right edge of an otherwise empty row
              instead of centring them. */}
          <div class="hidden sm:block flex-1" />

          {/* ── The readout ──────────────────────────────────────────────────
              ONE message per mode, never `{a}–{b} of {c}` glued from JSX children: a translator
              cannot reach the "–" or the " of " in that form, and the order of the numbers is
              not the same in every language. Digits stay locale-formatted.

              Cursor mode says how many rows are ON SCREEN out of how many MATCH, and makes no
              claim about position — because a stream cannot support one. Offset mode keeps the
              range it has always shown, since a caller in that mode really does know where it
              is. */}
          <span class="text-xs text-text-muted tabular-nums">
            <Show
              when={props.cursor}
              fallback={tr('table.rowsRange', '{{ from }}–{{ to }} of {{ total }}', {
                from: firstShown().toLocaleString(formatLocale()),
                to: lastShown().toLocaleString(formatLocale()),
                total: rangeTotal().toLocaleString(formatLocale()),
              })}
            >
              {tr('table.showingOf', 'Showing {{ shown }} of {{ total }}', {
                shown: props.rows.length.toLocaleString(formatLocale()),
                total: totalRows().toLocaleString(formatLocale()),
              })}
            </Show>
          </span>

          <div class="flex items-center gap-3 sm:gap-1">
            {/* Four moves in both modes, but driven from different facts: a page index in
                offset mode, and `atStart`/`atEnd` in cursor mode. There is no page NUMBER
                between the arrows in cursor mode — nothing in a stream response can honestly
                fill it, and a number that has to be invented is worse than a gap.

                `touch-44` on each arrow: they are `size="sm"` (32px), the smallest controls in
                the app, sitting in a row of four where a mis-tap goes to the wrong page. The
                utility grows only the hit area, so the desktop pager keeps its compact look.

                `gap-3` below `sm` is what makes that honest, and it is not cosmetic.
                `.touch-44` centres a 44px region on a 32px control, so the region spills 6px
                past each edge. At `gap-1` the pitch is 36px and every pair of neighbours
                OVERLAPS by 8px — the later sibling wins, so a tap 2px right of "Next page"
                resolved to "Last page". Four overlapping targets are worse than four small
                ones, which is the opposite of what the utility is for. 12px of gap absorbs both
                spills exactly: the regions end up adjacent, each a true 44×44, with none of the
                gap left over to reach the page number. `sm:gap-1` keeps the desktop pager
                compact, where a pointer needs neither. */}
            <Button variant="ghost"
              icon="first_page"
              size="icon-sm"
              class="touch-44"
              aria-label={tr('table.firstPage', 'First page')}
              disabled={props.cursor ? props.cursor.atStart : page() === 0}
              onClick={() => (props.cursor ? props.cursor.onFirst() : setPage(0))}
            />
            <Button variant="ghost"
              icon="chevron_left"
              size="icon-sm"
              class="touch-44"
              aria-label={tr('table.previousPage', 'Previous page')}
              disabled={props.cursor ? props.cursor.atStart : page() === 0}
              onClick={() => (props.cursor ? props.cursor.onPrev() : setPage(page() - 1))}
            />
            <Show when={!props.cursor}>
              <span class="px-2 text-xs text-text-secondary tabular-nums">
                {page() + 1} / {pageCount()}
              </span>
            </Show>
            <Button variant="ghost"
              icon="chevron_right"
              size="icon-sm"
              class="touch-44"
              aria-label={tr('table.nextPage', 'Next page')}
              disabled={props.cursor ? props.cursor.atEnd : page() >= pageCount() - 1}
              onClick={() => (props.cursor ? props.cursor.onNext() : setPage(page() + 1))}
            />
            <Button variant="ghost"
              icon="last_page"
              size="icon-sm"
              class="touch-44"
              aria-label={tr('table.lastPage', 'Last page')}
              disabled={props.cursor ? props.cursor.atEnd : page() >= pageCount() - 1}
              onClick={() => (props.cursor ? props.cursor.onLast() : setPage(pageCount() - 1))}
            />
          </div>
        </div>
      </Show>
    </>
  );

  /*
   * `@container` on the root, so a column can hide itself based on the space the TABLE has
   * rather than the space the WINDOW has.
   *
   * ── Why the viewport was the wrong thing to measure ───────────────────────────
   *
   * Column classes are written `hidden lg:block`, and `lg:` is a VIEWPORT query. The table's
   * actual width is the viewport minus the sidebar (~330px when expanded) minus whatever a
   * split panel is taking (half the remaining width on the pages that have one). Measured at a
   * 1440px viewport: `/dashboards/reports` gave its table 1110px, while `/operations/audit`
   * and `/agents/tools` gave theirs 654px — and all three showed every `lg:` and `xl:` column,
   * because the WINDOW satisfied those breakpoints.
   *
   * On `/dashboards/reports` that summed to 1032px of fixed columns plus 96px of gaps = 1128px
   * inside a 1110px row. With no free space, the primary column's `flex-1 min-w-0` resolved to
   * exactly 0px: the heading `Report` printed on top of `Schedule`, and the cell's note wrapped
   * one word per line into a 500px-tall row. `flex-1 min-w-0` was not the bug — it was doing
   * precisely what it is defined to do with negative free space.
   *
   * A container query fixes the class of bug rather than one table: the same page is correct
   * with the sidebar collapsed, with a split panel open, and on a phone, without anyone
   * recomputing a breakpoint. Tailwind v4 ships `@container` and `@md:`/`@lg:` variants, so
   * this is one class here plus `@`-prefixed variants in the column definitions.
   */
  return (
    <Show when={!props.bare} fallback={<div class={cn('@container', props.class)}>{body()}</div>}>
      <Card padding="none" class={cn('@container overflow-hidden', props.class)}>
        {body()}
      </Card>
    </Show>
  );
}

/**
 * A chip for one applied filter, with its own remove button. Grouped in `DataTable`'s
 * `filterBar`. A filter panel that hides what it is doing is how someone ends up convinced a
 * record has been deleted.
 */
export const FilterChip: Component<{ label: string; onRemove: () => void }> = (props) => (
  <span class="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
    {props.label}
    <button
      type="button"
      class="inline-flex items-center justify-center size-4 rounded-full hover:bg-primary/20 transition-colors"
      onClick={props.onRemove}
      aria-label={tr('ui.removeFilter', 'Remove filter: {{ label }}', { label: props.label })}
    >
      <Icon name="close" size="xs" />
    </button>
  </span>
);

/** The chip row itself, with the "Clear all" escape hatch. */
export const FilterChipBar: Component<{ children: JSX.Element; onClearAll?: () => void }> = (props) => (
  <div class="flex items-center gap-2 flex-wrap">
    {props.children}
    <Show when={props.onClearAll}>
      <button
        type="button"
        class="text-xs text-text-muted hover:text-text-primary ml-1 px-1.5 py-0.5 rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
        onClick={props.onClearAll}
      >
        {tr('ui.clearAll', 'Clear all')}
      </button>
    </Show>
  </div>
);

/** A count badge for a Filter button — "Filter ③". */
export const FilterCount: Component<{ count: number }> = (props) => (
  <Show when={props.count > 0}>
    <span class="ml-1 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-primary text-white text-3xs font-bold tabular-nums">
      {props.count}
    </span>
  </Show>
);

export default DataTable;
