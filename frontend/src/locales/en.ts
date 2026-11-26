/**
 * English — the base dictionary, compiled into the bundle.
 *
 * This file is the CONTRACT every other locale is checked against: `Dict` in
 * `stores/i18n.ts` is `typeof en`, so a key that is not here cannot be used in a
 * component, and `public/assets/locales/*.json` is a deep partial of this shape.
 *
 * ── One of TWO files carried over from v1 unchanged, and why ─────────────────
 *
 * Everything else in `src/` was rewritten for Solid 2. This was copied byte for byte,
 * for the same reason `lib/stream.ts` was: it is one half of a contract whose other
 * half is FROZEN. `public/assets/locales/zh.json` shipped with this repo and is not
 * being retranslated, and `scripts/check-locales.mjs` fails on any key in a locale file
 * with no English counterpart — so rewording a key here breaks the gate, and rewording a
 * VALUE silently desynchronises the two languages. There is also no v2 mechanism to
 * express differently: a dictionary is data.
 *
 * ── Rules that keep translation possible ─────────────────────────────────────
 *
 * · **Two levels, `section.key`.** The lookup in `stores/i18n.ts` splits on the FIRST
 *   dot and indexes twice, so a third segment lands inside a key name and resolves to
 *   nothing. Deeper nesting is also harder to grep for in JSX.
 * · **Whole sentences, never concatenation.** `'Deleted ' + n + ' items'` cannot be
 *   translated — word order and pluralisation differ per language. Use one message
 *   with `{{ n }}` and let the translator move it.
 * · **No markup inside a message.** If a phrase needs bold in the middle, split the
 *   component, not the sentence.
 * · **Keys name the MEANING, not the English.** `common.save`, not `common.saveText`;
 *   renaming a key because the English wording changed invalidates every locale.
 *
 * ── What is deliberately NOT here ────────────────────────────────────────────
 *
 * Sample data. `Home`'s activity feed, `Search`'s document fixtures and the tenant
 * member list are stand-ins for a backend and would arrive translated (or not) from
 * the server. Adding them here would triple this file to translate strings that
 * disappear the moment the template is wired to a real API. The chrome — nav, menus,
 * empty states, buttons, settings — is what a real app keeps, so that is what is
 * covered.
 */

