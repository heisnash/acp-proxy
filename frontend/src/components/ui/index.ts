/**
 * UI barrel — the presentational layer, grouped by what each piece is for.
 *
 * Everything here is free of store and router imports (see CLAUDE.md's three layers), so a
 * component can be lifted into another project unchanged. Strings go through `tr()` from
 * `@/lib/translate`, never `t()` from a store, for the same reason.
 *
 * ── One name changed on the way to v2, and it had to ──────────────────────────
 *
 * `Loading` is gone from this barrel: **Solid 2 exports `Loading` itself** — the boundary that
 * replaced `Suspense`. A spinner of the same name means every file needing both writes one
 * under an alias, and a reader seeing `<Loading />` cannot tell whether it paints or waits.
 * The primitive gave up the name: `Spinner` is the ring, `LoadingOverlay` is the blocking
 * scrim, and v1's third mode — the branded full-page boot loader — is markup in `Document.tsx`
 * now, because it must paint before any module is parsed. `Loading.tsx` explains the split at
 * the top of the file.
 *
 * That is the whole diff against v1's barrel. Every other export below is the same identifier
 * from the same file, which is deliberate: the pages, the two prototypes and the docs all name
 * these, and a rewrite that also renames its surface cannot be checked against the thing it
 * replaced.
 *
 * ── Exports with no call site ─────────────────────────────────────────────────
 *
 * A template should ship more than its demo uses, so these are kept deliberately. v1's list
 * was EIGHT and is reproduced here with the rename applied:
 *
 *   Spinner            the ring on its own, for a route-level wait (v1: `Loading`)
 *   MenuLabel          a group heading inside a Dropdown
 *   AvatarWithStatus   an avatar with a presence dot
 *   CardHeader         Card's title/action bar
 *   PageTitle          a page's own large title block (its sibling `SectionLabel` has ~160
 *                      call sites, so `PageHeading.tsx` is half-used rather than dead)
 *   ScopeList          a wrapping row of `ScopePill`s
 *   SkeletonList       a stack of `SkeletonListItem`s
 *   StatCard           one metric tile. Every page uses `StatRow`, which renders `StatCard`
 *                      itself, in this same file — so the EXPORT has no caller even though the
 *                      component runs on nearly every page. Exported for a lone tile outside a
 *                      row.
 *
 * **That list is INHERITED, not yet measured here**, and the difference matters. It was counted
 * against v1's `src/pages/`; this project's `src/routes/` is written after this file, so as of
 * writing the honest count for every export below is zero. Re-count once the routes exist —
 * `LoadingOverlay` in particular is a new export that may or may not earn a call site — and
 * replace this paragraph with the measurement. A stale "no call site anywhere" heading is worse
 * than no list at all: it is the sentence a cleanup pass trusts.
 *
 * Counting this is easy to get wrong in three directions, and each has happened:
 *
 *   · Grepping the NAME over-reports — `Loading` matched the dictionary string `'Loading…'`
 *     (and now matches Solid's own boundary in every file that suspends), and `StatCard`
 *     matches two page comments explaining `delta`.
 *   · Matching a file by its STEM under-reports, because every secondary export lives in a
 *     differently-named file (`AvatarWithStatus` in `Avatar.tsx`).
 *   · A NON-TEXT source file makes `grep` report zero matches with no error. A NUL byte in v1's
 *     `SegmentedTabs.tsx` did exactly that; `file -b` on the target is the check.
 *
 * Count `<Name` renders, and treat a prototype's `primitives.tsx` re-export as a forward, not a
 * use. An earlier version of v1's list claimed `SkeletonCardGrid`, `RingGauge` and `AddCard`
 * were uncalled when they have 21, 1 and 9 render sites.
 *
 * A genuine DUPLICATE is different and gets removed, which is what happened to v1's three extra
 * tab rows (see the Tabs section below): an unused component that merely lacks a call site is an
 * option, but an unused component that reimplements one already here is a trap.
 *
 * Three internal exports are deliberately NOT re-exported here, matching v1: Badge's `VARIANTS`
 * and `SIZES` tables (un-exported entirely — they are `Record<Variant, string>` maps of class
 * lists, and exporting one invites a caller to assemble Badge's classes by hand, which is the
 * one thing Badge exists to prevent; v1 named this `badgeVariants` and built it with
 * `class-variance-authority`, which this project does not have — see the note in `Badge.tsx`),
 * `statGridClass`
 * (`Skeleton.tsx` imports it directly so a placeholder grid cannot drift from the real one) and
 * `PopoverPlacement` (callers pass a literal, and the type is `lib/popper.ts`'s vocabulary).
 *
 * Every type here is exported with `export type`, which `verbatimModuleSyntax` requires: a
 * value-form re-export of a type would emit a runtime import of a binding that does not exist.
 */

