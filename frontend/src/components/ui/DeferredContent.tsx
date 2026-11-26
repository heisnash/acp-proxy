import type { Component } from 'solid-js';
import { Show, createSignal, createMemo, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';

/**
 * How long the placeholder holds the space, in ms.
 *
 * Short — this is a yield, not an animation gate. A single `setTimeout(0)` would be enough to
 * let the page shell paint first, but a couple of frames of skeleton reads as intentional where
 * a one-frame flash reads as a glitch.
 */
const GATE_MS = 48;

export interface DeferredContentProps {
  /** The expensive content. Not evaluated until the gate opens. */
  children: JSX.Element | (() => JSX.Element);
  /**
   * Placeholder shown while the gate is closed. Shape it like the content it stands in for —
   * see `ui/Skeleton.tsx`. A placeholder of the wrong shape produces a second layout shift,
   * which is worse than a blank gap.
   */
  skeleton: JSX.Element;
}

/**
 * DeferredContent — a skeleton-first gate for a page that has no tabs.
 *
 * `DeferredPanel` gates a tab SWAP and `TabPanel`'s `skeleton` gates a panel; both are keyed to
 * a tab id. Several pages carry an expensive table or card grid with no tab strip at all — the
 * audit stream, the overview, settings — and those had no way to opt in, so they blocked their
 * own first frame on the heaviest thing they contained.
 *
 * This is the same idea with nothing to key on: hold the placeholder for a couple of frames so
 * the shell, the header and the toolbar paint immediately, then mount the real content.
 *
 * ── `onSettled` replaces `onMount`, and the difference is not just the name ────
 *
 * `onMount` does not exist in v2. `onSettled` is the lifecycle primitive, and it runs after the
 * component's first STABLE render — i.e. after pending async reads in the subtree have settled,
 * not merely after the DOM exists. It also takes its teardown as a RETURN VALUE; `onCleanup` is
 * explicitly not allowed inside the callback, so the pair below is one block rather than two.
 *
 * For this component the two are equivalent in practice: the gate opens a timeout and there is
 * nothing async above it. The reason to know the difference is the case where there IS — a route
 * that awaits its data would run `onMount` immediately and `onSettled` only once the data
 * arrived, which for a "hold the placeholder briefly" gate is the correct half-second later.
 *
 * ── Why this is not a `<Loading>` boundary ────────────────────────────────────
 *
 * v2 could express the gate as an async memo behind `<Loading fallback={props.skeleton}>`, and
 * that was considered. It is rejected because a boundary catches EVERY pending read beneath it,
 * so a caller's data fetch inside `children` would also swap the whole region back to the
 * skeleton on each revalidation — a different component with a different contract, and one
 * that pages here get from `TabPanel` where they want it. This gate promises exactly one thing:
 * the first frame is not blocked on the heavy child.
 *
 * ── Why `children` may be a thunk ────────────────────────────────────────────
 *
 * Passing JSX directly evaluates it at the call site, which for a data grid means the expensive
 * work happens before this component ever sees it — the gate would then delay only the PAINT,
 * not the work, and the first frame would still be blocked. A function defers construction to
 * when `Show` actually renders it.
 *
 * Both forms are accepted because a cheap child is clearer written inline, and getting it wrong
 * is a performance regression rather than a bug — but prefer the thunk for anything
 * table-shaped.
 *
 * ── Reduced motion ──────────────────────────────────────────────────────────
 *
 * There is no animation here to wait for, so `prefers-reduced-motion` skips the gate entirely
 * rather than showing a placeholder for no reason.
 */
export const DeferredContent: Component<DeferredContentProps> = (props) => {
  const [ready, setReady] = createSignal(false);

  onSettled(() => {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setReady(true), reduced ? 0 : GATE_MS);
    // The cleanup is the RETURN VALUE in v2 — `onCleanup` inside an `onSettled` callback is an
    // error, not a second way to write this.
    return () => clearTimeout(t);
  });

  /**
   * The thunk is invoked inside a MEMO, not inline in the JSX.
   *
   * Written inline, `typeof props.children === 'function' ? props.children() : …` is evaluated
   * once when `Show` renders its child, outside any tracking scope — so everything the thunk
   * reads is read once and then frozen. That was a real bug and a quiet one: on the design
   * template's data grid, typing in the search box updated the input and the signal but not a
   * single row, and the panel's "Total records" badge stayed at 24 with a query active. The
   * gate looked like it worked because the first render was correct.
   *
   * A `createMemo` re-runs the thunk whenever anything it read changes, which is what a caller
   * passing `() => <DataTable rows={pageRows()} … />` is entitled to expect.
   */
  const content = createMemo(() =>
    typeof props.children === 'function' ? (props.children as () => JSX.Element)() : props.children,
  );

  return <Show when={ready()} fallback={props.skeleton}>{content()}</Show>;
};