export const en = {
  /**
   * Sidebar and search-index labels.
   *
   * Keys name the ARCHETYPE, matching the routes — see the note in
   * components/layout/nav.ts. They replaced `itemOne`…`itemTen`, which named
   * nothing and left the sidebar reading like a numbered list of placeholders.
   */
  nav: {
    overview: 'Overview',
    accounts: 'Accounts',
    playground: 'Playground',
    collection: 'Collection',
    workspace: 'Workspace',
    records: 'Records',
    inbox: 'Inbox',
    /* `/cards` is the two-column archetype. It is the ONLY reader of the section named below,
       whose own name is a leftover: the route this label points at is not the route that section
       is called after. See the note at the top of `routes/cards.tsx`. */
    cards: 'Cards',
    extensions: 'Extensions',
    /**
     * Brand names. Keys exist so `NavItem.label` can stay a `MessageKey` with no
     * escape hatch, but no locale file should translate them — "GitHub" is GitHub
     * in every language, and a `zh.json` entry for it would be a mistake waiting
     * to be made.
     */
    github: 'GitHub',
    gitlab: 'GitLab',
    section1: 'Section 1',
    section2: 'Section 2',
    /* `/components` is the reference route — a live example per export in `components/ui/`.
       It is not a page ARCHETYPE like the four in the primary group, but it is the first
       thing an adapter of this template reaches for, so it gets a top-level entry. */
    components: 'Components',
    expandSidebar: 'Expand sidebar',
    collapseSidebar: 'Collapse sidebar',
    openNavigation: 'Open navigation',
    /* The drawer's own dismiss. Distinct from `collapseSidebar`, which narrows a rail
       that stays on screen — the two are the same button at different widths. */
    closeNavigation: 'Close navigation',
  },

  /**
   * Long-form copy — page subtitles, filter captions, empty-state prose.
   *
   * ── Why these have their own section ─────────────────────────────────────────
   *
   * They are the SENTENCES, as opposed to the labels everywhere else in this file.
   * Sentences were the last thing still hardcoded in the pages
   * (`headerSubtitle="A filterable collection — pick a row…"`), which meant the
   * chrome around them translated and the one line explaining the page did not.
   *
   * The keys are deliberately SHORT and named for their slot, not their content:
   * `copy.collectionSubtitle`, not `copy.aFilterableCollectionPickARow`. A key that
   * embeds the English wording has to be renamed when the wording changes, which
   * invalidates every translation of it — and a locale file whose keys are longer
   * than its values is unpleasant to work in.
   *
   * These are also the keys most worth editing WITHOUT a rebuild, which is what
   * `public/assets/locales/en.json` is for — see the note there and in
   * `stores/i18n.ts`. The values here are the compiled fallback, so a failed fetch
   * shows correct English rather than a bare key.
   */
  copy: {
    overviewSubtitle: 'Activity, usage and the state of this tenant at a glance.',
    collectionSubtitle: 'A filterable collection — pick a row to open its detail panel.',
    recordsSubtitle: 'A collection paged and filtered by the page, with its controls on the grid.',
    workspaceSubtitle: 'One page, several subviews — tab state lives in the URL.',
    componentsSubtitle: 'Every export in `components/ui/`, with one live example each.',

    /** The `SegmentedTabs` captions on /collection — one line per segment. */
    filterAllCaption: 'Every item, whatever its state.',
    filterActiveCaption: 'Running now and reporting healthy.',
    filterPausedCaption: 'Stopped deliberately — they keep their configuration.',
    filterFailedCaption: 'Stopped on their own after an error, and need attention.',
    /** "{{ shown }} of {{ total }} shown" — one message, so the order can move. */
    shownOfTotal: '{{ shown }} of {{ total }} shown',

    nothingHere: 'Nothing here',
    emptyCollection: 'No item matches the current filter.',
    recordsEmpty: 'This view holds no records.',
    recordsEmptyFiltered: 'No records match the current filters.',
    /** ADDED with `records.noCollections` / `records.noQuotas` — the prose half of those two. */
    catalogEmpty: 'Nothing has been grouped into a collection yet.',
    quotasEmpty: 'This plan declares no limits.',

    /**
     * One applied filter, as its chip: "Status: Paused".
     *
     * **ADDED, and a bug fix of the same kind as `ownedUpdated`.** v1 built four of these as
     * `` `${t('col.status')}: ${value}` `` at the call site, which puts the separator out of a
     * translator's reach — and the separator is not universal: Chinese sets a full-width colon and
     * no space. As one message the pair can also be reordered.
     */
    filterChip: '{{ field }}: {{ value }}',

    planLimits: 'Plan limits',
    planLimitsHint: 'What this tenant is allowed, and how much of it is spent.',

    /**
     * The detail panel's byline on /collection.
     *
     * **ADDED by this migration, and it is a bug fix.** v1 wrote this line as glued JSX
     * children — `Owned by {row.owner} · updated {relative}` — which is the shape CLAUDE.md
     * forbids ("never concatenate a sentence"): a translator cannot reach the " · updated "
     * between the two values, and cannot reorder them, so the whole byline stayed English in
     * every locale. As one message with two placeholders it can.
     *
     * ── The policy for keys this migration adds, stated once here ────────────────
     *
     * Every key marked ADDED in this file replaces text v1 had hardcoded in a page, and each
     * one is annotated with the defect that made it worth adding. The rule for the boundary:
     * text the UI would still need with an empty collection is page design and belongs here;
     * text that arrives in a response (a stat's `label`, a file's `kind`) is data and does
     * not. TOAST titles and bodies are the deliberate exception — they stay inline English,
     * as v1 had them, because in this template they narrate what the mock did not do rather
     * than being part of the product's copy.
     *
     * `public/assets/locales/zh.json` is v1's file plus SIX keys — `common.disconnected`,
     * `settings.deleteCount{Admins,Exports,Integrations}` and
     * `settings.integration{Connected,Disconnected}Hint` — each translated as it was added,
     * because each one replaced a Chinese string that had been assembled in a page. The other
     * fourteen added keys have no Chinese yet and fall back to the English here, which is exactly
     * what v1 rendered, with the difference that a translator now has somewhere to put the
     * translation. `check-locales` names them (389/405 as of writing), reports it as a coverage
     * gap and does not fail on it, which is the intended verdict.
     *
     * Do not restate this as "byte-identical to v1's" — an earlier version of this paragraph did,
     * and it was measured false: 17,132 bytes against 16,782.
     */
    ownedUpdated: 'Owned by {{ owner }} · updated {{ updated }}',

    newItem: 'New item',
    newItemHint: 'Give it a name; everything else can be changed later.',
    deleteItem: 'Delete item?',
    deleteItemHint: '"{{ name }}" will be permanently removed. This cannot be undone.',

    /**
     * The one error state a page can reach now that its data arrives over a wire.
     *
     * `detail` carries the Connect code and message verbatim. Deliberately NOT
     * translated: it is a diagnostic, and a translated error code cannot be searched
     * for. The sentence around it is translated; the code inside it is not.
     */
    loadFailed: 'Could not load this view',
    loadFailedHint: 'The request did not complete. {{ detail }}',
    retry: 'Try again',

    /**
     * The other error state, and a different KIND: a render threw, so there is no page left to
     * caption. Read by `App`'s `<Errored>` fallback and nothing else.
     *
     * Two sentences rather than one, because the reader has to be told two separate things — that
     * the failure is in the app and not in what they did, and that retrying is worth a try. The
     * stack itself goes on screen untranslated beside them.
     */
    crashed: 'Something broke while drawing this screen',
    crashedHint:
      'This is a fault in the app, not something you did. Retrying re-renders the screen; the details below are what went wrong.',
  },

  /** Verbs and nouns reused across pages. One home so they cannot drift apart. */
  common: {
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    edit: 'Edit',
    search: 'Search',
    /** The phone bar's leading arrow on a screen that returns to wherever it was opened from. */
    back: 'Back',
    loading: 'Loading…',
    connect: 'Connect',
    disconnect: 'Disconnect',
    connected: 'Connected',
    /* The state, not the verb — `disconnect` above is the button. Added while porting the
       integrations card, which raised its toast with a hard-coded English title: the one
       kind of missing translation `check-locales` cannot see, because a string with no key
       has no key to be absent. */
    disconnected: 'Disconnected',
    invite: 'Invite',
    documentation: 'Documentation',
    support: 'Support',
    viewAll: 'View all',
    open: 'Open',
    duplicate: 'Duplicate',
    download: 'Download',
    create: 'Create',
    details: 'Details',
    /** The "no constraint" option in a filter select. Its VALUE is `''`. */
    any: 'Any',
    list: 'List',
    grid: 'Grid',
    filter: 'Filter',
    export: 'Export',
    accepted: 'Accepted',
    clearAll: 'Clear all',
  },

  /*
   * There is no `ui` section, and there is no `table` or `time` section either.
   *
   * Those strings live INSIDE their components, passed to `tr()` as the English
   * default — see `lib/translate.ts`. They were briefly here, and moving them out is
   * what let `components/ui/` and `lib/utils.ts` stop importing this module: both are
   * copied verbatim into two prototype consoles, one of which has no i18n layer, so a
   * dictionary import made them exceptions to the verbatim rule.
   *
   * `zh.json` still carries `ui.*`, `table.*` and `time.*` — a locale file may override
   * a `tr()` key exactly as it overrides a key from here. What it does NOT get is a
   * `MessageKey`, so `scripts/check-locales.mjs` recovers those keys by scanning the
   * source for `tr('…'` call sites. That scan is the only gate behind them.
   *
   * The rule for deciding where a string goes:
   *
   *   · a PAGE or a layout component  → here, typed as a `MessageKey`
   *   · `components/ui/` or `lib/`    → inline at the call site, via `tr()`
   */

  /**
   * Column headings, shared across every table in the app.
   *
   * One home because they repeat: `Name` and `Owner` appear on three pages each, and
   * three copies of a heading are three chances for one of them to stay English.
   */
  col: {
    name: 'Name',
    owner: 'Owner',
    status: 'Status',
    updated: 'Updated',
    region: 'Region',
    tier: 'Tier',
    requests: 'Requests',
    /** 95th-percentile latency. Not translated in most locales, but it is a label. */
    latencyP95: 'p95',
    event: 'Event',
    size: 'Size',
    kind: 'Kind',
    identifier: 'Identifier',
    lastUpdated: 'Last updated',
    tags: 'Tags',
  },

  /**
   * Enum VALUES rendered as display text.
   *
   * The wire value stays English — `status: 'active'` is what the filter matches on, and
   * translating it would make the Chinese UI filter nothing. These are the labels shown
   * for those values, resolved through an explicit `Record<Status, MessageKey>` map at
   * each call site so a new enum member is a compile error rather than a blank badge.
   */
  status: {
    active: 'Active',
    paused: 'Paused',
    failed: 'Failed',
    archived: 'Archived',
  },

  /** Role names. Same arrangement as `status` — the wire value is not translated. */
  role: {
    owner: 'Owner',
    admin: 'Admin',
    editor: 'Editor',
    viewer: 'Viewer',
  },

  /**
   * Theme names, keyed by theme id.
   *
   * `stores/theme.ts` already carries a `name` on each palette, and this does NOT replace
   * it — the store is core and stays untouched. That `name` is the identifier a swatch is
   * labelled by in code; this is the display string, resolved by id at the two places a
   * theme is named on screen (the appearance cards and the profile swatches). Keeping them
   * separate is what lets a palette be added without touching the dictionary, and a
   * translation added without touching the store.
   */
  theme: {
    blue: 'Blue',
    pink: 'Pink',
    purple: 'Purple',
    dark: 'Dark',
    /** The generated theme. Not a palette — a seed colour plus a mode. */
    custom: 'Custom',

    /*
     * The Theme Controls panel, in the toolbar. `hue`/`chroma`/`tone` name the three axes and
     * are deliberately the technical words rather than "warmth"/"vividness"/"brightness": the
     * panel draws each one's whole range as a gradient under its slider, so the picture
     * teaches the word, and a reader who knows the words is looking for exactly these.
     */
    controls: 'Theme Controls',
    controlsHint: 'Generate a palette from one colour.',
    seed: 'Source colour',
    hue: 'Hue',
    chroma: 'Chroma',
    tone: 'Tone',
    appearance: 'Appearance',
    light: 'Light',
    auto: 'Auto',
    presets: 'Presets',
    reset: 'Reset to default',
    copy: 'Copy CSS',
    copied: 'Copied',
  },

  /** /collection — the list→detail archetype. */
  collection: {
    filterByStatus: 'Filter by status',
    filterPlaceholder: 'Filter by name or owner…',
    all: 'All',
  },

  /** /records/:tab — the data-grid archetype. */
  records: {
    views: 'Collection views',
    data: 'Data',
    catalog: 'Catalog',
    quotas: 'Quotas',
    searchPlaceholder: 'Name or owner…',
    exportQueued: 'Export queued',
    exportQueuedDetail: '{{ count }} records would become an async task. Nothing was written.',
    noMatches: 'No matches',
    noRecords: 'No records',
    clearFilters: 'Clear filters',
    /**
     * Empty-state titles for the Catalog and Quotas tabs.
     *
     * **ADDED, and a bug fix.** Neither panel had an empty state in v1: a catalog with no rows
     * rendered a blank band and a plan with no limits rendered a heading over nothing — both
     * indistinguishable from a panel still loading, which is the one thing they must not look
     * like. See the policy note on `copy.ownedUpdated`.
     */
    noCollections: 'No collections',
    noQuotas: 'No limits',
    /** EntityCard meta rows on the Catalog tab. */
    recordsCount: '{{ count }} records',
  },

  /** /workspace/:tab — the multi-tab archetype. */
  workspace: {
    views: 'Project views',
    viewMode: 'View mode',
    overview: 'Overview',
    files: 'Files',
    members: 'Members',
    activity: 'Activity',
    noFiles: 'No files',
    noMembers: 'No members',
    noActivity: 'No activity',
    newItem: 'New item',
    /** The "About this pattern" panel: an intro line plus one value per row. */
    patternIntro:
      'Each tab above is a subview of this one page, not a separate destination — top-level sections belong in the sidebar.',
    patternTabsValue: 'Stored in the URL (/workspace/:tab)',
    patternMemoryValue: 'Search and view mode kept per tab',
    patternToolbarValue: 'Search · view toggle · primary action, one row',
    /**
     * The segment-count row. ADDED by this migration, and the reason is a bug: v1 built this
     * value in the page as `` `${TABS.length} segments, one sliding indicator` `` — `TABS` is a
     * function, so `.length` is its ARITY, and the row read "0 segments" in every language. A
     * hardcoded English sentence with a number glued to its front could not have been translated
     * anyway; as a message with a placeholder it can.
     */
    patternTabsCount: '{{ count }} segments, one sliding indicator',
    emptySearch: 'Nothing here matches the current search.',
    /**
     * Per-tab search placeholders, one per collection tab, named for the tab.
     *
     * ADDED by this migration: v1 held these four sentences in a `placeholder()` map inside the
     * page, in English, so they were the only untranslated text on a fully translated toolbar. The
     * key is resolved through the TAB MODEL (`WorkspaceTab.search`), which is also why there are
     * three and not four — v1's Overview placeholder and its `'Search…'` fallback were both
     * unreachable, since the tab that would have used them has no search box.
     */
    searchFiles: 'Search files by name, kind or tag…',
    searchMembers: 'Search members by name or email…',
    searchActivity: 'Search activity…',
    /**
     * A member who has been invited and has not accepted. ADDED, for the same reason: v1 wrote
     * `<Badge variant="warning">Pending</Badge>` inline, beside a translated `common.accepted` in
     * the other branch of the same `Show`.
     */
    pending: 'Pending',
    aboutPattern: 'About this pattern',
    /** The "About this pattern" panel's own rows. */
    patternTabs: 'Tabs',
    patternTabState: 'Tab state',
    patternToolbar: 'Toolbar',
    patternMemory: 'Per-tab memory',
    member: 'Member',
    role: 'Role',
    when: 'When',
    state: 'State',
  },

  /** The avatar dropdown, including the language switcher. */
  profile: {
    openMenu: 'Open profile menu',
    administrator: 'Administrator',
    accountSettings: 'Account Settings',
    accountUnavailable: 'Unavailable here',
    helpSupport: 'Help & Support',
    fullScreen: 'Full Screen',
    exitFullScreen: 'Exit Full Screen',
    fullScreenUnavailable: 'Full screen unavailable',
    fullScreenRefused: 'The browser refused the request. Your F11 key does the same thing.',
    /** The switcher row. Its trailing text is the active locale's own label. */
    language: 'Language',
    logOut: 'Log out',
  },

  /** Tenant scope menu, left of the avatar. */
  tenant: {
    openMenu: 'Open tenant menu',
    settings: 'Settings',
    inviteMember: 'Invite a Member',
    manageTenant: 'Manage Tenant',
    createTenant: 'Create Tenant',
    switchTenant: 'Switch Tenant',
    copyId: 'Copy tenant ID',
    switched: 'Tenant switched',
    switchedDetail: 'You are now in {{ name }}.',
    copied: 'Copied',
    copiedDetail: 'Tenant ID {{ id }} copied to the clipboard.',
  },

  /**
   * The "New tenant" dialog (`components/layout/NewTenantDialog.tsx`).
   *
   * Its own section rather than more `tenant.*` keys: this is one FORM, and a form's copy
   * moves together — a label, its placeholder and its validation message are edited in the
   * same sitting. `tenant.*` is the MENU's vocabulary, which is read far more often and
   * changes for different reasons.
   */
  newTenant: {
    title: 'New Tenant',
    nameLabel: 'Tenant Name',
    namePlaceholder: 'tenant-name',
    nameRequired: 'Name is not allowed to be empty',
    envLabel: 'Environment Tag',
    envHint:
      'Differentiate between development, staging and production environments. Higher rate limits apply to tenants tagged Production.',
    envDevelopment: 'Development',
    envDevelopmentBlurb: 'Configuration changes freely. Anyone may experiment here.',
    envStaging: 'Staging',
    envStagingBlurb: 'A rehearsal of production, on production-shaped data.',
    envProduction: 'Production',
    envProductionBlurb: 'Real users depend on this. A mistake here is an incident.',
    create: 'Create',
    created: 'Tenant created',
    createdBody: 'You are now in {{ name }}.',
  },

  /** Header, and the notification popover inside it. */
  header: {
    notifications: 'Notifications',
    noNotifications: 'No notifications',
    deleteNotification: 'Delete notification',
    markAllRead: 'Mark all as read',
    /** The popover's own button, which is tighter than the page's. */
    markAllReadShort: 'Mark all read',
    /** The phone bar's overflow trigger — the accessible name for a `more_horiz` circle. */
    more: 'More options',
    /** The same button as `common.search`, while the field it revealed is open. */
    closeSearch: 'Close search',
    viewAllNotifications: 'View all notifications',
    searchPlaceholder: 'Search pages, settings and documents…',
  },

  /** The dashboard archetype. */
  home: {
    recentActivity: 'Recent activity',
    recentActivityHint: 'The last few things that happened',
    viewAllActivity: 'View all activity',
    exportCsv: 'Export as CSV',
    notificationSettings: 'Notification settings',
    clearActivity: 'Clear activity',
    status: 'Status',
    statusHint: 'All systems nominal',
    operational: 'Operational',
    usage: 'Usage',
    usageHint: 'This billing period',
    quickActions: 'Quick actions',
    /** Toast copy for the activity-card menu. */
    markedRead: 'Marked as read',
    markedReadDetail: 'All activity is now marked read.',
    exportStarted: 'Export started',
    exportStartedDetail: 'Your CSV will download shortly.',
    cleared: 'Cleared',
    clearedDetail: 'The activity feed is now empty.',
    percentUsed: '{{ percent }}% used',

    /** Stat cards. */
    totalItems: 'Total Items',
    active: 'Active',
    pending: 'Pending',
    members: 'Members',

    /** Status rows. "API" is the term in every locale and is not translated. */
    api: 'API',
    workers: 'Workers',
    storage: 'Storage',

    /** Usage rows. */
    requests: 'Requests',
    seats: 'Seats',

    activityOptions: 'Activity options',

    /** Quick-action descriptions — one line per archetype. */
    collectionHint: 'A filterable list with a detail view',
    workspaceHint: 'One page, several tabbed subviews',
    recordsHint: 'A paged data grid with its own toolbar',
    settingsHint: 'Preferences and integrations',
  },

  /** /notifications */
  notifications: {
    title: 'Notifications',
    searchPlaceholder: 'Search notifications…',
    subtitle: 'Everything that needed your attention',
    all: 'All',
    unread: 'Unread',
    emptyTitle: 'No notifications',
    allCaughtUp: 'All caught up!',
    emptyDescription: "You don't have any notifications yet.",
  },

  /** /search */
  search: {
    title: 'Search',
    placeholder: 'Search pages, settings and documents…',
    idleTitle: 'Search everything',
    idleDescription: 'Start typing to find pages, settings and documents across this tenant.',
    noResultsTitle: 'No results',
    noResultsDescription: 'Nothing matched "{{ query }}". Try a different term.',
    generalSettingsHint: 'Notifications, language and time zone',
    groupPages: 'Pages',
    groupSettings: 'Settings',
    groupDocuments: 'Documents',
  },

  /** /settings/:section */
  settings: {
    title: 'Settings',
    subtitle: 'Preferences for you and this tenant',
    general: 'General',
    appearance: 'Appearance',
    integrations: 'Integrations',
    members: 'Members',
    admin: 'Admin',
    about: 'About',

    notifications: 'Notifications',
    activity: 'Activity',
    activityHint: 'Notify me when a long-running job finishes',
    mentions: 'Mentions',
    mentionsHint: 'Notify me when an action needs my confirmation',
    errors: 'Errors',
    errorsHint: 'Notify me when something fails',

    regional: 'Regional',
    language: 'Language',
    languageHint: 'The language used across the interface',
    timezone: 'Time zone',
    timezoneHint: 'Used when rendering dates and times',
    timezoneAuto: 'Automatic',

    theme: 'Theme',
    layout: 'Layout',
    density: 'Density',
    densityHint: 'Row height for tables and lists',
    comfortable: 'Comfortable',
    compact: 'Compact',

    integrationsHint: 'Connect external services to this tenant',
    /* The two toasts the integrations card raises. v1 assembled these at the call site
       (`` `${item.name} is now connected.` ``) — an English sentence inside a translated UI,
       and the name goes in as an argument here so the word order stays the translator's. */
    integrationConnectedHint: '{{ name }} is now connected.',
    integrationDisconnectedHint: '{{ name }} has been disconnected.',
    membersHint: 'People with access to this tenant',

    adminHint: 'Tenant-wide settings. Changes here affect every member.',
    requireReview: 'Require review',
    requireReviewHint: 'Changes must be approved before they apply',
    auditLog: 'Audit log',
    auditLogHint: 'Record every action taken in this tenant',
    demoOnly: 'Demo only',
    demoOnlyHint: 'Wire this to your backend.',

    /**
     * Tenant Settings.
     *
     * The two group headings are the load-bearing part of this block: a settings
     * page that does not separate what belongs to the TENANT from what belongs to
     * the PERSON becomes a junk drawer, and the reader has no way to tell whether
     * flipping a switch affects only them or everyone.
     */
    groupTenant: 'Tenant',
    groupPersonal: 'You',
    /*
     * The narrow layout's own strings. All seven exist because a phone screen says
     * things a wide one does not have to:
     *
     *   · `back` is the bar's accessible name. `common.back` is "Back to Overview",
     *     which is a different claim — this one goes up one level, not home;
     *   · `peopleAccess` heads one card over what the rail keeps as two sections,
     *     because two cards of one row each read as a mistake;
     *   · the three `*Count` keys carry `{{ count }}` so a plural stays a
     *     translator's decision. They are only ever used for MORE than one — a list
     *     of one shows that one's own name, since "1 language" answers nothing.
     */
    back: 'Back',
    peopleAccess: 'People & access',
    localesCount: '{{ count }} languages',
    domainsCount: '{{ count }} domains',
    connectedCount: '{{ count }} connected',
    /* A row label, not a heading. "Allowed email domains" is the right name for a
       card with a paragraph under it and four characters too long for a 390px row
       beside its own value — measured clipping, not guessed. The platform's own
       settings rows are short for the same reason. */
    domainsShort: 'Email domains',
    /* The `preferences` section's own name, which used to borrow `notifications` —
       one of the two cards it holds. Harmless while the rail was the only thing
       reading it; wrong the moment a phone row for Time zone opened a screen titled
       "Notifications". A section is named after what it contains, all of it. */
    /*
     * The rail's second group. It was "You", which named the right thing for a
     * theme picker and the wrong one for a section a reader reaches from a console:
     * these are the settings that decide how the SYSTEM behaves for the person using
     * it. The test that sorts them is unchanged — tenant capability on one side, this
     * person's environment on the other.
     */
    groupSystem: 'System',
    /* The section that holds both ways in. The rail used to carry "Members" and
       "Access" as two items, each with one card under it. */
    signinMethods: 'Sign-in methods',
    /* Was written in English inline at its only call site, which put it outside the
       dictionary and outside `check-locales`. The narrow layout shows the same
       warning as a caption, so it now has two call sites and one home. */
    twoWaysIn: 'Two ways in at once',
    twoWaysInHint:
      'Directory sync manages membership, but an allowed domain still lets anyone at that domain join on their own. Remove the domains if the directory should be the only route.',
    tenantSubtitle: 'How this tenant identifies itself, who administers it, and what it allows.',

    // General
    identity: 'Tenant information',
    identityHint:
      'Fixed when the tenant was created. Region and identifier appear in API endpoints, so neither can change without breaking every caller.',
    tenantId: 'Tenant ID',
    region: 'Region',
    plan: 'Plan',
    isolation: 'Isolation',
    profile: 'Profile',
    friendlyName: 'Display name',
    friendlyNameHint: 'Shown in the tenant switcher and in email sent on your behalf.',
    logoUrl: 'Logo URL',
    logoUrlHint: 'Falls back to the built-in mark when empty.',
    supportEmail: 'Support email',
    supportEmailHint: 'Where members are told to write when something breaks.',
    supportUrl: 'Support URL',
    saveProfile: 'Save profile',
    savedProfile: 'Profile saved',
    savedProfileHint: 'The display name and support links have been updated.',

    environment: 'Environment',
    environmentHint:
      'Not a label. The tag decides which rate limits apply and which tenant it is safe to break.',
    envDevelopment: 'Development',
    envDevelopmentBlurb: 'Configuration changes freely. Anyone may experiment here.',
    envDevelopmentConsequence: 'Lower rate limits',
    envStaging: 'Staging',
    envStagingBlurb: 'A rehearsal of production, on production-shaped data.',
    envStagingConsequence: 'No paging',
    envProduction: 'Production',
    envProductionBlurb: 'Real users depend on this. A mistake here is an incident.',
    envProductionConsequence: 'Full rate limits · pages on-call',

    locales: 'Languages',
    localesHint: 'Which languages this tenant offers. Each member still picks their own.',
    defaultLocale: 'Default language',
    defaultLocaleHint: 'Used for a member who has expressed no preference, and in email.',
    supportedLocales: 'Offered languages',
    supportedLocalesHint: 'The default cannot be switched off — it is the fallback.',

    // Members
    tenantMembers: 'Administrators',
    tenantMembersHint:
      'People who configure this tenant. Not the same population as the users of what you build here: an administrator changes settings, an end user signs in to your application.',
    memberCol: 'Member',
    roleCol: 'Role',
    addedCol: 'Added',
    changeRole: 'Change role',
    removeMember: 'Remove from tenant',
    lastOwner: 'The last owner cannot be removed',
    lastOwnerHint: 'A tenant with no owner cannot be administered, and nobody can grant the role back.',
    invited: 'Invitation sent',
    invitedHint: 'They appear here as soon as they accept.',

    // Access
    access: 'Access',
    accessHint: 'How people get in, before roles decide what they may do.',
    allowedDomains: 'Allowed email domains',
    allowedDomainsHint:
      'Anyone with an address at these domains may join without an invitation, at the role you choose. A domain you do not control lets its owner in.',
    joinRole: 'Role on joining',
    addDomain: 'Add domain',
    sso: 'Single sign-on',
    ssoHint: 'Members authenticate with your identity provider instead of a password here.',
    ssoConnected: 'Connected to {{ provider }}',
    ssoDisconnected: 'Not configured',
    scim: 'Directory sync (SCIM)',
    scimHint: 'Members and groups are created and deactivated by your directory rather than by hand.',

    // Danger
    danger: 'Danger zone',
    exportTitle: 'Export and import',
    exportHint:
      'Configuration only. Member records export separately, so people and settings never travel in one file.',
    exportConfig: 'Export configuration',
    importConfig: 'Import',
    exportQueued: 'Export queued',
    exportQueuedHint: 'You will be notified when the file is ready.',
    importRefused: 'Import refused',
    importRefusedHint: 'An import replaces configuration wholesale, so it is blocked on a production tenant.',
    deleteTenant: 'Delete this tenant',
    deleteTenantHint:
      'Removes every member, credential and saved object. Anything already issued stops working immediately. There is no restore.',
    deleteTenantAction: 'Delete tenant',
    deleteTenantConfirm: 'Delete {{ name }}?',
    deleteTenantMessage: 'This cannot be undone, and support cannot recover it for you.',
    deleteTenantTyped: 'Type the tenant ID to confirm',
    /* What the confirmation lists as about to go. Three keys with a `{{ count }}` rather
       than v1's `` `${n} administrators` `` — three English nouns in the one dialog on this
       page whose wrong reading has no undo. They include their zeroes on purpose: "0
       scheduled exports" is part of what makes the decision safe. */
    deleteCountAdmins: '{{ count }} administrators',
    deleteCountIntegrations: '{{ count }} connected integrations',
    deleteCountExports: '{{ count }} scheduled exports',
    deleted: 'Tenant deleted',
    deletedHint: 'In a real console you would be signed out and returned to the tenant list.',

    // Save-model captions
    autosaved: 'Saved as you change it',
    explicitSave: 'Changes apply when you save',

    aboutBlurb:
      'A starting template for admin consoles: glass surfaces, an aurora backdrop, four themes with a full dark mode, and the shell pieces every dashboard needs.',
  },

  /**
   * Help & Support — the one page in this app whose content IS the deliverable.
   *
   * ── Why this prose is in the dictionary and the landing page's is not ────────
   *
   * `components/landing/content.ts` argues that marketing copy does not belong here:
   * paragraphs get rewritten as a unit, the structure follows the argument rather than the
   * layout, and a half-translated pitch reads worse than an untranslated one. All three
   * points invert for a help page. It is in-app chrome a signed-in reader reaches from the
   * profile menu, so it must follow their language like every other panel; its structure is
   * fixed by the page (six topics, three steps, five interactions, six questions); and a
   * reader who switched to Chinese and found the help page in English would reasonably read
   * that as the page being broken. `zh.json` therefore carries a complete `help` block.
   *
   * ── What a console built on this template changes ────────────────────────────
   *
   * These values and the arrays in `routes/help.tsx` — nothing else. The topic titles name
   * this template's own routes, and `faq1`…`faq6` answer questions about a mock backend; an
   * app with a real one rewords `faq1` and `faq4` and keeps the rest. Both are data edits.
   *
   * Answers are two or three sentences: long enough to be a real answer, short enough that
   * a collapsed accordion is not hiding an essay. If one needs more, it needs its own page.
   */
  help: {
    title: 'How can we help?',
    subtitle:
      'A short tour of the console — where things live, what the controls already understand, and answers to the questions that come up first.',
    searchPlaceholder: 'Search help — themes, language, lists, keyboard…',
    searchLabel: 'Search the help page',
    /** Announced to a screen reader after each keystroke; sighted readers see the sections. */
    searchStatus: '{{ count }} of {{ total }} topics and answers match',
    noResultsTitle: 'Nothing matches that',
    noResultsDescription:
      'No topic, step or answer mentions “{{ query }}”. Try a single shorter word, or clear the field to see everything.',

    toursTitle: 'Find your way around',
    toursHint: 'Six places and what each is for. Every card opens the real page.',

    overviewTitle: 'Overview',
    overviewBody:
      'Aggregate figures first, then a split of recent activity and system status. Every number is a total the server computed — not a count of the rows that happen to be on screen.',
    collectionTitle: 'Collection',
    collectionBody:
      'A filterable list beside the entry you picked. Below the tablet width it becomes one screen at a time, with a back control instead of two panes.',
    workspaceTitle: 'Workspace',
    workspaceBody:
      'Tabs that each own their filters and their own request. The tab lives in the URL, so a link reopens exactly the view you were reading.',
    recordsTitle: 'Records',
    recordsBody:
      'A data grid: sort, filter, page. On a phone the row actions collapse into one menu and the controls you rarely touch are hidden rather than shrunk.',
    searchTitle: 'Search',
    searchBody:
      'Every page and every setting by name, plus the document corpus, grouped by where the match came from. It is what the field in the header opens.',
    settingsTitle: 'Settings',
    settingsBody:
      'Profile, people, appearance, language and regional formats. Toggles and selects apply the moment you touch them; the forms that need validation have their own Save.',

    startTitle: 'Your first five minutes',
    startHint: 'Three things to set once. None of them needs a backend.',
    step1Title: 'Pick a look',
    step1Body:
      'The avatar menu, top right, holds four themes — the dark one flips every surface in the app, not just the background. Your choice is read before the first paint, so the console never flashes light on its way to dark.',
    step1Link: 'Open appearance',
    step2Title: 'Choose your language',
    step2Body:
      'The same menu switches language, and so does the regional panel in Settings — one setting, two doors onto it. English is compiled in and every other locale is fetched and merged key by key, so a partial translation still renders a complete page.',
    step2Link: 'Open regional',
    step3Title: 'Learn the three chrome controls',
    step3Body:
      'The search field reaches any page or setting by name. The bell collects what changed while you were elsewhere. The sidebar collapses to icons on a desktop and becomes a drawer on a phone — the frame never shifts between pages.',
    step3Link: 'Open notifications',

    keysTitle: 'Keyboard and touch',
    keysHint: 'What the shell already understands, with nothing to configure.',
    keyEscape: 'Escape',
    keyEscapeBody:
      'Closes whatever is on top — a menu, a dialog, a sheet — and only that one. Two overlays close one at a time, in the order you opened them.',
    keyArrows: 'Up / Down, Enter',
    keyArrowsBody:
      'Walks an open menu and commits the highlighted row. Home and End jump to the ends of the list.',
    keyType: 'Any letter',
    keyTypeBody: 'In an open menu, jumps to the next row whose label starts with it.',
    keyTab: 'Tab / Shift-Tab',
    keyTabBody:
      'Moves the focus ring. Every control here draws one — if you cannot see where you are, that is a bug worth reporting.',
    keyTouch: 'On a phone',
    keyTouchBody:
      'A first-level choice opens as a sheet from the bottom of the screen rather than as a dropdown, and every target is at least 44px even where the control is drawn smaller.',

    faqTitle: 'Frequently asked',
    faqHint: 'Answers stay closed so the page can be scanned. Searching opens the ones that match.',
    faq1: 'Where does the data on these pages come from?',
    faq1Body:
      'A mock service worker inside the page answers every request from JSON fixtures, so the console runs with no backend at all. Nothing you do here leaves your browser, and a reload puts every list back the way it started.',
    faq2: 'A list kept its rows while it was reloading. Was that a glitch?',
    faq2Body:
      'No — it is deliberate. A list that already has an answer keeps showing it while the next one is in flight and only reports that something is pending. Blanking the rows would lose your place in order to announce work you did not ask about.',
    faq3: 'Are my language and theme remembered?',
    faq3Body:
      'Yes, in this browser. Both are applied before the first paint rather than after the app boots, which is why there is no flash of the wrong theme. Clearing site data resets them to the defaults.',
    faq4: 'Why do some actions say nothing was written?',
    faq4Body:
      'Because nothing was. An action that would need a backend shows you exactly what it would have sent and says so, rather than pretending to succeed. Point the same screens at a real endpoint and they write for real.',
    faq5: 'Does this work on a phone?',
    faq5Body:
      'It is built at 393px first and widened from there. Nothing scrolls sideways, no target is under 44px, and a control that would not fit a thumb changes shape instead of shrinking.',
    faq6: 'Something looks wrong. What is useful to report?',
    faq6Body:
      'The page address, which theme you were in, and how wide the window was — plus what you expected instead. A screenshot rarely settles a layout question on its own; the same page in the other theme usually does.',

    contactTitle: 'Still stuck?',
    contactBody:
      'Support routing is not wired up in this template. The button opens a blank draft to a placeholder address — point it at your own queue, or replace it with whatever you already use.',
    contactAction: 'Email support',
    contactSecondary: 'Take the tour',
    contactNote: 'Not connected',
  },

  /**
   * `/inbox` — the ADAPTIVE tab archetype.
   *
   * The page exists to demonstrate `SegmentedTabs`' `adaptive` mode under load, so its tab set is
   * chosen to stress it: FIVE segments where `/workspace` has four, and one label
   * ("Awaiting my approval") deliberately long enough that no equal-width or content-width row
   * could hold the set on a phone. The labels are a plausible inbox rather than `Tab One`…`Tab
   * Five`, because a control that collapses labels has to be judged on real words — "Mentions" and
   * "Archived" collapse to a glyph the reader can guess, and the long one is the case that decides
   * whether the mode works.
   */
  inbox: {
    subtitle: 'Five segments, one of them long — the case the adaptive tab row exists for.',
    searchPlaceholder: 'Search these sections…',
    noMatches: 'Nothing here matches “{{ query }}”.',

    unread: 'Unread',
    unreadBody:
      'Everything that has arrived since you last cleared this view. The count on the sidebar entry is this tab.',
    mentions: 'Mentions',
    mentionsBody: 'Threads where someone named you directly, whether or not the item is assigned to you.',
    assigned: 'Assigned to me',
    assignedBody: 'Work that has your name on it. A longer label than the two above, and the first one to collapse.',
    approval: 'Awaiting my approval',
    approvalBody:
      'The long label, and the reason this page exists: twenty characters that no equal-width row can hold on a phone without cutting the word.',
    archived: 'Archived',
    archivedBody: 'Closed, muted or handled. Kept so a decision can be re-read, not so it can be re-done.',

    /** Heading over the five section cards that give this page something to scroll. */
    allSections: 'Every section at a glance',
    /* The phone bar's actions. Three of them, so the group overflows — see the route. */
    compose: 'New message',
    markAllRead: 'Mark all as read',
    filter: 'Filter',
    select: 'Select messages',
    simulated: 'Simulated — this inbox has no mock endpoint behind it.',
    patternTitle: 'About this tab row',
    patternBody:
      'The row above is one control at both widths. On a wide screen every segment shows its name and the pill sizes itself to the selected one. Below the fit, the unselected segments collapse to their glyph and only the selected name stays — tap a glyph and the pill slides onto it and grows to hold its name.',
    patternMode: 'Mode',
    patternModeValue: 'adaptive — opted in per page, not a default',
    patternWork: 'Per click',
    patternWorkValue: 'a radio check and one style recalc; no JavaScript',
    patternMeasure: 'Measured once',
    patternMeasureValue: 'on mount and on resize, never on a selection',
    patternCount: 'Segments',
    patternCountValue: '{{ count }}, against four on /workspace',
  },

  /**
   * The two-column archetype and the three forms its second column takes. `/cards` is the only
   * page that reads this section.
   *
   * **The SECTION NAME is a leftover, and renaming it is not free.** There were two pages on this
   * archetype once — a settled one at `/columns` and a copy at `/cards` that was allowed to keep
   * changing — and they deliberately shared one dictionary section so a wording fix landed on
   * both. The settled one has been removed and its keys did not go with it, because every one of
   * them was in use on the surviving page. So the section keeps the older page's name while the
   * route is gone: a rename would be ~40 keys across two languages, every call site in one file,
   * and no reader would be better off. Rename it the day this page needs strings of its own.
   *
   * The prose here IS the example's content: the article explains the pattern the page is
   * demonstrating, so a reader who resizes the window can read what they are watching happen. That
   * is worth the translation cost — eight paragraphs of lorem would be eight paragraphs nobody can
   * check the layout against, and a reading measure only means something over real sentences.
   */
  columns: {
    subtitle: 'One long thing, one companion, and the three shapes the companion takes.',

    /* ── The article card ─────────────────────────────────────────────────── */
    articleTitle: 'Two columns, three answers',
    /** One line, three facts, ONE message — never three spans glued with a separator. */
    /* `articleMeta` is gone with the card's subtitle — one line per header, on both cards. */
    clearContent: 'Clear the article',
    resetContent: 'Restore the article',
    /* Where the article's scroller opens. Two rows rather than one flipping label, so each says
       which state it puts the reader in — see the menu in `routes/cards.tsx`. (These two arrived
       after the section was already shared with a second page, which is why they were once marked
       as belonging to one of them.) */
    startTop: 'Open at the top',
    startBottom: 'Open at the bottom',
    clearedTitle: 'The article has been cleared',
    clearedBody:
      'Which is the other half of the question the companion\u2019s Empty tab asks: a two-column layout has to look deliberate when EITHER column has nothing in it. Restore the article from the same menu — and reload first if you like, because this state is remembered.',
    lead:
      'A second column is easy to draw and hard to keep. It fits the window it was designed in, and then somebody opens the app on a laptop with the rail expanded, or turns a tablet, or drags the window to half the screen — and the layout has to answer for space it does not have. There are only three honest answers, and this page is all three.',
    body1:
      'The first answer is to keep it. Above 1280px the companion is a 448px card in the row, and the article takes what is left; both cards are the same height because the row stretches them, so the two surfaces end on one line however long the prose runs.',
    body2:
      'The second is to let it give way. At 1024px the shell\u2019s navigation rail comes back into the flow and takes 88px with it, so something has to shrink. It should not be the article: a reading column that drops below about 60 characters per line stops being comfortable, and the reader came for the article. So the companion narrows to 320px and keeps every one of its controls, because a panel that hides its tabs to save width has stopped being a panel.',
    body3:
      'The third is to stop pretending. Below 1024px there is no width for two columns at once, and the layout that insists on them produces two cramped ones. The companion leaves the row and becomes a panel that slides in over the article from the trailing edge, revealed by a control in the article\u2019s own header. Nothing about it is a phone concession — it is the same panel a 900px window gets.',
    body4:
      'On a phone that third form is the whole screen, which is why there is no fourth. 448px capped by a 393px viewport is a full-width sheet, so the panel that a narrow desktop shows beside the page is the panel a phone shows instead of it. One element, three presentations, and the phone is not a special case of any of them.',
    body5:
      'What makes this cheap to maintain is that the panel is ONE element. The tempting alternative is two — a card in the row and an overlay elsewhere, each with its own copy of the content — and it is wrong twice: a screen reader hears every heading in it twice, and the two copies drift the first time somebody edits one of them. The class list here reads as the overlay first, because that is the base, with the row form declared from the breakpoint up.',
    body6:
      'The open state is a checkbox, not a signal. Opening a panel is a pixel that changes on a click, and this project keeps those in CSS: nothing re-renders, both directions animate, and the trigger can live anywhere in the document because a label reaches its input by id. That last property is why the phone works at all — below 768px the tools move into the shell\u2019s toolbar, and the toolbar is not part of this page.',
    body7:
      'The cost is a keyboard one and it is stated where it is paid: a label is not focusable, so the panel has exactly one focus stop, the checkbox itself. It is screen-reader-only rather than hidden for that reason, and the ring is drawn on the control beside it. A panel that grew a form would have earned a button and a signal instead.',
    body8:
      'Copy this page for an article with an outline, a record with its audit trail, a diff with its comments. What you are copying is not the two columns — it is the decision about what happens to the second one, made once, in one element, at three widths.',

    /* ── The card header's tools ──────────────────────────────────────────── */
    openPanel: 'Show the companion',
    /** The in-flow forms' close control — it gives the column's width back to the article. */
    closeColumn: 'Close the companion column',
    closePanel: 'Hide the companion',
    save: 'Save for later',
    more: 'More actions',
    copyLink: 'Copy link',
    print: 'Print',
    report: 'Report an issue',

    /* ── The companion ───────────────────────────────────────────────────── */
    panelTitle: 'Companion',
    /** Which of the three forms is on screen. Three spans, one per band — see the page. */
    formExpanded: 'Expanded · 448px in the row',
    formSide: 'Side · 320px in the row',
    formPanel: 'Slide-over · 448px over the page',
    /** Below `md` the same element fills the viewport, so 448px is no longer the honest number. */
    formScreen: 'Pushed screen · full width',
    tabLong: 'Long',
    tabShort: 'Short',
    tabEmpty: 'Empty',
    panelLong1:
      'A companion holding a lot: eight paragraphs, a tab row above them, and \u2014 in the row \u2014 a card as tall as the article beside it. This is the state a split layout is usually designed in, and the least interesting of the three.',
    panelLong2:
      'Scrolling is the document\u2019s job at both in-flow widths — the two cards grow and the page scrolls once, so the columns cannot get out of step. As a slide-over the panel scrolls itself, because a fixed overlay cannot be as tall as a document.',
    panelLong3:
      'At 320px the tab row collapses the two tabs you are not on to their glyphs and keeps the name of the one you are, which is the template\u2019s default and the reason this row needs no width branch of its own.',
    panelLong4:
      'Below 1024px this stops being a card and becomes a pushed screen: the border, the shadow, the radius and the glass all go, the way back moves to the top-left, and the title sits beside it. It is the shape /settings uses for a section it pushes, and it is the reason nothing here needs a second heading — the bar names the screen once.',
    panelLong5:
      'Between 768px and 1024px that screen is a 448px sheet over a page you can still see, so its control is right_panel_close: it closes a panel rather than going back anywhere. Below 768px the same element fills the viewport and the control becomes iOS\u2019s back chevron, because there the panel IS the screen and back is what it means.',
    panelLong6:
      'This is long enough to scroll on purpose. A companion that fits on screen at every width proves nothing about the two behaviours that matter: in the row the card grows and the DOCUMENT scrolls, so both columns move together; as a slide-over the panel scrolls itself, because a fixed overlay cannot be as tall as a document.',
    panelLong7:
      'Read the middle card\u2019s tools while you resize. Below 1024px they gain the panel\u2019s toggle, whose glyph follows the state — left_panel_open while the companion is away, right_panel_close while it is here — and below 768px all of them leave for the shell\u2019s toolbar, including that one, because a phone screen has one row of chrome and the page\u2019s tools live in it.',
    panelLong8:
      'None of this costs a re-render. The state is a checkbox, every pixel that follows from it is a CSS variant, and the only JavaScript on this page is the tab you are reading — which is a signal precisely because it is not a pixel: it selects content, and content is the framework\u2019s job.',
    panelShort: 'A companion holding a little. The card stays as tall as the article, so the surface does not shrink to its content and the row keeps one bottom edge — which is what makes the empty state beside it look deliberate rather than broken.',
    emptyTitle: 'Nothing to show here',
    emptyBody:
      'The state a two-column layout is most often wrong in: an empty companion beside a full article. The card keeps its height and centres the message, so the row still reads as two columns rather than as one column with a hole beside it.',
  },

  /** 404 */
  notFound: {
    header: 'Not found',
    title: "This page doesn't exist",
    description: 'The link may be outdated, or the page may have been moved.',
    back: 'Back to Overview',
  },

};
