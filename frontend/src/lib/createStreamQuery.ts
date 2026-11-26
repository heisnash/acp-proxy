import { createEffect, createMemo, createSignal, isPending, refresh } from 'solid-js';
import type { Filter, QueryMeta, StreamQueryRequest, StreamQueryResponse } from './stream';
import { RpcError, streamLanguage, streamQuery } from './streamClient';

/**
 * createStreamQuery — one collection, paged by cursor, as an async memo.
 *
 * This is the ONLY thing a page should need to know about the protocol. It owns the
 * three pieces of bookkeeping that every hand-written version of this got wrong:
 *
 *   1. **The cursor is invalidated by its own query.** A page token describes a
 *      position in one filtered, sorted result set. Change the filter, the sort or
 *      the page size and that position means nothing — at best it lands somewhere
 *      arbitrary, at worst the server rejects it. So the cursor is scoped to the
 *      request that produced it, and the first fetch after a request change is a
 *      first page. Ten hand-rolled pagers in this repo's history sent a stale token
 *      after a filter change and showed a page from the previous result set.
 *   2. **There is no page number, and the token is opaque.** `NEXT`/`PREVIOUS` are
 *      relative moves; nothing in the protocol answers "which page is this" or "how
 *      many are there". An earlier version of this hook decoded the page token to read
 *      an offset out of it and synthesised a page index — which coupled the client to
 *      the server's cursor format and assumed a contiguous ordinal that a UUID-keyed
 *      store does not have. What a caller gets instead is `atStart` / `atEnd`, which is
 *      the whole of what a stream can honestly report about position.
 *   3. **Direction and token travel together.** `NEXT` with no token is the first
 *      page and `PREVIOUS` with no token is the last one, so the two fields are set
 *      in one place rather than by whichever handler ran most recently.
 *
 * ── What v2 deleted from this file, and why that is the whole point ────────────
 *
 * v1 was 569 lines around a `createResource`. Four of its five moving parts existed to
 * work around the resource's shape rather than to page a collection, and all four are
 * gone here — each one had cost a measured bug:
 *
 * | v1 machinery | why it existed | v2 |
 * | --- | --- | --- |
 * | `settled()` guarding `data.latest` | `latest` RE-THROWS on a rejected resource, out of `runUpdates`, abandoning the whole update batch — a forced 503 left the page in its loading frame with `error()` correctly set and nothing on screen | the memo cannot reject: it resolves to an error VALUE (see `Committed` below) |
 * | a `retained` signal + `createComputed` mirror | the resource holds one value, so a failed refetch blanked the table under the error notice it was supposed to caption | the previous response travels INSIDE the committed error value, so rows and error can never disagree |
 * | `lastKey` + a `createMemo` written for its side effect + `untrack` | reset the cursor and clear the retained window when the request changed | `position()` DERIVES both from the request key — see it |
 * | a `nonce` signal | `reload()` had to make the source string differ | `refresh(committed)` |
 *
 * What remains is the paging protocol itself, which is genuinely this hook's job.
 *
 * ── Reactivity shape ─────────────────────────────────────────────────────────
 *
 * `request` is an ACCESSOR, read inside the memo. Anything reactive it touches — a
 * search signal, a select, the locale — becomes a dependency, so the query refetches on
 * its own and there is no `refetch()` to remember to call.
 */

export interface StreamQueryOptions {
  /** Fully-qualified Connect method, e.g. `design.v1.Collection/Query`. */
  method: string;
  /**
   * The request, minus the paging cursor. Reactive: read inside the memo, so touching a
   * signal here makes the query follow it.
   *
   * `direction` and `pageToken` are IGNORED if supplied — they belong to this hook,
   * and letting a caller set them is how two sources of truth for the cursor appear.
   */
  request?: () => Omit<StreamQueryRequest, 'direction' | 'pageToken'>;
  /** Rows per page. Reactive. Changing it resets to the first page. */
  limit?: () => number;
  /**
   * Gate the query. While this returns false nothing is fetched, `rows()` is `[]` and
   * `loading()` is false.
   *
   * ── Why this is still needed in v2, and what changed about it ─────────────────
   *
   * v1's reason was mechanical: `createResource` fetches when it is CREATED, not when
   * its accessor is first read, so a tabbed page declaring one query per tab fetched
   * every tab's data on load — measured on `/records/data` as `QueryCatalog` and
   * `QueryQuotas` firing while the Data tab was open with both panels unmounted behind a
   * false `TabPanel`. A `createMemo` is lazier than that, but not lazy enough to rely on:
   * a panel that is mounted-but-hidden still reads its rows, and `lazy: true` would tear
   * the memo down and refetch on every tab switch.
   *
   * So the gate stays, and it is now a first-class value rather than a falsy source:
   * `when()` false commits `{ phase: 'idle' }`, which is a state the reader can be shown
   * honestly instead of an empty-and-loading ambiguity.
   *
   * Pass `() => tab() === 'catalog'` on a tabbed page. Leave it off and the query is
   * eager, which is right for a panel that is always visible.
   */
  when?: () => boolean;
}