// ── Atoms ────────────────────────────────────────────────────────────────────
export { Icon } from './Icon';
export { Logo } from './Logo';
export { Avatar, AvatarWithStatus } from './Avatar';
export { Badge, NotificationBadge } from './Badge';
export { IconHolder } from './IconHolder';
export type { IconHolderSize, IconHolderTone } from './IconHolder';

// ── Controls ─────────────────────────────────────────────────────────────────
export { Button } from './Button';
export { FormActions } from './FormActions';
export { Input, Textarea } from './Input';
/* `TextField` is `Input`'s short-form twin: the label starts as the placeholder and floats up once
   there is content. Both exist on purpose — see the comparison at the top of `TextField.tsx`. */
export { TextField } from './TextField';
export { SearchInput, PhoneSearch } from './SearchInput';
export type { SearchInputSize } from './SearchInput';
export { ExpandingSearch } from './ExpandingSearch';
export type { ExpandingSearchSize } from './ExpandingSearch';
export { Select } from './Select';
export type { SelectOption } from './Select';
export { Toggle } from './Toggle';
/**
 * `Checkbox` and `Radio` are ONE file (`Choice.tsx`) rather than two, which is the one thing to know
 * before grepping for a file named after either: they are the same 22px circle in the same 44px row and
 * differ by a mark and by their semantics, so writing the row twice would be the "same look written
 * twice" claim this repo has already had break on it.
 *
 * Read the file's header before reaching for either. Both are iOS's MULTI-SELECT CIRCLE, not macOS's
 * rounded-rect checkbox — iOS has neither control, so a rounded rectangle here would have been the
 * first square interactive thing in the app — and for one-of-N with five or fewer visible options
 * `SegmentedTabs` is the more platform-correct answer than `Radio`.
 */
export { Checkbox, Radio } from './Choice';

// ── Overlays ─────────────────────────────────────────────────────────────────
export { Dropdown, Popover } from './Dropdown';
export type { DropdownItem } from './Dropdown';
export { MenuRow, MenuSeparator, MenuLabel } from './MenuRow';
export { InsetGroup, InsetRow } from './InsetList';
/**
 * The phone bar itself is NOT here any more — it is `components/layout/Toolbar.tsx`, merged with
 * the desktop header into one component, because half of that bar reads stores (a notifications
 * popover, the profile menu) and this directory may not. What stayed is the part that knows
 * nothing: `ButtonGroup` draws both of the bar's edges, and `createCollapsingTitle` is the
 * scroll state behind its large-title handshake. `/settings` imports the latter from this barrel,
 * which is the path it always used.
 */
