/**
 * navHistory — the screens THIS document has shown, in order.
 *
 * ── What it is for ────────────────────────────────────────────────────────────
 *
 * A phone bar's back arrow has to leave the screen the reader is on and land somewhere sensible.
 * Two ways to do that, and the obvious one is wrong here:
 *
 * · `history.back()` walks the browser's entry list, which includes every entry the APP pushed.
 *   `/settings` on a phone is a stack of screens that navigate between themselves, so its history
 *   reads `[…, /settings, /settings/general/profile, /settings]` after a single push and pop —
 *   and a back arrow on the root then returns to the section it just came out of. Tapping it twice
 *   ping-pongs. Reported exactly that way, on `/settings` and on `/search`, whose query
 *   navigations pile up the same shape;
 * · a STACK OF VISITED PATHS, which this file keeps, lets the arrow ask a different and more
 *   useful question: "what was the last screen that was not part of the one I am on?" That is what
 *   a reader means by back out of settings, and it cannot loop, because the answer is never inside
 *   the family it is leaving.
 *
 * `history.length` is not a substitute for either: it counts the whole TAB, including pages
 * visited before this document existed, so a freshly pasted deep link reports 5 or 50 and a
 * `history.back()` guarded on it leaves the site.
 *
 * ── Why a module-level array rather than a signal ─────────────────────────────
 *
 * Nothing should re-render when it changes. It is written once per navigation and read once, in a
 * click handler, at the moment the reader taps back. It also has to survive a `Layout` unmount,
 * which is what a component-scoped signal would not.
 *
 * `Layout` is the one caller: every route renders it directly rather than inheriting it from a
 * layout route, so one mount is one navigation — the property that makes this list complete.
 */

/** Base-free paths, oldest first. Bounded because a long session should not grow forever. */
const visited: string[] = [];
const LIMIT = 40;

/**
 * Record a screen. Consecutive duplicates are dropped: a route whose component is reused across
 * URLs can mount for the same path twice, and two identical neighbours would make the stack say
 * the reader went somewhere they did not.
 */
export function noteVisit(path: string): void {
  if (visited[visited.length - 1] === path) return;
  visited.push(path);
  if (visited.length > LIMIT) visited.shift();
}

/** The screen family a path belongs to — its first segment. `/settings/general/profile` → `/settings`. */
export function familyOf(path: string): string {
  const first = path.split('/')[1] ?? '';
  return `/${first}`;
}

/**
 * Where a back control on `path` should go: the most recent visited screen OUTSIDE its family, or
 * `null` when there is none — a document opened directly at this URL, or one whose whole history is
 * this one family. The caller sends the reader home in that case, which is what the arrow promises
 * and what `history.back()` could not guarantee.
 *
 * The family test is `=== family || startsWith(family + '/')`, not a bare `startsWith`: `/labels`
 * is not the family of `/labels-archive`, and a prefix test would say it is.
 */
export function backTarget(path: string): string | null {
  const family = familyOf(path);
  for (let i = visited.length - 1; i >= 0; i -= 1) {
    const candidate = visited[i]!;
    if (candidate === family || candidate.startsWith(`${family}/`)) continue;
    return candidate;
  }
  return null;
}

/*
 * ── The direction of the navigation that is about to happen ───────────────────
 *
 * A back control sets this immediately before it navigates; `Layout` reads it while rendering the
 * screen that arrives, and slides that screen in from the leading edge. Which is how a "back"
 * animation is done on the web at all: the OUTGOING screen cannot be animated, because it is
 * unmounted the moment the route changes and CSS has nothing left to transition. What the reader
 * perceives as the current screen sliding out to the right is the previous screen sliding in from
 * the left — the same illusion `/settings` has always used for its own pop, and the reason its
 * panes animate on arrival rather than on departure.
 *
 * (The honest alternative is the View Transitions API, which can animate both screens because it
 * snapshots the old one. It does not fit here: a history pop is asynchronous — the DOM changes on
 * `popstate`, after the call returns — so there is no synchronous callback for
 * `startViewTransition` to wrap. That needs router integration, not a component.)
 *
 * A one-shot flag rather than a signal, for the same reason as the stack above: it is written in a
 * click handler and read once during the next render, and nothing should re-render when it changes.
 * `consumeBack` clears it, so a mark cannot outlive the navigation it described — `Layout` also
 * clears it on every location change, because a route whose component is REUSED across URLs
 * (`/settings/:section?`) does not remount and would otherwise leave a mark behind for the next
 * screen to pick up.
 */

let pendingBack = false;

/** Called by a back control, immediately before it navigates. */
export function markBack(): void {
  pendingBack = true;
}

/** Reads and clears the flag: `true` if the navigation now rendering was a back. */
export function consumeBack(): boolean {
  const was = pendingBack;
  pendingBack = false;
  return was;
}