/**
 * Where the next fetch should read from, and what the client knows about position.
 *
 * ── The trail is how `atStart` is exact without a page number ─────────────────
 *
 * `trail` holds the tokens of the pages BEFORE the one being requested, in order. Walking
 * forward pushes; walking back pops and re-issues a `NEXT` from the entry below. An empty
 * trail therefore means "this is the first page" — known for certain, with no offset and
 * without reading the token.
 *
 * Stepping back that way (re-fetch forward from the previous cursor) rather than by
 * sending `direction: PREVIOUS` is deliberate: it is the only formulation where the
 * client can be sure it has reached the beginning. `PREVIOUS` is still used for the jump
 * to the END, which is the one move a forward trail cannot express.
 *
 * `at` records which of the two the current position came from, because after an
 * end-jump the trail is unknowable and `atStart` has to fall back to a weaker test.
 */
type Move =
  /** NEXT, no token. The first window; trail is empty by definition. */
  | { at: 'first'; trail: [] }
  /** NEXT with a token, position known. */
  | { at: 'page'; token: string; trail: string[] }
  /**
   * NEXT with a token, position UNKNOWN — a forward step taken after an end-jump.
   *
   * This case is the whole reason the union has five members rather than four. Without
   * it, `next` from an unknown position had to reuse `back`, which maps to
   * `direction: PREVIOUS` — so pressing Next sent a BACKWARD request. Measured: walking
   * back from the end to the first window and then pressing Next returned an empty
   * window and rendered "Showing 0 of 24", because the server was asked for the rows
   * BEFORE the first one.
   */
  | { at: 'ahead'; token: string }
  /** PREVIOUS, no token. The last window. */
  | { at: 'last' }
  /** PREVIOUS with a token — the only move that reads backwards from a position. */
  | { at: 'back'; token: string };

const FIRST: Move = { at: 'first', trail: [] };

/**
 * The cursor, TAGGED WITH THE REQUEST IT BELONGS TO.
 *
 * `key` is what makes the "a token is only valid for its own query" rule structural
 * rather than a chore. v1 kept the cursor in a signal and reset it from a memo written
 * for its side effect, holding the previous key in a module-scope `let` and wrapping the
 * write in `untrack` to stop the memo re-triggering itself. Three mechanisms guarding one
 * invariant, and the invariant could still be broken by an ordering accident: an effect
 * runs AFTER the flush that changed the filter, so for one pass the memo could see the
 * new filter beside the old cursor and issue a request that was wrong in both directions.
 *
 * Here `position()` compares `key` against the current request and reports `FIRST` when
 * they differ, so a stale cursor is not *corrected* — it is unreadable. There is no window
 * in which a mismatched pair can be sent, and no reset effect to get wrong.
 */
interface Position {
  key: string;
  move: Move;
  /** Sticky proof that the stream's end has been seen. Any deliberate move clears it. */
  hitEnd: boolean;
}