export { createCollapsingTitle } from './CollapsingTitle';
export { ButtonGroup } from './ButtonGroup';
export type { ButtonGroupItem } from './ButtonGroup';
export { ActionSheet } from './ActionSheet';
export type { SheetOption } from './ActionSheet';
/**
 * `Sheet` and `ActionSheet` are two components on purpose, and the names are worth reading
 * carefully: `ActionSheet` presents a CHOICE (it takes `options`/`selected`/`onPick` and closes on
 * a pick), `Sheet` takes `children` and holds anything. Their APIs have nothing in common, so a
 * single component with a mode prop would be two components sharing a file.
 *
 * It has NO call site in this app yet, deliberately and in the sense the "exports with no call
 * site" note above describes: its first consumer is the lakehouse console's `SplitPanel`, whose
 * phone presentation is the reported defect that motivated the component. A demo route here would
 * be worth adding and is not a prerequisite.
 */
export { Sheet } from './Sheet';
/**
 * `Popup` is the third overlay and the split between the three is by what the reader is being told,
 * not by geometry: `Sheet` says "you have not left this page", `Modal` is a short decision as a
 * centred card at every width, and `Popup` says "you have left it for now" — a full SCREEN on a
 * phone, a 560px dialog from `md`. Its header comment has the table.
 *
 * Like `Sheet` it has no call site here yet. It is the presentation a create form or a wizard step
 * wants on a phone, which `Modal` cannot give: a card with 16px gutters is right for two fields and
 * wrong for a screen's worth.
 */
export { Popup } from './Popup';
export { Modal } from './Modal';
export { ConfirmDialog } from './ConfirmDialog';
export { Toaster, toast } from './Toast';
export type { ToastOptions, ToastVariant } from './Toast';

// ── Surfaces ─────────────────────────────────────────────────────────────────
export { Card, CardHeader } from './Card';
export { EmptyState } from './EmptyState';
export type { EmptyStateProps } from './EmptyState';
export { Spinner, LoadingOverlay } from './Spinner';
export type { SpinnerSize } from './Spinner';

/**
 * ── Page primitives ──────────────────────────────────────────────────────────
 *
 * The composed shapes a console page is built from. In v1 these lived in a ~460-line
 * `primitives.tsx` under each prototype's own pages directory — two copies that had drifted
 * apart on `Notice`'s tone list — and the template shipped none of them. They are here so all
 * the projects share one definition.
 */
export { PageTitle, SectionLabel } from './PageHeading';
export { StatCard, StatRow } from './StatCard';
export type { StatItem } from './StatCard';
export { EntityCard, AddCard } from './EntityCard';
export type { EntityMeta } from './EntityCard';
export { ListRow, ListCard, MetaRow, MetaList } from './ListCard';
export { Notice } from './Notice';
export type { NoticeTone } from './Notice';
export { ProgressBar, QuotaBar, RingGauge, HealthDot } from './Gauge';
export { MonoId, MaskedId, ScopePill, ScopeList, StatusBadge } from './MonoId';

/**
 * ── Settings shell ───────────────────────────────────────────────────────────
 *
 * The section rail and the three row/field shapes a settings page is built from. In v1
 * `SettingRow` and the rail were hand-copied in all three `pages/Settings.tsx`, and the copies
 * had already drifted on padding.
 *
 * `ChoiceCards` is `aria-pressed` BUTTONS rather than a radio group on purpose — a radio group
 * cannot autosave, because a screen reader has to select an option to read it. The reasoning is
 * in the file; it decides whether the card holding it needs a save button.
 */
export { SettingsRail, SettingRow, FieldBlock, ChoiceCards } from './SettingsShell';
export type { SettingsSection, ChoiceOption } from './SettingsShell';

// ── Tables ───────────────────────────────────────────────────────────────────
export { DataTable, FilterChip, FilterChipBar, FilterCount, ACTIONS_COLUMN_CLASS } from './DataTable';
export type { DataTableColumn, DataTableProps } from './DataTable';

