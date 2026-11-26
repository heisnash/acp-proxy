/**
 * The stream query protocol — the wire contract shared by the client and the mock.
 *
 * ── The one file carried across from v1 UNCHANGED, and why ────────────────────
 *
 * Everything else in `src/` was rewritten for Solid 2. This was not, because there is
 * nothing here to rewrite: it declares types and one string constant, emits no runtime
 * code beyond that constant, and names no framework API. Rewriting it could only change
 * the CONTRACT — and the other half of that contract is `public/mock/<lang>/<module>/*.json`,
 * which ships as data and is not compiled against anything. A field renamed here to read
 * better is a fixture that silently stops matching, with a green build and an empty panel.
 *
 * So: treat it as the interface definition it is. Change it only alongside the fixtures.
 *
 * This is a hand-written TypeScript rendering of a Connect/gRPC service. There is
 * deliberately NO `.proto` file and no codegen in this repo: the template has no
 * backend, so a generated client would have nothing to talk to, and a build step
 * nobody can run is worse than a contract nobody can drift from. This module IS the
 * contract — the mock server in `src/mocks/` and the client in `streamClient.ts`
 * both import it, so a change that breaks one fails to compile in the other.
 *
 * When a real backend arrives, replace this file with generated types and delete
 * `src/mocks/`. Nothing else should need to change: pages talk to
 * `createStreamQuery`, which talks to `streamClient`, which speaks the Connect
 * unary-over-POST shape a Connect server already answers.
 *
 * ── Field numbers are kept in the comments on purpose ─────────────────────────
 *
 * They are the only part of a proto message that a JSON rendering loses, and they
 * are the part you cannot change later without breaking every deployed client. If
 * this ever becomes a real `.proto`, the numbering has to match, so it is recorded
 * where the fields are.
 */

/**
 * Which way to read from the cursor.
 *
 * The pair (direction, pageToken) covers all four navigation moves, which is why
 * there is no separate "first page" or "last page" request:
 *
 *   | direction  | pageToken | meaning     |
 *   | ---------- | --------- | ----------- |
 *   | `NEXT`     | absent    | FIRST page  |
 *   | `NEXT`     | present   | page after  |
 *   | `PREVIOUS` | absent    | LAST page   |
 *   | `PREVIOUS` | present   | page before |
 *
 * The two absent-token rows are the useful part: "read forwards from nothing" is
 * the beginning of the stream and "read backwards from nothing" is its end, so a
 * jump to either edge needs no page arithmetic and no total. A protocol that only
 * defined the two present-token rows would make "last page" unreachable without
 * counting, which is exactly the thing a cursor stream cannot do cheaply.
 */
export type PageDirection = 'NEXT' | 'PREVIOUS';

/**
 * Comparison operators for `Filter`.
 *
 * The proto declares `repeated Filter filter = 9` but never defines `Filter`, so
 * this shape is a decision rather than a translation — flagged here because the
 * next person to see the real proto will need to reconcile them. The set is the
 * minimum that covers the controls this UI actually ships: exact match for a
 * select, `contains` for a search box, the four inequalities for a numeric range,
 * and `in` for a multi-select.
 */
export type FilterOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'prefix' | 'in';

/**
 * One structured predicate.
 *
 * `value` is a string even for numeric comparisons — the same choice the `query`
 * map below forces, and made consistently here so a filter can be round-tripped
 * through a URL without a schema. The server coerces: see `compare` in
 * `mocks/engine.ts`, which parses both sides as numbers when both parse, and
 * compares as strings otherwise. `in` takes a comma-separated list.
 */
export interface Filter {
  field: string;
  op: FilterOp;
  value: string;
}

/**
 * StreamQueryRequest — the one request shape every collection in this app is read
 * through.
 *
 * Every field is optional on the wire, and an omitted field means "no opinion"
 * rather than a zero: `limit: 0` would be a request for no rows, which nothing
 * wants, so the server substitutes `DEFAULT_LIMIT`. This mirrors proto3, where an
 * unset scalar is indistinguishable from its zero value — encoding "no opinion" as
 * absence rather than as `0` is what keeps the two readings apart.
 */