/**
 * The committed value of the query: one object holding everything a caller can ask.
 *
 * ── Why the memo resolves an error instead of rejecting ───────────────────────
 *
 * The obvious v2 shape is `createMemo(() => streamQuery(...))` plus an error boundary, or
 * `createEffect(compute, { effect, error })` to catch the rejection into a signal. Both
 * are wrong for this hook, for the reason `docs/13-api-design.md` §6.2 gives: a retryable
 * failure must leave the previous window ON SCREEN under an error notice, because stale
 * rows are the best information available. A rejected read cannot do that — it suspends or
 * throws at every call site, which takes out the page that was supposed to explain itself.
 * That is exactly v1's measured `latest`-re-throw failure, and routing it through an error
 * arm into a separate signal re-creates v1's other one: two signals for one fact, which
 * drift into captioning fresh rows as stale.
 *
 * So a failure is a VALUE, carrying the window it replaces. `held` and `error` are
 * committed together and cannot disagree.
 *
 * `key` is the request the window answers. It is what lets `held` be retained across a
 * paging failure but dropped when the QUESTION changes: old rows under a new filter are
 * not stale data, they are a wrong answer, and the reader has no way to tell which
 * predicate produced what is on screen.
 *
 * `stamp` is narrower — the question AND the position within it (see `requestStamp`). It
 * answers only one thing, and only for `loading()`: is the request now in flight the same
 * one this window already answers? A locale switch says yes, a page move says no. `key`
 * cannot do that job (it excludes the cursor, deliberately) and the two must not be
 * merged: dropping the cursor from `stamp` blinds the pager, and adding it to `key` would
 * throw the reader back to page one on every locale switch.
 */
type Committed<T> =
  /**
   * Commit #0 — the value the memo is BORN with, before the first request lands.
   *
   * This is the single most important line of the port. Without `loadingValue` the first
   * read of an async memo suspends to the nearest `<Loading>`, and `App.tsx` puts one
   * around the whole route: one panel's first fetch would blank the entire page and
   * replace it with the app-level fallback. v1 had no such coupling, because a
   * `createResource` read never suspended unless a `<Suspense>` was asked to.
   *
   * With commit #0 the memo reads as settled during first flight — nothing suspends and
   * `isPending` stays FALSE — so the page renders its own frame with per-panel skeletons,
   * which is what every page here already does with `loading()`. The price is that
   * "first flight" is no longer visible through `isPending`, which is why `loading()`
   * below is the documented two-term guard rather than one call.
   */
  | { phase: 'skeleton' }
  /** `when()` is false. Nothing has been asked for, so nothing is loading. */
  | { phase: 'idle' }
  /**
   * `move` is the cursor move that PRODUCED this window. The edge recovery below needs it, and
   * reading the live cursor there instead would be a reactive read in an effect's apply phase
   * (`STRICT_READ_UNTRACKED`) that can also disagree with the window it is correcting.
   */
  | { phase: 'ok'; key: string; stamp: string; move: Move; response: StreamQueryResponse<T> }
  | { phase: 'error'; key: string; stamp: string; error: RpcError; held?: StreamQueryResponse<T> };

export interface StreamQueryResult<T> {
  /**
   * The current page — or, after a failed refetch, the last one that arrived.
   *
   * `[]` before the first response and never `undefined`. Rows are RETAINED across a
   * failure so that `docs/13` §6.2's most useful state exists: an error notice above the
   * previous window, which is still the best information available. Pair it with `stale()`
   * to caption them honestly. Dropped when the REQUEST changes, because old rows under a
   * new filter are not stale data, they are a wrong answer.
   */
  rows: () => T[];
  /** Rows matching the filters across the whole collection. */
  total: () => number;
  /**
   * Draw a placeholder rather than the window: first flight, a panel being switched on, or a
   * request in flight that the window on screen does not answer.
   *
   * **False during a locale switch and during a `reload()`**, both of which re-ask the same
   * question — the rows stay up and update in place. That is not an optimisation; unmounting
   * a subtree inside a held update re-creates it against the outgoing values. See the note
   * on the implementation.
   */
  loading: () => boolean;
  /** A replacement is in flight. For busy affordances only — never for unmounting. */
  pending: () => boolean;
  /** The Connect error code and message, or `undefined`. */
  error: () => RpcError | undefined;
  /**
   * True when `rows()` is the PREVIOUS answer and the newest attempt failed.
   *
   * Equivalent to `error() !== undefined && rows().length > 0` at every call site that has
   * one, and provided anyway: a page that has to infer staleness from two accessors gets
   * the inference backwards eventually, and backwards means labelling fresh data stale.
   */
  stale: () => boolean;

