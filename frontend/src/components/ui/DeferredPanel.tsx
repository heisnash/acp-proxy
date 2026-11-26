import type { Component } from 'solid-js';
import { Show, createSignal, createEffect, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';

/**
 * How long the panel swap is held back, in ms.
 *
 * Matched to the sliding indicator's own `duration-300` in `SegmentedTabs`. The contract is "the
 * indicator finishes, THEN the content arrives", so a shorter hold would drop the mount into the
 * tail of the slide and a longer one would leave the skeleton sitting on a finished animation.
 *
 * If either duration changes, change both.
 */
const GATE_MS = 300;

/**
 * Node count above which a panel is treated as expensive enough to defer.
 *
 * Measured rather than guessed. Across every tabbed route in the lakehouse console, panel size and
 * main-thread stall correlate sharply and with a wide gap in the middle:
 *
 *   | panel                       | nodes | worst main-thread stall |
 *   | Governance → Reconcile      |   158 |    0ms |
 *   | Operations → Audit          |   455 |    0ms |
 *   | Agents → Tools              |   484 |   16ms |
 *   | Explore → Data              | 2,593 |   49ms |
 *   | Dashboards → Charts         | 3,049 |  275ms |
 *
 * Everything cheap is under 500 and everything expensive is over 2,500, so 900 sits in empty space
 * rather than on a cliff edge. A panel under it is committed synchronously and gains no delay at
 * all — which is the point: an artificial wait on a cheap panel would make the console feel slower,
 * not smoother.
 */
const HEAVY_NODES = 900;

/**
 * How long the FIRST paint shows its skeleton, in ms.
 *
 * Short — this is a yield, not an animation gate. One `setTimeout(0)` would be enough to let the
 * shell paint, but a couple of frames of skeleton reads as intentional where a single-frame flash
 * reads as a glitch. There is no indicator travelling on the first paint, so this is unrelated to
 * `GATE_MS`.
 */
const INITIAL_MS = 48;

export interface DeferredPanelProps {
  /** The selected tab id. Changing it starts a swap. */
  tab: string;
  /** Renders the body for a tab. Called with the COMMITTED tab, not `tab`. */
  children: (tab: string) => JSX.Element;
  /**
   * Placeholder shown while a deferred swap is in flight. Shape it like the content it stands in
   * for — see `ui/Skeleton.tsx`.
   *
   * Called with the INCOMING tab, so one page can hand a table skeleton to its table tab and a
   * card-grid skeleton to its card tab.
   */
  skeleton: (tab: string) => JSX.Element;
  /**
   * Tabs known to be expensive, deferred from the very first visit.
   *
   * Without this the gate self-calibrates but always costs one janky switch: a panel is only known
   * to be heavy once it has been mounted and counted. Naming the one or two panels a page already
   * knows are heavy closes that gap.
   *
   * Do not list a panel here speculatively — an unnecessary entry is exactly the artificial delay
   * the measurement exists to avoid.
   */
  heavy?: string[];
  class?: string;
}

/**
 * DeferredPanel — lets the tab indicator finish moving before an expensive panel mounts, with a
 * skeleton holding the space in between.
 *
 * ── The problem ──────────────────────────────────────────────────────────────
 *
 * A tab click did two things on one frame: start the indicator's 300ms slide, and synchronously
 * mount the incoming panel. On `/dashboards/boards` → Charts that panel is ~3,000 nodes and
 * thirteen chart plates, and the measured result was a main thread unavailable for a **275ms**
 * stretch out of a 300ms animation. The slide had nowhere to run.
 *
 * Half the fix is in `SegmentedTabs`: the travel rides `translate`, which the compositor ticks, so
 * the slide itself no longer needs the main thread. But the PANEL still jump-cuts into place after
 * a visible stall, and the page still freezes mid-gesture. This is the other half.
 *
 * ── The mechanism ────────────────────────────────────────────────────────────
 *
 * On a deferred swap the old panel unmounts immediately, a skeleton takes the space for `GATE_MS`,
 * and the real panel mounts after. So the expensive work lands on a frame where nothing is
 * animating, and the reader sees the indicator arrive, a placeholder shaped like the answer, then
 * the answer.
 *
 * ── Why the gate is measured and not unconditional ───────────────────────────
 *
 * Most panels in this console mount in under a frame. Holding those behind a 300ms skeleton would
 * trade a real 12ms cost for a fake 300ms one on the majority of switches — the UI would measure
 * faster and *feel* slower, which is the wrong trade and the opposite of what this is for.
 *
 * So a panel is deferred only once it has been observed to be large: its node count is recorded on
 * first mount and compared against `HEAVY_NODES`. The record is per-instance, which scopes it to the
 * tab group that owns it and lets it re-calibrate if the data behind a panel changes size.
 *
 * A pleasant property of measuring rather than declaring: on a machine fast enough that nothing
 * stalls, nothing is ever gated.
 *
 * ── Reduced motion ───────────────────────────────────────────────────────────
 *
 * `prefers-reduced-motion` disables the gate outright. Someone who has asked for less motion has
 * not asked to be shown a placeholder for 300ms while an animation they cannot see plays out — the
 * honest reading of that setting is "swap immediately", and `SegmentedTabs` already drops the slide
 * via `motion-reduce:transition-none`, so there is nothing left to wait for.
 *
 * ── Why this is not `Loading` / a transition ─────────────────────────────────
 *
 * v2 offers a suspension boundary (`Loading`) and it is the wrong tool: a boundary shows its
 * fallback while an async READ is pending, and nothing here is async. The panel is expensive to
 * MOUNT, synchronously, and a boundary has nothing to suspend on. Worse, wrapping the panel in one
 * would then also catch the panel's own data reads, so a tab that fetches would show this
 * placeholder for the fetch as well and the two delays would compound invisibly. The gate is a
 * timer because the thing being waited for is a CSS animation, which is not a promise.
 */
export const DeferredPanel: Component<DeferredPanelProps> = (props) => {
  /**
   * The tab whose content is actually rendered.
   *
   * `null` until the first commit, so the FIRST paint is a skeleton too, not just a switch. That is
   * the behaviour the console wants: a page arrives showing the shape of its answer and fills in,
   * rather than blocking its own first frame on the heaviest thing it contains. It also means the
   * skeleton is what the prerendered HTML carries, which is what lets the pure-CSS tab control work
   * before any JavaScript has run.
   */
  const [committed, setCommitted] = createSignal<string | null>(null);
  /**
   * The incoming tab while the skeleton holds the space; null when settled.
   *
   * Starts at `null`, not `props.tab`: seeding it from the prop was an untracked read in the
   * component body (`STRICT_READ_UNTRACKED` under 2.0), and it bought nothing — `gate()` already
   * falls back to the live `props.tab` while nothing is committed, which is the first paint.
   */
  const [pending, setPending] = createSignal<string | null>(null);

  /** Observed node count per tab id. See `HEAVY_NODES`. */
  const sizes = new Map<string, number>();
  let panelEl: HTMLDivElement | undefined;

  /**
   * Read directly rather than through a signal.
   *
   * The value is only consulted at the moment of a swap, and a media-query listener would exist
   * solely to keep a cached copy fresh for a reader that always re-reads anyway.
   */
  const reducedMotion = (): boolean =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const shouldDefer = (next: string): boolean => {
    if (reducedMotion()) return false;
    if (props.heavy?.includes(next)) return true;
    const seen = sizes.get(next);
    return seen !== undefined && seen > HEAVY_NODES;
  };

  /**
   * Record how large the panel CURRENTLY on screen is.
   *
   * Called on the way OUT of a tab, not on the way in, and that ordering is deliberate. Reading
   * straight after `setCommitted` would depend on whether the renderer had already flushed — v2
   * batches more aggressively than v1, not less — so the count could be taken against the outgoing
   * panel's DOM and attributed to the incoming tab. Recording what is demonstrably on screen right
   * now cannot be fooled by render timing.
   *
   * The cost is that a heavy panel is only known to be heavy after it has been visited once and
   * left, which is what `heavy` exists to short-circuit for the panels a page already knows about.
   *
   * Node count rather than elapsed mount time, for the same batching reason: a timer around
   * `setCommitted` reads ~0ms whenever the render is deferred, a false negative that would silently
   * disable the gate. Counting is cheap — ~0.3ms for the 3,000-node panel, once per swap.
   */
  const record = (tab: string): void => {
    if (!panelEl) return;
    sizes.set(tab, panelEl.querySelectorAll('*').length);
  };

  /*
   * ── The one place v2's two-phase effect deletes a whole class of bug ─────────
   *
   * v1's version was a single-argument effect that read `props.tab` tracked and then wrapped BOTH
   * of its own signals in `untrack()`, with a comment explaining that reading them tracked would
   * make the effect re-run on its own output. It also opened with a guard — `if (next ===
   * untrack(committed) && untrack(pending) === null) return` — whose only job was to absorb the
   * re-entry that slipped through.
   *
   * In v2 the dependency is the COMPUTE and the writes are the EFFECT, and an effect body does not
   * track: `props.tab` is the only thing that can retrigger this, structurally. So the `untrack`
   * calls and the guard are both gone, and neither can be reintroduced by someone tidying up a
   * `void`-looking read.
   *
   * The ONE read in the effect body that remains is `committed()`, and Solid 2.0 final warns on
   * it (`STRICT_READ_UNTRACKED`: a reactive read in an effect callback never updates). Here that
   * is the intent — a snapshot of what is on screen at the moment of the swap — and moving it
   * into the compute would retrigger this effect on its own `setCommitted`, which is exactly the
   * loop v1's guard existed for. So it is read through `untrack`, which says "snapshot" to the
   * runtime as well as to the reader. `reducedMotion()` is a plain `matchMedia` call, not a
   * signal, and needs nothing.
   *
   * The second argument is also the previous computed value, which is where the "first run"
   * detection could have come from — but `committed() === null` is the truer test and survives a
   * remount, so it is still what selects the initial branch.
   */
  createEffect(
    () => props.tab,
    (next) => {
      const current = untrack(committed);

      /*
       * The very first run: nothing is committed yet, so this is the initial paint rather than a
       * switch. Always hold one gate here regardless of how expensive the panel turns out to be —
       * the point is that the page's first frame is its skeleton, so the shell and the tab row
       * paint immediately instead of waiting on the panel. `INITIAL_MS` is shorter than the switch
       * gate because there is no indicator animation to wait for, only a frame to yield.
       */
      if (current === null) {
        const t = setTimeout(
          () => {
            setPending(null);
            setCommitted(next);
          },
          reducedMotion() ? 0 : INITIAL_MS,
        );
        return () => clearTimeout(t);
      }

      record(current);

      if (!shouldDefer(next)) {
        setPending(null);
        setCommitted(next);
        return;
      }

      // Deferred: drop the outgoing panel now so the skeleton — and only the skeleton — is on
      // screen while the indicator travels.
      setPending(next);
      const timer = setTimeout(() => {
        setPending(null);
        setCommitted(next);
      }, GATE_MS);
      /* The RETURN is the cleanup; `onCleanup` is not available inside a v2 effect. A swap
         interrupted by a third tab click therefore clears this timer before the next run sets its
         own, which is the behaviour v1 got from `onCleanup` in the same position. */
      return () => clearTimeout(timer);
    },
  );

  /** What the skeleton should stand in for, or null once the real panel is on screen. */
  const gate = () => pending() ?? (committed() === null ? props.tab : null);

  /**
   * The wrapper has to be `display: contents` by default.
   *
   * Its predecessor was `props.children(tab)` called directly in the page, so the panel's own root
   * was a direct child of the page's `flex flex-col` column and inherited that column's sizing.
   * Introducing this component put a plain block `<div>` in between, and a block div fills its
   * inline axis — so `/explore/sql`, whose content is naturally narrower than the column, suddenly
   * stretched to 100%. Reported as a bug, and correctly: nothing about deferring a mount should
   * change how the panel lays out.
   *
   * `display: contents` removes this element from the layout tree entirely, so the children become
   * flex items of the page's column again and the geometry is exactly what it was before the gate
   * existed. A caller that genuinely wants a box can pass `class` — that opts out, because a class
   * carrying `display` or padding needs a real element to hang it on.
   *
   * `ref` still works: `display: contents` affects layout, not the DOM, so the node measurement in
   * `record()` reads its subtree as before.
   */
  return (
    <div ref={panelEl} class={props.class ?? 'contents'}>
      {/*
        BOTH `Show`s are `keyed`, which is what lets the non-null assertions go.

        v1 wrote `fallback={props.children(committed()!)}` and relied on Solid re-evaluating that
        prop when `committed` changed. It works, and it hides the intent: what is wanted is "a new
        committed tab is a NEW PANEL", i.e. a remount on identity change, which is exactly `keyed`.
        Keyed also hands the callback the RAW value instead of an accessor, so the child of each
        branch is `props.skeleton(tab)` / `props.children(tab)` with nothing to unwrap and nothing
        to assert.

        The unkeyed default would be wrong in both places, and silently: the callback runs once and
        is then held across every truthy value, so a second deferred swap would re-show the FIRST
        incoming tab's skeleton, and a committed change would leave the previous panel on screen.
        v1 escaped that only because `pending` passes through `null` between swaps.
      */}
      <Show
        when={gate()}
        keyed
        fallback={
          <Show when={committed()} keyed>
            {(tab) => props.children(tab)}
          </Show>
        }
      >
        {(tab) => (
          // The skeleton fades in rather than cutting. It is on screen for only ~300ms, and a
          // placeholder that hard-cuts in and hard-cuts out draws more attention than the content
          // it is standing in for. `fade-in` alone, with no travel: the real panel arrives at the
          // same position, so a slide here would mean two different entrances for one swap.
          <div class="animate-in fade-in duration-200 motion-reduce:animate-none">{props.skeleton(tab)}</div>
        )}
      </Show>
    </div>
  );
};