export interface StreamQueryRequest {
  /** Rows per page. `limit = 1` in the proto. Server default: `DEFAULT_LIMIT`. */
  limit?: number;
  /**
   * Fields to return, e.g. `['name', 'age', 'created_at']`. Empty or absent
   * returns every field. `select = 2`.
   *
   * The UI uses this to stop shipping columns it does not draw. It is a projection,
   * NOT authorisation: a field left out here is still readable by asking for it, so
   * never rely on it to hide something.
   */
  select?: string[];
  /**
   * Sort keys, most significant first. A leading `-` means DESCENDING:
   * `['-age', 'name']` is age descending, then name ascending. `sort = 3`.
   *
   * ── A contradiction in the source proto, resolved ──────────────────────────
   *
   * The proto's comment says both "`[-time]` means time descending" and "`-time`
   * means time ascending" of the same token, one sentence apart. Only the first
   * reading is consistent with its own `['-age', 'name']` example, and it is the
   * convention Django, JSON:API and Stripe all use, so `-` is DESCENDING here.
   * Worth re-checking against the real proto before wiring a live backend: if the
   * second reading was the intended one, every sorted column in the app is
   * backwards, and it looks like plausible data rather than a bug.
   *
   * Absent means the server's default, which is the newest first — see
   * `DEFAULT_SORT` in `mocks/engine.ts`.
   */
  sort?: string[];
  /** Inclusive lower bound on the row's time field, RFC 3339. `start = 4`. */
  start?: string;
  /** Exclusive upper bound on the row's time field, RFC 3339. `end = 5`. */
  end?: string;
  /**
   * Equality filters, `field -> value`. `query = 6`.
   *
   * This is the map that survives a round trip through a URL, which is what it is
   * for: `?query[level]=DEBUG`. An EMPTY STRING means "no constraint", not "match
   * the empty string" — every select in this UI uses `''` for its "Any" option, and
   * treating that as a real predicate makes the Any option filter everything out.
   *
   * Use `filter` instead when you need an operator.
   */
  query?: Record<string, string>;
  /** Which way to read from `pageToken`. `direction = 7`. Defaults to `NEXT`. */
  direction?: PageDirection;
  /** Opaque cursor from a previous response. `page_token = 8`. */
  pageToken?: string;
  /** Structured predicates, AND-ed together and with `query`. `filter = 9`. */
  filter?: Filter[];
}

/**
 * StreamQueryResponse.
 *
 * `total` counts everything the filters matched, not the rows in this page — it is
 * what the toolbar's count chip and the pager's range are computed from, and a
 * count of the rows in hand would read 10 for a collection of 142,517.
 */
export interface StreamQueryResponse<T = unknown> {
  /** Rows matching the filters, before paging. `total = 1`. */
  total: number;
  /** Data-plane facts the client cannot compute. Absent on control-plane reads. */
  meta?: QueryMeta;
  /** This page. `data = 2`. */
  data: T[];
  /**
   * Cursor for this page, to be sent back with a `direction`. `page_token = 3`.
   *
   * ONE token, not a `nextToken`/`prevToken` pair — that is what the proto
   * declares, so the token has to carry both edges of the page it describes. See
   * `encodePageToken`.
   *
   * Empty string when the page is empty, since there is no page to step off.
   */
  pageToken: string;
}

/**
 * Server-side facts about a query that the client cannot compute.
 *
 * Present only on DATA-PLANE responses (Iceberg/Trino). A control-plane read from Postgres
 * has no snapshot and no row-level policy, so it omits this entirely rather than sending
 * zeroes that a panel would then render as "0 rows filtered".
 *
 * ── Why these have to come from the server ────────────────────────────────────
 *
 * `docs/02-interaction-design.md` §3.2 requires a policy-effect panel reading
 * "142,517 stored → ~18,400 delivered to this principal", and §15.2 requires the cursor to
 * expose its sort key, tenant, policy version, query hash and snapshot time on hover.
 *
 * None of that is derivable in the browser. `rowsStored` is the count BEFORE the row-level
 * predicate — a number the client is by definition not allowed to see rows for. Computing
 * it client-side would mean shipping the unfiltered set, which is the exact anti-pattern
 * §3.2 rejects.
 */