  /**
   * Rows on THIS page. Not the collection size — that is `total`.
   *
   * There is deliberately no `page`, no `pageCount` and no `goToPage`. The protocol has
   * no page number: `NEXT`/`PREVIOUS` are relative moves, and nothing in a response
   * answers "which page is this". The previous version of this hook manufactured those
   * three by decoding the page token to read an offset out of it, which coupled the
   * client to the server's cursor format and assumed a contiguous ordinal that a
   * UUID-keyed store does not have.
   */
  count: () => number;

  /**
   * There is nothing before this page.
   *
   * EXACT while paging forwards, because the hook keeps a trail of the tokens it walked
   * through and an empty trail means no token was sent — the first page. After a jump to
   * the END the trail is unknowable, and this weakens to "the last backward step returned
   * a short page", which is the best a keyset cursor can do without a `has_previous`
   * field the proto does not define.
   */
  atStart: () => boolean;
  /**
   * There is nothing after this page.
   *
   * A page shorter than the limit is the end. A FULL page might be the end too — the only
   * way to find out is to ask — so on a collection whose size is an exact multiple of the
   * limit `next` is offered once too often; the hook then steps back and sets this,
   * so the reader never sees a blank table. One wasted request, once, per stream.
   */
  atEnd: () => boolean;

  first: () => void;
  last: () => void;
  next: () => void;
  prev: () => void;
  /** Refetch the current page, keeping the cursor. */
  reload: () => void;

  /**
   * Data-plane metadata from the last settled response, or `undefined`.
   *
   * A control-plane collection omits it. See `QueryMeta` — these are facts only the
   * server has.
   */
  meta: () => QueryMeta | undefined;

  /**
   * The whole pager, shaped for `DataTable`'s `cursor` prop: `cursor={stream.cursor()}`.
   *
   * Both pages that use this hook had written the same eight lines —
   * `{ atStart: s.atStart(), atEnd: s.atEnd(), onFirst: s.first, … }` — which is exactly
   * the kind of glue that drifts: one of the two forgets to wire `onLast`, and the button
   * silently does nothing because a missing handler is not a type error when the object is
   * assembled by hand at each site.
   *
   * An ACCESSOR, not a stored object: it reads `atStart`/`atEnd` on every call, so Solid
   * tracks them at the point `DataTable` reads the prop.
   */
  cursor: () => {
    atStart: boolean;
    atEnd: boolean;
    onFirst: () => void;
    onPrev: () => void;
    onNext: () => void;
    onLast: () => void;
  };
}

/** Everything that leaves this module is an `RpcError`, including a thrown `TypeError`. */
const asRpcError = (err: unknown): RpcError =>
  err instanceof RpcError
    ? err
    : new RpcError('unknown', err instanceof Error ? err.message : String(err));

