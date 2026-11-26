import type { Component } from 'solid-js';
import { Show, createEffect, createMemo, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';

interface TabPanelProps {
  /** True when this panel's tab is selected. */
  when: boolean;
  children: JSX.Element;
  class?: string;
  /**
   * Placeholder shown for the first frames after this panel becomes selected.
   *
   * Supply one for any panel whose content is expensive — a table, a card grid, a chart. Shape it
   * like the content it stands in for (see `ui/Skeleton.tsx`): a placeholder of the wrong shape
   * produces a second layout shift, which is worse than showing nothing.
   *
   * Omit it and the panel behaves exactly as before, mounting synchronously. That default is
   * deliberate — most panels mount inside a frame, and holding those behind a placeholder would
   * trade a real 10ms for a fake 300ms.
   */
  skeleton?: JSX.Element;
}

/** Must stay in step with the tab indicator's `duration-300`. */
const GATE_MS = 300;

/**
 * TabPanel — the content half of a tabbed page.
 *
 * It mounts only the active panel (so an inactive tab costs nothing and its state resets on
 * return) and gives it a short rise-and-fade entrance. That entrance is the point: without it,
 * switching segments swaps the content instantly and the page reads as a jump-cut, which fights
 * the sliding indicator's continuity.
 *
 * ── Why a `skeleton` exists ───────────────────────────────────────────────────
 *
 * Mounting the panel is the expensive part of a tab switch, and it used to happen on the same
 * frame the indicator started moving — so on a heavy panel the main thread was busy for most of
 * the animation and the slide visibly stuttered (measured at 93ms of blocking inside a 300ms
 * animation on the lakehouse console's heaviest tab).
 *
 * With a `skeleton`, the placeholder takes the space while the indicator travels and the real
 * content mounts after. The indicator's own travel is CSS-only and composited (see
 * `ui/SegmentedTabs.tsx`), so the two together mean nothing expensive competes with the animation.
 *
 * Carries `role="tabpanel"` so the segmented control's `role="tab"` buttons have a matching region
 * for assistive technology.
 */
export const TabPanel: Component<TabPanelProps> = (props) => {
  /*
   * `'skeleton' in props`, never `props.skeleton`, everywhere outside the JSX.
   *
   * The compiler turns `skeleton={<SkeletonTable />}` into a GETTER that creates the component when
   * read. So a truthiness test on `props.skeleton` is not a test: it builds a skeleton and throws it
   * away. In the component body that is waste; inside an effect callback, which is where the gate
   * used to ask, Solid 2 refuses it outright (`PRIMITIVE_IN_EFFECT_CALLBACK` — a component created
   * in the effect phase has no owner and would never be disposed), and the throw took the reveal
   * timer with it. `in` asks whether the prop was passed without running it.
   */
  const hasSkeleton = 'skeleton' in props;

  /**
   * True while the skeleton holds the space.
   *
   * Starts true whenever a skeleton is supplied, so the FIRST paint of a panel is its placeholder
   * too — not only a switch onto it. A page that arrives already showing the shape of its answer
   * reads as loading; one that blocks its own first frame on the heaviest thing it contains reads
   * as slow.
   */
  const [gated, setGated] = createSignal(hasSkeleton);

  /**
   * The selection as a MEMO, and that memo is the fix for a skeleton that never went away.
   *
   * Solid 2 effects never compare: whenever the compute re-runs, the previous cleanup and the
   * effect run again, even if the compute returned the same value. `props.when` is a getter over
   * an expression like `tab() === 'data'`, so EVERY tab change re-ran this panel's effect, and a
   * second run with the same `selected: true` arrived after its own cleanup had cleared the reveal
   * timer. The rising-edge guard then (correctly) declined to re-arm it, and `gated()` stayed true
   * for good: the skeleton became the whole page. One console patched the guard
   * (`wasSelected && !gated()`); the structural answer is to let a memo's `===` absorb the repeats,
   * so the effect runs on a real edge and nowhere else.
   */
  const selected = createMemo(() => props.when);

  /**
   * Re-gate every time this panel becomes selected, not just on mount.
   *
   * Once-per-owner lifecycle (`onSettled`, v1's `onMount`) is wrong here: `TabPanel` sits inside its
   * own `<Show when={props.when}>`, but the component instance stays alive across switches within a
   * page, so a mount hook fired exactly once — the first paint got its skeleton and every later
   * switch onto the tab hard-cut its content in. Measured on idaas `/directory`.
   *
   * The two-phase effect is the shape this wants: the compute tracks one boolean, the effect gets
   * `(next, prev)` so the RISING EDGE is an argument (`prev` is `undefined` on the first run, which
   * makes a selected-on-mount panel rising), and cleanup is the effect's return value.
   */
  createEffect(selected, (isSelected, wasSelected) => {
    if (!hasSkeleton || !isSelected || wasSelected) return;

    setGated(true);
    // Reduced motion means there is no animation to wait for, so there is nothing to gate —
    // swap immediately rather than showing a placeholder for 300ms.
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setGated(false), reduced ? 0 : GATE_MS);
    return () => clearTimeout(t);
  });

  return (
    <Show when={selected()}>
      <div
        role="tabpanel"
        class={cn('animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none', props.class)}
      >
        <Show when={!gated()} fallback={props.skeleton}>
          {props.children}
        </Show>
      </div>
    </Show>
  );
};
