import type { Component } from 'solid-js';
import { cn } from '@/lib/utils';

interface ToggleProps {
  checked: boolean;
  /**
   * Called with the value the switch should take NEXT, not with the event.
   *
   * That signature is load-bearing under v2's batching. A caller writing
   * `onChange={() => setOn(!on())}` reads a signal that may not have flushed yet, so two
   * flips dispatched in one tick both compute the same "next" and the second is a no-op.
   * Receiving the value means the caller writes `onChange={setOn}` — nothing to read back.
   */
  onChange: (checked: boolean) => void;
  /**
   * The switch's accessible NAME — a string, or the id of the element that already displays it.
   *
   * **Required in practice, even though the type says otherwise.** A `role="switch"` with no name is
   * announced as an anonymous control, so a settings page of them reads as a column of nameless
   * switches. See the last paragraph for why the type does not enforce it.
   *
   * ── Found twice, in two projects, by two DOM measurements — and never propagated ────
   *
   * The `agentx` console found it first and fixed it there, measuring **34 call sites, 4 of which were
   * passing `aria-label` and getting nothing** — because `ToggleProps` declared four props, the
   * `<button>` received no spread, and **an unknown attribute on a component's explicit props
   * interface is not a compile error**, so those four labels were silently discarded. The other 30 were
   * never labelled at all. It was found only because a sibling agent wrote an assertion against
   * `[role="switch"][aria-label="…"]` — an element that could not have existed. No gate could see it:
   * `tsc`, the build and `check-css` were all green, and the switch looks and behaves correctly.
   *
   * That fix carried an instruction to copy it back here. **Nobody did**, so it was found a second time,
   * in `simground`, out of the CDP accessibility tree: `switch checked="false" name=""`. The state was
   * always right — `aria-checked` below is itself a record of that being fixed once — so a screen reader
   * said "switch, off" and never said *what* was off.
   *
   * Both discoveries needed a DOM or accessibility-tree assertion, and neither could have come from
   * reading this file. That is the shape worth carrying: **the defect is an absent attribute, and
   * nothing that inspects source can see an absence.**
   *
   * ── Which of the two props to pass ─────────────────────────────────────────────
   *
   * `aria-labelledby` wherever the call site already renders the label, which is the common case in a
   * settings row: the name then cannot drift from the words on screen, and no second copy of a
   * translated string enters the tree. Use `createUniqueId()` for that id rather than a literal — this
   * panel can be mounted twice, and two elements sharing an id make `aria-labelledby` resolve to
   * whichever the document ordered first, which is a name that is right by accident.
   *
   * `aria-label` is for a switch with no visible label of its own.
   *
   * Optional rather than required because making it required would break every existing call site
   * across five apps in one commit — this file is copied byte-for-byte into all of them. The primitive
   * gains the ability first; labelling each app's call sites is separate, reviewable work. **A `Toggle`
   * with neither prop is still a defect**; it simply is not a compile error yet.
   */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  onClick?: (e: MouseEvent) => void;
  disabled?: boolean;
}

/**
 * Toggle — the single app-wide switch (w-12 h-7 track, primary fill when on, a white size-5
 * thumb sliding left-1 ↔ left-6). Using one component everywhere is deliberate: hand-rolled
 * switches drift in size and off-state colour, which reads as inconsistency across settings
 * pages.
 *
 * Stops propagation so a switch inside a clickable row doesn't also trigger the row's own
 * handler.
 *
 * ── The next value is computed from `props`, not read back from a store ───────
 *
 * `props.checked` is what the PARENT currently renders, so `!props.checked` is correct even
 * under batching: props are read at click time and the click is its own task. What is not
 * safe is a parent that derives the next value by reading its own signal — see `onChange`.
 */
export const Toggle: Component<ToggleProps> = (props) => {
  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (props.disabled) return;
    props.onClick?.(e);
    props.onChange(!props.checked);
  };

  return (
    <button
      type="button"
      role="switch"
      /*
       * `'true'`/`'false'` STRINGS, not the boolean.
       *
       * v2's JSX types narrowed every enumerated ARIA attribute to its literal values, so
       * `aria-checked={props.checked}` is now a compile error where v1 accepted it. The types
       * are right and the old code was subtly wrong: a `false` boolean on an attribute is
       * usually the signal to REMOVE it, and an absent `aria-checked` makes a `role="switch"`
       * announce with no state at all. Writing the string means the off state says "off".
       */
      aria-checked={props.checked ? 'true' : 'false'}
      /* The name. See `ToggleProps` — the state was always announced and the subject never was. */
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      disabled={props.disabled}
      /*
       * `touch-44`, because the track is 48×28 and the FLOOR is 44.
       *
       * This is the rule CLAUDE.md states for every control whose visual size is deliberately under
       * the floor: the box does not change, a transparent `::before` grows the hit region, and it
       * goes on the element that handles the click — on a wrapper the extra area hits a `div` and
       * does nothing. A switch is 28px tall on purpose (it is a switch, not a button), so the region
       * was the separate decision nobody had made.
       *
       * Found on the lakehouse console's `/settings` phone list, where five of these sit in 44px
       * `InsetRow`s: measured 48×28 with `::before: none`, i.e. ~8px of dead band above and below
       * the switch inside a row that looks tappable everywhere. Byte-identical in every app here, so
       * the fix belongs here rather than at any call site.
       */
      class="inline-flex items-center shrink-0 cursor-pointer touch-44 disabled:opacity-50 disabled:cursor-not-allowed"
      onClick={handleClick}
    >
      {/* The thumb travels on `translate-x`, not on `left`.

          `left` is a layout property: animating it makes the browser recompute layout for
          the pseudo-element every frame instead of handing a transform to the compositor.
          It also cannot be combined with the press squash below, because both would be
          fighting over the same `left` value.

          Timing follows the switch's physics rather than the house default. A switch is a
          thing you flick, so it gets the one piece of overshoot in this console: an
          under-damped curve (the `>1` end point is what makes the cubic-bezier overshoot)
          that carries the thumb a little past the detent and settles back. Apple's guidance
          is to reserve bounce for motion the user's own gesture set going — a toggle is
          exactly that, and it is also the reason nothing else here bounces.

          The track colour crossfades on the house curve with no overshoot; only the position
          bounces, so the fill never flashes past its final tint.

          Verification note: Tailwind v4 compiles `translate-x-*` to the standalone
          `translate` property, NOT to `transform` — the same trap CLAUDE.md records for
          `rotate`. So assert `getComputedStyle(el, '::after').translate` (`0px` → `20px`
          here); `.transform` reads `none` in both states and looks like the travel is
          missing. `transition-transform` does cover it: it expands to `transform, translate,
          scale, rotate`. */}
      <span
        class={cn(
          'relative w-12 h-7 rounded-full transition-colors duration-200 ease-[var(--ease-out-quart)]',
          "after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:size-5 after:shadow",
          'after:transition-transform after:duration-[280ms] after:ease-[cubic-bezier(0.34,1.36,0.64,1)]',
          'motion-reduce:transition-none motion-reduce:after:transition-none',
          props.checked ? 'bg-primary after:translate-x-5' : 'bg-neutral-300 after:translate-x-0',
        )}
      />
    </button>
  );
};