export function createStreamQuery<T>(options: StreamQueryOptions): StreamQueryResult<T> {
  const limit = () => options.limit?.() ?? 10;

  /**
   * Identity of the QUESTION, excluding the cursor.
   *
   * A JSON serialisation rather than a shallow compare, because the interesting change is
   * usually inside `filter` — an array of objects a shallow compare cannot see. `limit` is
   * folded in so a page-size change resets to the first page, which is the only honest
   * answer: the token describes a position measured in the old page size.
   *
   * The LANGUAGE is deliberately not in here. A locale switch must refetch (the server
   * answers per language) but must not move the reader to the first page, so it belongs in
   * the request below and nowhere else.
   */
  const queryKey = createMemo(() => JSON.stringify([options.request?.() ?? {}, limit()]));

  const [cursorState, setCursorState] = createSignal<Position>({
    key: '',
    move: FIRST,
    hitEnd: false,
  });

  /** The cursor, if it still belongs to the current question. Otherwise the first page. */
  const position = (): Position => {
    const key = queryKey();
    const held = cursorState();
    return held.key === key ? held : { key, move: FIRST, hitEnd: false };
  };

  /**
   * Move the cursor. `hitEnd` clears on every deliberate move — reaching the end once is
   * not evidence about where the reader is now.
   *
   * `queryKey()` is read here, outside any tracking scope, so this stamps the move with
   * the question it was made against. That stamp is the whole cursor-invalidation rule.
   */
  const goto = (move: Move, hitEnd = false): void => {
    setCursorState({ key: queryKey(), move, hitEnd });
  };

  /**
   * Identity of the exact REQUEST: the question plus the position inside it.
   *
   * `queryKey` deliberately excludes both the cursor and the language; this adds the cursor
   * back and still leaves the language out. That is precisely the line `loading()` needs to
   * draw — see the note there — and it is a separate memo rather than an expression inside
   * `committed` so that the value on screen and the value being asked for are produced by
   * the same code and cannot drift apart in formatting.
   */
  const requestStamp = createMemo(() => JSON.stringify([queryKey(), position().move]));

  const committed = createMemo<Committed<T>>(
    (prev) => {
      if (options.when?.() === false) return { phase: 'idle' };

      const key = queryKey();
      const stamp = requestStamp();
      const move = position().move;
      const request: StreamQueryRequest = {
        ...(options.request?.() ?? {}),
        limit: limit(),
        // PREVIOUS for the two backward moves only. `ahead` is forward-with-a-token and
        // must NOT be lumped in with `back` — see the note on the `Move` union.
        direction: move.at === 'last' || move.at === 'back' ? 'PREVIOUS' : 'NEXT',
        pageToken:
          move.at === 'page' || move.at === 'ahead' || move.at === 'back'
            ? move.token
            : undefined,
      };
      // Read so a locale switch refetches. `streamClient` reads it again when it builds
      // the header; this call is here purely to make the language a DEPENDENCY.
      streamLanguage();

      /*
       * `prev` is the last COMMITTED window. Carrying its response into a failure is what
       * keeps stale rows on screen — and comparing keys is what stops them being carried
       * across a change of question. Note this is the only surviving use of the previous
       * value: v1 needed a mirror signal for it because a resource's value is gone the
       * moment it rejects.
       */
      const carry = (): StreamQueryResponse<T> | undefined => {
        if (prev.phase === 'ok') return prev.key === key ? prev.response : undefined;
        if (prev.phase === 'error') return prev.key === key ? prev.held : undefined;
        return undefined;
      };

      return streamQuery<T>(options.method, request).then(
        (response): Committed<T> => ({ phase: 'ok', key, stamp, move, response }),
        (err): Committed<T> => ({
          phase: 'error',
          key,
          stamp,
          error: asRpcError(err),
          held: carry(),
        }),
      );
    },
    { loadingValue: { phase: 'skeleton' }, name: options.method },
  );

  /** The response whose rows are on screen: the fresh one, or the retained one. */
  const shown = (): StreamQueryResponse<T> | undefined => {
    const w = committed();
    if (w.phase === 'ok') return w.response;
    if (w.phase === 'error') return w.held;
    return undefined;
  };

  const rows = () => shown()?.data ?? [];
  const total = () => shown()?.total ?? 0;
  const pageToken = () => shown()?.pageToken ?? '';
  const count = () => rows().length;

  const error = () => {
    const w = committed();
    return w.phase === 'error' ? w.error : undefined;
  };

  const stale = () => {
    const w = committed();
    return w.phase === 'error' && w.held !== undefined;
  };

  /**
   * Data-plane facts about the last SETTLED response — row counts before and after the
   * row-level policy, the predicate, the snapshot, the query hash, the server's own
   * elapsed time.
   *
   * Exposed because the caller cannot compute any of it and no wrapper can invent it: a
   * policy-effect panel reading "142,517 stored → 41,500 delivered" needs a number the
   * browser is by policy not allowed to see rows for. `undefined` on a control-plane read,
   * which has no snapshot and no row policy — sending zeroes would render as
   * "0 rows filtered", which is a claim rather than an absence. Also `undefined` on a
   * failure, even though rows are retained: the numbers describe the attempt that failed,
   * and a retained window's meta would be attributed to a query that never ran.
   */
  const meta = () => {
    const w = committed();
    return w.phase === 'ok' ? w.response.meta : undefined;
  };

  /**
   * Should the caller draw a PLACEHOLDER instead of the window?
   *
   * Not "is a request in flight" — that is `pending()`. The difference is the whole fix for
   * a measured bug, so it is worth stating why each arm exists.
   *
   *   · `phase === 'skeleton'` is FIRST FLIGHT. `isPending` is false there by design,
   *     because commit #0 answers the question by declaration.
   *   · `phase === 'idle'` while pending is a `when()`-gated panel being switched on. It has
   *     no window to hold, so its first real request is a first flight too.
   *   · an error with no `held` window is the same situation: a retry has nothing to show.
   *   · otherwise a settled window is on screen, and it is only worth replacing if the
   *     request in flight is a DIFFERENT one — which is what `stamp` decides.
   *
   * ── Why the last arm is not just `isPending` ──────────────────────────────────
   *
   * It was, and it froze every gated panel one locale behind. A caller writes
   * `<Show when={!q.loading()} fallback={<Skeleton/>}>`; on a locale switch the language is
   * a dependency of this query AND of the dictionary memo, so both are in one held update.
   * `isPending` flipped the gate, `<Show>` disposed the subtree, and when the update
   * committed it re-created those children — measured 6ms BEFORE the dictionary's own value
   * landed. Every `t()` in the re-created subtree therefore read the OUTGOING catalogue, and
   * nothing re-ran it afterwards, because the re-creation *was* the update. On screen: a
   * Chinese card heading over English rows, and English rows again after switching back.
   *
   * Holding the window instead is also what the async model is for: the committed view stays
   * up while the replacement is prepared, then both commit together. A placeholder is only
   * honest when what is on screen answers a question nobody asked any more.
   */
  const loading = () => {
    const w = committed();
    if (w.phase === 'skeleton') return true;
    if (!isPending(committed)) return false;
    if (w.phase === 'idle') return true;
    if (w.phase === 'error' && w.held === undefined) return true;
    return w.stamp !== requestStamp();
  };

  /**
   * Is a replacement in flight, whatever is on screen?
   *
   * The busy-affordance signal: dim a panel, spin a Retry button, disable a control — never
   * unmount, which is `loading()`'s job and comes with the ordering trap documented above.
   * `latest()` is the other half of this pair and deliberately not used here: this hook
   * commits whole windows, so a half-revealed one has no meaning.
   */
  const pending = () => isPending(committed);

  /**
   * The trail belonging to the page on screen, or `null` when position is unknown.
   *
   * Read from the MOVE, not from the response — the response has no idea how the client
   * got here. `trail[trail.length - 1]` is always the token that was sent to fetch this
   * page, so an empty trail means "no token was sent", which is the first page.
   */
  const trail = (): string[] | null => {
    const move = position().move;
    if (move.at === 'first') return [];
    if (move.at === 'page') return move.trail;
    return null;
  };

  /**
   * The last move that produced a NON-EMPTY window.
   *
   * A plain variable, not a signal: it is written and read only inside the effect below,
   * so making it reactive would add a dependency for no benefit.
   */
  let lastGood: Move = FIRST;

  /**
   * Recover from walking off an edge.
   *
   * A window shorter than the limit is the end of the stream, but a FULL window is
   * indistinguishable from the last one — so on a collection whose size is an exact
   * multiple of the limit, `next` is offered once too often and the server answers with an
   * empty window. Rather than show a blank table, restore the last move that returned
   * rows and remember that the edge is there.
   *
   * ── Restoring the MOVE, not guessing a direction ──────────────────────────────
   *
   * The first version tried to reconstruct where to go: `stepBack(trail)` for a known
   * position, and `{ at: 'back', token }` for an unknown one on the theory that reading
   * backwards from the token we just sent would put us back on the window it described.
   * It does not — it returns the window BEFORE that one. Measured: walking to the end of a
   * 24-row collection and pressing Next once more landed two windows back, on rows 4–13
   * instead of 14–23.
   *
   * ── Why this is the ONE effect, and why it needs two arguments ────────────────
   *
   * v1 wrote this as a `createMemo` called for its side effect, with `untrack` around both
   * the read of `move` and the two writes — a memo, because v1's `createComputed` ran
   * before render and an effect ran after, and this correction has to happen before the
   * reader sees the empty table.
   *
   * v2's two-phase effect is the shape that was being approximated. The COMPUTE phase
   * tracks exactly one thing, the window, so the correction runs once per settled
   * response and cannot re-enter. The EFFECT phase is untracked and writable, so it writes
   * the cursor back with no `untrack` anywhere — and it reads nothing reactive to do it:
   * the window carries the move and key that produced it. (Reading `position()` here, as
   * the first port did, is a live read in an untracked phase; Solid 2.0-rc.20 reports it as
   * `STRICT_READ_UNTRACKED`, and it could describe a later move than the window does.)
   *
   * The empty result of a BACKWARD step is not handled specially, because `atStart`
   * disables that control before it can happen. If a caller drives `prev` directly past
   * the start it lands back on the previous window, which is the same behaviour and
   * harmless.
   */
  createEffect(committed, (settled) => {
    if (settled.phase !== 'ok') return;
    /* Everything this needs travels in the committed value — the move that produced the
       window and the question it answers — so the effect phase reads no signal at all. */
    const { move, key } = settled;
    const overshot = settled.response.data.length === 0 && settled.response.total > 0;
    if (!overshot) {
      lastGood = move;
      return;
    }
    // Only a forward overshoot proves the END. A backward one would prove the start,
    // and is unreachable — see above.
    const forward = move.at === 'first' || move.at === 'page' || move.at === 'ahead';
    setCursorState({ key, move: lastGood, hitEnd: forward });
  });

  /**
   * ── Position, as a table over the move that produced the window ──────────────
   *
   * Written out per move rather than as two clever expressions, because the two
   * directions mean OPPOSITE things by the same evidence and every attempt to share the
   * logic produced a bug:
   *
   *   | move    | atStart                    | atEnd        |
   *   | ------- | -------------------------- | ------------ |
   *   | `first` | true                       | short window |
   *   | `page`  | trail is empty             | short window |
   *   | `ahead` | false (came from behind)   | short window |
   *   | `back`  | short window               | false        |
   *   | `last`  | whole set fits this window | true         |
   *
   * The `back` row is the one that bit: reading BACKWARDS, a short window means the START
   * has been reached and there is obviously more ahead. Sharing `count() < limit()`
   * between the two columns disabled Next and Last on a 4-row window with 20 rows after
   * it.
   */
  const atStart = () => {
    const move = position().move;
    if (move.at === 'first') return true;
    if (move.at === 'page') return move.trail.length === 0;
    if (move.at === 'ahead') return false;
    if (move.at === 'back') return count() < limit();
    // `last`: the only way it is also the start is if everything fits in one window.
    return total() <= count();
  };

  const atEnd = () => {
    const { move, hitEnd } = position();
    if (move.at === 'last' || hitEnd) return true;
    if (move.at === 'back') return false;
    return count() < limit();
  };

  const api: StreamQueryResult<T> = {
    rows,
    total,
    loading,
    pending,
    error,
    stale,
    count,
    atStart,
    atEnd,
    first: () => goto(FIRST),
    last: () => goto({ at: 'last' }),
    next: () => {
      const token = pageToken();
      if (!token) return;
      const current = trail();
      // Push onto the trail when position is known. After an end-jump it is not, and
      // `ahead` carries the forward step without pretending to restore it.
      goto(
        current === null
          ? { at: 'ahead', token }
          : { at: 'page', token, trail: [...current, token] },
      );
    },
    prev: () => {
      const current = trail();
      if (current === null) {
        // Unknown position: let the SERVER read backwards from here. This is the only
        // move that uses `direction: PREVIOUS` with a token.
        const token = pageToken();
        if (token) goto({ at: 'back', token });
        return;
      }
      /*
       * One step back through a known trail.
       *
       * Drop the entry for the window being left; the token to re-send is then the new
       * last entry, and an empty result means the first window. Stepping back by
       * re-requesting FORWARD from the previous cursor — rather than sending
       * `direction: PREVIOUS` — is what makes `atStart` exact: an empty trail is proof of
       * the beginning, where a short backward window is only evidence.
       */
      const back = current.slice(0, -1);
      const token = back[back.length - 1];
      goto(token === undefined ? FIRST : { at: 'page', token, trail: back });
    },
    meta,
    /**
     * Re-run the query with the cursor untouched.
     *
     * `refresh()` invalidates one source and lets it recompute in place, so every consumer
     * keeps its subscription and its committed value — the table does not unmount, and
     * `isPending` reports the refetch. v1 had to bump a `nonce` into the request's
     * serialisation to make the source string differ; that nonce also travelled into the
     * request object, which meant the thing identifying a retry was indistinguishable from
     * the thing describing the query.
     */
    reload: () => refresh(committed),

    cursor: () => ({
      atStart: atStart(),
      atEnd: atEnd(),
      onFirst: api.first,
      onPrev: api.prev,
      onNext: api.next,
      onLast: api.last,
    }),
  };

  return api;
}

export type { Filter, StreamQueryRequest };
