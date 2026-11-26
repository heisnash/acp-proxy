import { createSignal, onCleanup, type Accessor } from 'solid-js';

/**
 * The scroll state behind a phone bar's title swap: `collapsed` is true once `sentinel` has
 * scrolled up under the bar.
 *
 * ── Why it is a file of its own ────────────────────────────────────────────────
 *
 * It used to sit at the bottom of `components/ui/MobileBar.tsx`, and that bar is now half of
 * `components/layout/Toolbar.tsx` — which reads stores and therefore cannot live in this
 * directory. This primitive can: it knows nothing but an element and an observer, so it stays in
 * the verbatim-shared layer where a project with no i18n and no shell can still use it. A `.ts`
 * rather than a `.tsx` for the same reason — it renders nothing.
 *
 * Pair it with the bar's `deferTitle` on a screen that renders its own large title in the
 * CONTENT. The large one scrolls away and the bar's 17px copy fades in as it goes, which is the
 * platform's own behaviour. Only one is ever legible, so it is not a duplication to a reader — but
 * it is to a screen reader: the bar's is the real `<h1>` and the large one should be an
 * `aria-hidden` `<p>`.
 *
 * An `IntersectionObserver` on a zero-height sentinel, NOT a scroll listener and not a
 * scroll-driven animation:
 *
 *   · a listener would have to know the scroll container. That is the document now, so this
 *     particular argument is weaker than it was in v1 — but an observer still fires once per
 *     crossing instead of once per scroll frame, which is the reason that survives;
 *   · `animation-timeline: scroll()` is the pure-CSS version and is what design-lite uses,
 *     but it needs `@keyframes`, and the only stylesheet on this side is `styles/index.css`
 *     — shared verbatim with two other apps that would each carry a keyframe for a page
 *     they do not have.
 *
 * An observer needs neither: a clipping ancestor counts as an intersection boundary, so the
 * default root reports the sentinel as hidden the moment the scroller eats it. `rootMargin`
 * moves the trip point down past the bar's own height, so the swap happens as the large
 * title slides under it rather than when it leaves the screen.
 *
 * ── Why this is a ref callback and not an effect ──────────────────────────────
 *
 * The caller writes `<div ref={sentinel} />`, so the element arrives exactly once and there
 * is nothing to react to. `onCleanup` at setup covers the component's own disposal; the
 * `io?.disconnect()` inside the callback covers a ref that fires twice, which is not
 * supposed to happen and costs one line to survive.
 */
export function createCollapsingTitle(): {
  collapsed: Accessor<boolean>;
  sentinel: (el: HTMLElement) => void;
} {
  const [collapsed, setCollapsed] = createSignal(false);
  let io: IntersectionObserver | undefined;

  onCleanup(() => io?.disconnect());

  const sentinel = (el: HTMLElement): void => {
    io?.disconnect();
    if (typeof IntersectionObserver === 'undefined') return;
    io = new IntersectionObserver(
      ([entry]) => setCollapsed(!entry?.isIntersecting),
      // 64px = the bar plus the shell's own top padding. Bottom is left alone: only the top
      // edge is a trip point.
      { rootMargin: '-64px 0px 0px 0px', threshold: 0 },
    );
    io.observe(el);
  };

  return { collapsed, sentinel };
}