/**
 * ── Tabs ─────────────────────────────────────────────────────────────────────
 *
 * TWO components, and the split is by intent rather than by looks:
 *
 *   `SegmentedTabs`  switches a VIEW. One sliding indicator in a shared track; selection is
 *                    pure CSS (radio + `:has()`), so a click runs no JavaScript. Four variants
 *                    and an `iconOnly` mode cover every tab row in the projects here.
 *   `FilterTabs`     NARROWS one view. Unenclosed pills, no track, no travelling indicator — a
 *                    set of independent toggles rather than one control with a position.
 *
 * v1 removed three others once `SegmentedTabs` covered their cases, and they are not coming back
 * here, because a lookalike in this barrel is worse than a missing feature: whoever reaches for
 * it gets subtly different mechanics and nothing warns them.
 *
 *   `Tabs`        a pill row with a track and no sliding indicator. Zero call sites.
 *   `PillTabs`    a second segmented control, measured in JS. Existed for the `iconOnly`
 *                 toolbar switch; `SegmentedTabs` grew `iconOnly`.
 *   `TabButtons`  independent bordered pills. Visually near-identical to `variant="immersive"`
 *                 at rest, minus the slide. Zero call sites.
 */
export { SegmentedTabs } from './SegmentedTabs';
export type { SegmentedTab, SegmentedTabsProps, SegmentedTabsSize, SegmentedTabsVariant } from './SegmentedTabs';
export { FilterTabs } from './FilterTabs';
export type { FilterTab, FilterTabsProps } from './FilterTabs';

/**
 * `Tabbar` is the THIRD thing with "tab" in its name and it is not a tab row: those two switch or
 * narrow a view WITHIN one screen, while this navigates BETWEEN screens — a bottom bar on a phone, a
 * vertical rail from `md`. Its items take an `href`, which is the difference stated in the type.
 *
 * **It is not for a page that renders inside `Layout`.** This shell's `Sidebar` is already the app's
 * navigation at both widths, and both platforms prohibit two simultaneous navigation affordances
 * (Android says it twice, verbatim; `docs/design-language.md` §6.8). It is here for a surface that has
 * no sidebar — a signed-out flow, a public page, an embedded panel, a kiosk.
 *
 * In this app that is exactly one route: `/landing`, which is the only one that does not wrap itself in
 * `Layout` (its own header says so). It does not use this yet — it is a single scrolling page with one
 * link, so it has nothing to navigate BETWEEN — which is the honest reason there is no call site here,
 * in the sense the "exports with no call site" note above describes. The moment that page grows a
 * second and third section as separate routes, this is the control for it.
 *
 * `TABBAR_INSET_CLASS` goes on the caller's scrolling content: both presentations are `fixed`, so
 * without it the last row of a list sits under the bar and cannot be reached.
 */
export { Tabbar, TABBAR_INSET_CLASS } from './Tabbar';
export type { TabbarItem } from './Tabbar';

/**
 * ── Loading gates ────────────────────────────────────────────────────────────
 *
 * None of these four is a suspension boundary, and each says so in its own file — which is worth
 * knowing before reaching for `Loading` from `solid-js` instead. A boundary is driven by what is
 * unresolved BENEATH it; these are driven by time and by intent: `TabPanel` holds a placeholder
 * for as long as the tab indicator is travelling, `DeferredContent` and `DeferredPanel` hold one
 * until a chosen moment so a panel does not resize under the reader, and `Skeleton*` is the
 * MEASURED shape they all hold. Use `Loading` where the question is "has the data arrived"; use
 * these where it is "should the reader see this yet".
 */
export { TabPanel } from './TabPanel';
export { DeferredPanel } from './DeferredPanel';
export type { DeferredPanelProps } from './DeferredPanel';
export { DeferredContent } from './DeferredContent';
export type { DeferredContentProps } from './DeferredContent';
export {
  Skeleton, SkeletonHeading, SkeletonListItem, SkeletonList, SkeletonListCard,
  SkeletonTable, SkeletonChartGrid, SkeletonCardGrid, SkeletonRows, SkeletonStatRow,
} from './Skeleton';