export interface QueryMeta {
  /** Rows matching the filters BEFORE the row-level policy. */
  rowsStored: number;
  /** Rows this principal may actually receive. `total` is this number. */
  rowsDelivered: number;
  /** The row-level predicate in force, shown verbatim. */
  predicate?: string;
  /** Which engines enforce it — `PostgreSQL: POLICY …`, `Trino: row filter on …`. */
  enforcedBy?: string[];
  /** Iceberg snapshot the result was read at. The result's time anchor. */
  snapshotId?: string;
  /** Snapshot timestamp, RFC 3339. */
  snapshotAt?: string;
  /** Query fingerprint, for reconciling against server logs. */
  queryHash?: string;
  /**
   * When this cursor stops being resolvable, RFC 3339.
   *
   * A keyset cursor over a table with expiring snapshots does not stay valid forever —
   * `docs/02-interaction-design.md` §15.2 lists it among what the cursor must expose on
   * hover, and a reader who leaves a tab open overnight needs to know the Next button will
   * fail rather than silently return the first page.
   */
  expiresAt?: string;
  /**
   * Server-side duration in ms.
   *
   * Reported rather than timed in the browser: a client-side stopwatch measures the
   * network and the worker as well, so it cannot tell a slow query from a slow link — and
   * on the data plane that is the distinction a reader needs.
   */
  elapsedMs?: number;
  /**
   * `total` is an ESTIMATE rather than a counted number.
   *
   * ── Why the protocol has to carry this ────────────────────────────────────────
   *
   * A cursor removes the full scan from PAGING — that is the whole reason the token is a keyset
   * and there is no offset. It does not remove it from COUNTING. `total` means "rows matching
   * the filters, before paging", and answered exactly over a large table that is a
   * `COUNT(*)` — the same full scan, arriving through a different door, on every page turn.
   *
   * A real engine answers it from statistics instead: Iceberg keeps per-manifest row counts,
   * Postgres has `reltuples`, ClickHouse has an index-granule estimate. Those are approximate,
   * and drift after writes. So the server says which kind of number it gave, and the UI renders
   * `≈` when it is the approximate kind.
   *
   * Absent means EXACT, which is right for the common case — a control-plane list of twelve
   * policies is counted, not estimated, and marking those approximate would teach a reader to
   * distrust a number that is perfectly good.
   *
   * Before this it was a per-page hard-coded `≈` on one panel of `/explore`, so the grid's own
   * count chip beside it claimed exactness for the same number. One fact, two renderings, one of
   * them wrong — and no way for a page to be right without knowing which plane it was reading.
   */
  totalIsEstimate?: boolean;
  /**
   * Which version of the collection's column set answered this query.
   *
   * Only the data plane fills it, for the same reason it is the only plane that fills
   * `snapshotId`: a control-plane list has no schema evolution worth naming. A client caches
   * `Describe` per collection, and this is how it learns its cached copy is stale without
   * asking — see `CollectionSchema.schemaId`.
   */
  schemaId?: string;
}

/* ───────────────────────── The column set, as the server describes it ───────────────────────── */

/**
 * What a column MEANS, which decides its renderer, its alignment and its filter control.
 *
 * Deliberately closed, and deliberately NOT the physical type: `numeric(12,2)` tells you how
 * many bytes, `currency` tells you to right-align it, put a symbol in front and offer a range
 * filter. Superset's `verbose_name` + `groupby`, Metabase's `semantic_type` and ProTable's
 * `valueType` are three independent arrivals at the same distinction, which is the evidence
 * that it is the useful one — `docs/16-fixture-layout.md` §1.2 collects the citations.
 *
 * A value the client does not recognise renders as `text` AND warns. Silence is what turned a
 * percentage column into `0.0764` and looked like bad data rather than a protocol mismatch;
 * `docs/16` §3.3 lists the two Trino cases that taught this repo the same lesson twice.
 */
export type SemanticType =
  | 'text' | 'id' | 'enum' | 'count' | 'quantity' | 'currency' | 'percent'
  | 'time' | 'duration' | 'boolean' | 'json' | 'table_ref' | 'user_ref' | 'phone' | 'geo';

/** How to FORMAT the value. Closed; an unknown value renders as `text` and warns. */
export type ColumnFormat =
  | 'text' | 'id' | 'integer' | 'decimal' | 'percent' | 'currency' | 'bytes'
  | 'duration' | 'date' | 'datetime' | 'relative' | 'boolean' | 'json';

/**
 * Where a column's NAME comes from, and therefore where its LABEL comes from.
 *
 * This one field decides the whole i18n question for a server-driven grid:
 *
 *   · `platform` — the product defined this column. Its label is a dictionary entry, and the
 *     descriptor carries NO `displayName`.
 *   · `user` — somebody modelled this column in this console. Its label is that row's own
 *     content, so it arrives as prose in the language of the request.
 *
 * Explicit rather than inferred from "does it have a `displayName`", because inference makes a
 * platform column that acquired a stray `displayName` silently fall back to English — visible
 * only to a reader in another language. As a field it is one assertion in a gate.
 * `docs/16` §2.2 has the full argument; `docs/15` §1.3.1 is the correction it forced.
 */
export type ColumnOrigin = 'platform' | 'user';

/** Where the column appears by default. `detail` means the drawer but not the grid. */
export type ColumnVisibility = 'grid' | 'detail' | 'hidden';

/** What the policy layer did to this column FOR THIS PRINCIPAL. Computed per request. */
export type ColumnTreatment = 'plain' | 'masked' | 'redacted' | 'null';

/**
 * One column, as the server describes it.
 *
 * The four things in here that a front end must stop hard-coding are `visibility`, `order`,
 * `sortable` and `filterable`: the first two were duplicated across a column array and a
 * detail-drawer list that drifted, and the last two are properties of the STORE — a field
 * inside a JSONB extension bag has no index, so ordering by it really does re-read the table.
 * `docs/16` §1.3 collects the four products that all treat these as data.
 *
 * A masked column IS present here, carrying `treatment`. Omitting it would make the grid
 * silently narrower with no explanation, and this product has no "you may not know this column
 * exists" tier — `/governance` shows every classified column to everyone. Same sentence as
 * `select`: a projection is not an authorisation boundary.
 */
export interface ColumnDescriptor {
  /** The wire name. An identifier: never translated, in any language's fixture. */
  name: string;
  /** Iceberg's field id — survives a rename, which is why renames are not breaking. */
  fieldId?: number;
  origin: ColumnOrigin;
  /** The physical/DDL type, verbatim. An artefact, so it is the same in every locale. */
  type: string;
  semantic: SemanticType;
  format?: ColumnFormat;
  /**
   * A unit CODE (`rows`, `hours`, `ms`, `km`, `CNY`), never a unit word.
   *
   * The word lives in the dictionary, because `docs/15` §2.3 is exactly this case: a number
   * and its unit in one string reaches neither a chart nor a translator.
   */
  unit?: string;
  nullable?: boolean;
  classification?: string;
  /** Filled per request from the caller's clearances. Absent means `plain`. */
  treatment?: ColumnTreatment;
  visibility?: ColumnVisibility;
  /** The server's SUGGESTED first-screen position and width in px. A user's own is a view. */
  order?: number;
  width?: number;
  sortable?: boolean;
  filterable?: boolean;
  groupable?: boolean;
  /** True when the column lives in an extension bag rather than in its own column. */
  extension?: boolean;
  /** For a derived column, the expression it comes from. Documentation, not executable. */
  derivedFrom?: string;
  /** Wire values, in display order. Their LABELS are dictionary entries for a platform column. */
  enumValues?: string[];
  /** `origin: 'user'` ONLY — prose in the language of the request. */
  displayName?: string;
  /** `origin: 'user'` ONLY — prose in the language of the request. */
  description?: string;
}

/**
 * A collection's column set — the answer to `Describe`.
 *
 * `defaultSort` and `searchFields` live here rather than in a second settings document
 * because both are properties OF the column set: a default sort must name a sortable column,
 * and two files could not keep that true. `docs/16` §3.5 walks the five things a
 * `settings.json` was supposed to hold and finds four of them already had homes.
 */
export interface CollectionSchema {
  collection: string;
  /** Bumped when the column set changes. Compare against `QueryMeta.schemaId`. */
  schemaId?: string;
  /** The physical table, when there is one. An identifier. */
  table?: string;
  /** The columns forming the row key, for readers that need to say what a row IS. */
  rowKey?: string[];
  /** Applied when the request has no `sort`. Must name `sortable` columns. */
  defaultSort?: string[];
  /** What `@search` scans. Narrowed per request to the columns this principal may read. */
  searchFields?: string[];
  columns: ColumnDescriptor[];
  /**
   * Keys a row carries that are deliberately NOT columns, each with a reason.
   *
   * Required rather than decorative: without it, "the grid silently dropped a column" and
   * "this column is intentionally not displayed" are the same observation. A gate asserts
   * that `columns ∪ unmapped` is exactly the row's key set, in both directions.
   */
  unmapped?: { name: string; reason: string }[];
}

/**
 * One column's profile — what makes a filter builder usable instead of a guess.
 *
 * Three shapes of honesty are load-bearing here. `min`/`max` are STRINGS because a JSON
 * number holds neither a `timestamptz` nor a `numeric(38,9)`, and because `Filter.value` is
 * already a string for the same reason. `nullFraction` rather than a count, because a count is
 * stale by the next insert while a ratio is not. And `distinctIsEstimate` is required, because
 * Iceberg's NDV is a sketch — the toolbar already says `≈` about `total`, and a distinct count
 * has no more right to look exact than that does.
 */
export interface ColumnProfile {
  name: string;
  nullFraction?: number;
  distinctCount?: number;
  distinctIsEstimate?: boolean;
  min?: string;
  max?: string;
  topValues?: { value: string; count: number }[];
  /**
   * Why there is no profile for this column, when there is none.
   *
   * `'masked'` is a SECURITY decision rather than tidiness. A profile endpoint over a masked
   * column is the shortest possible oracle: `topValues` would hand out the ten most common
   * plaintext values in one request, where the server-side search over the same column at
   * least made an attacker guess four digits at a time. Saying `unavailable` explicitly lets
   * the filter builder explain itself instead of showing an empty list that reads as
   * "this column is empty".
   */
  unavailable?: 'masked' | 'unsupported' | 'not_computed';
}

/** A collection's profile document — the answer to `Profile`. */
export interface CollectionProfile {
  collection: string;
  /** When the profile was computed, RFC 3339. A profile with no age is a number nobody can date. */
  computedAt?: string;
  rowCount?: number;
  sampledRows?: number;
  columns: ColumnProfile[];
}

/**
 * An aggregation request — a GROUP BY, not a post-processing pass over rows.
 *
 * The prototype computed every chart in the browser from a 2,400-row array, which only
 * works while the client holds the whole set. It does not: the collection is 142,517 rows,
 * and a real backend answers a monthly series with one `GROUP BY` rather than shipping the
 * rows to have them counted.
 *
 * Three things follow, and all three are the point:
 *
 *   · a chart no longer depends on the detail grid having loaded;
 *   · filters apply to the WHOLE SET, which `docs/02` §3.1 requires and client-side
 *     aggregation cannot do — it can only ever aggregate the page in hand;
 *   · `groupBy` and `metrics` translate directly into SQL, so swapping the mock for a real
 *     engine leaves the caller untouched.
 */
export interface AggregateRequest extends StreamQueryRequest {
  /** Grouping dimensions, e.g. `['month']` or `['vehicle_model', 'fault_category']`. */
  groupBy: string[];
  /** What to compute per group. */
  metrics: { fn: 'count' | 'sum' | 'avg' | 'p95' | 'rate'; field?: string; as?: string }[];
}

/**
 * The `query` key that asks the server to answer AS another principal.
 *
 * ── Why identity travels in the request rather than a header ───────────────────
 *
 * `docs/13-api-design.md` §3 assumed an `authorization` header, but `lib/streamClient.ts`
 * is copied verbatim into projects that have no policy layer, so it sends a fixed pair of
 * headers and gaining a third would fork it. The signed-in principal is therefore a SERVER
 * fact — from the session — and this key expresses only the deliberate act of impersonating
 * someone else, the way `kubectl --as` does.
 *
 * Being a `query` entry rather than a header has a property worth keeping: it is part of
 * the request the cursor was minted for, so a token issued while impersonating cannot be
 * replayed as yourself — `createStreamQuery` resets the cursor whenever the request changes.
 *
 * The server MUST verify the caller may impersonate at all, and MUST refuse
 * (`permission_denied`) when the target holds a clearance the caller does not. A console
 * that lets you widen your own access by naming a bigger principal has no policy layer.
 *
 * Declared here so the client and the mock cannot spell it differently — that literal was
 * written twice before this constant existed.
 */
export const IMPERSONATE_KEY = '@as';

/** A Connect error body. Shape-compatible with a real Connect server's. */
export interface StreamError {
  /** Connect error code, e.g. `not_found`, `invalid_argument`, `internal`. */
  code: string;
  message: string;
}

/**
 * `pageToken` is OPAQUE. There is deliberately no codec in this file.
 *
 * ── Why the client must not look inside ───────────────────────────────────────
 *
 * An earlier version of this module exported `encodePageToken`/`decodePageToken`, and
 * `createStreamQuery` used the decoder to read an OFFSET out of the token so it could
 * show "11–20 of 24" and a page number. That was wrong in a way that only shows up
 * against a real backend:
 *
 *   · it made the client depend on the token's internal shape, so the server could not
 *     change its own cursor format without breaking every deployed client;
 *   · it assumed the cursor contains a stable integer offset. A keyset cursor over a
 *     non-relational store has no such thing — rows are identified by UUID with no
 *     contiguous ordinal, and "the 11th row" is not a question the store can answer
 *     cheaply, or at all;
 *   · a page NUMBER is not a concept this protocol has. `NEXT`/`PREVIOUS` are relative
 *     moves; there is no request that says "page 7".
 *
 * So the codec now lives in `src/mocks/pageToken.ts` — on the SERVER side of the
 * boundary, where it belongs. A client that wants to decode a token has to reach across
 * into the mock's own directory, which is exactly the sort of import that should look
 * wrong in review.
 *
 * What the client may know is the whole of `StreamQueryResponse`: how many rows it was
 * given, how many match in total, and an opaque string to send back. Everything the UI
 * shows is derived from those three — see `createStreamQuery`.
 */
