import type { Component } from 'solid-js';
import { Show, createEffect } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

/**
 * Checkbox and Radio — two exports, ONE row, and the file name says so.
 *
 * ── Why they are one file ─────────────────────────────────────────────────────
 *
 * They differ by a glyph and by their semantics, not by their silhouette: both are a 22px circle in a
 * 44px row with an `sr-only` input inside its own `<label>`. Writing that twice is the failure this
 * repo has already paid for — "the same look written twice is a claim that stops being true", measured
 * on a hand-written `<label>` carrying a copy of `Button`'s class list that had drifted out of
 * alignment with the pill beside it. So the row is `ChoiceRow` below, once, and the two exports pass
 * it a different indicator.
 *
 * ── Provenance: this is iOS's MULTI-SELECT CIRCLE, not macOS's checkbox ────────
 *
 * The sharpest finding of the whole platform review (`docs/design-language.md` §7): **iOS has no
 * checkbox and no radio button.** Both live under the *macOS* section of Apple's Toggles page. iOS
 * expresses a boolean as a switch in a list row, a checkmark on a selected row, or a filled/unfilled
 * CIRCLE in a multi-select list; one-of-N is a segmented control, a picker, or a list with a trailing
 * checkmark.
 *
 * An admin console needs real multi-select checkboxes — a table header's select-all has no other
 * shape — so the vocabulary had to come from somewhere, and taking it from the iOS multi-select circle
 * rather than the macOS rounded rectangle buys three things at once: §1's shape rule survives intact
 * (every control here is `rounded-full`), it agrees with Konsta's own iOS theme
 * (`w-5.5 h-5.5 rounded-full border`), and it is a real iOS control rather than a ported desktop one.
 *
 * A rounded-rect checkbox would have been the FIRST square interactive control in this app. That is
 * the whole argument.
 *
 * ── `sr-only`, never `hidden` ─────────────────────────────────────────────────
 *
 * Konsta's Checkbox uses `input: 'hidden'` where its own Radio uses `sr-only`. That inconsistency is
 * an accessibility defect on its Checkbox side — `display: none` removes the input from the
 * accessibility tree and from the tab order, leaving a div that a keyboard cannot reach and a screen
 * reader cannot name — and it is not copied here. Both are `sr-only`.
 *
 * The input is INSIDE its `<label>`, which is not merely shorter than `id`/`for` plumbing: CLAUDE.md
 * records five controls in this repo whose `<label for>` pointed at an `sr-only` input declared at the
 * far end of its section, so the keyboard's focus stop landed at the end of the page with nothing
 * visible when it got there. A wrapped input cannot drift away from its label, so the ring can be a
 * plain `peer-focus-visible:` on the circle drawn beside it.
 *
 * ── 44px, and where it comes from on each platform ────────────────────────────
 *
 * Apple states 44×44pt. Android states a 48dp minimum touch target and draws its own selection rows at
 * 48dp. This app's floor is 44, so the row is `min-h-11` and the LABELLED form reaches it by being a
 * row — the text is part of the target, which is the point of a list row.
 *
 * The bare form (no `label`: a table header's select-all, a cell) has no row to grow into, so the
 * `<label>` becomes a 44px grid cell centred on the 22px circle. That is the box changing size, which
 * `.touch-44` exists to avoid — but `.touch-44` is the wrong tool twice over here: it is scoped below
 * `sm` (so a table on a 700px tablet would get nothing), and for a bare control the box IS the target
 * rather than a visual decision being protected. From `md` it shrinks to 32, because component density
 * follows the INPUT and not the width — Android's `shouldUsePrecisionPointerComponentSizing` — so 44
 * is a thumb's floor and a mouse is allowed the smaller box.
 *
 * ── One transition trap this file must not step in ────────────────────────────
 *
 * Nothing that wears `text-text-primary`/`-secondary`/`-muted` may declare its own
 * `transition-property`: the stylesheet gives those three a `transition: color 0.3s` SHORTHAND after
 * Tailwind's utilities, so it wins on source order and resets the property list — which is how
 * `TextField`'s floating label ended up computing `transitionProperty: color` with every class in its
 * list looking correct. Here the animated elements are the circle and the glyph, neither of which
 * carries a theme-bound text class, and the label text carries no transition at all.
 *
 * ── Selection is CSS, not a re-render ─────────────────────────────────────────
 *
 * Every pixel that changes on a CLICK is a `peer-checked:`/`peer-indeterminate:`/`has-[:disabled]:`
 * variant — the convention in `docs/tailwind-v4-features.md` §21, and it matters more here than it
 * looks. Under Solid 2 an update that touches a pending async read is HELD until it settles, so on a
 * page where ticking a row feeds a query, a class swapped in JS lands when the RPC returns: the control
 * renders perfectly in every screenshot and is late on every click. The browser already holds
 * `:checked`, so nothing has to be moved onto the DOM by a render.
 *
 * The one thing that cannot be CSS is `indeterminate`, which is a DOM property with no attribute — so
 * it is set in an effect and everything downstream of it is still a variant.
 */

type ChoiceRowProps = {
  /** Rendered beside the control. Omit for a bare control — a table header, a cell. */
  label?: JSX.Element;
  /** A second line under the label, for the consequence of the choice. */
  description?: JSX.Element;
  /** Reaches the input; the row's own dimming comes back off it through `has-[:disabled]:`. */
  disabled?: boolean;
  /** Required when there is no visible `label`, or the control announces as unnamed. */
  'aria-label'?: string;
  class?: string;
};

/**
 * The shared row: `<label>` → `sr-only` input → indicator → text. Not exported; `Checkbox` and
 * `Radio` are the surface, and a third caller would mean a third semantics nobody has named.
 */
const ChoiceRow: Component<
  ChoiceRowProps & {
    input: JSX.Element;
    indicator: JSX.Element;
  }
> = (props) => (
  <label
    class={cn(
      'cursor-pointer select-none',
      /* Disabled is a state the input already holds, so it is read off the input rather than passed
         down twice. */
      'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50',
      /* The two forms declare their own `display`, and the branch has to include it rather than
         overriding a shared `flex`: two display utilities in one class list are decided by their order
         in the GENERATED sheet, not by the order they are written here, so `flex grid` is a coin toss
         that happens to land the same way every build. */
      props.label === undefined
        ? /* Bare: the label IS the target. `grid place-items-center` rather than flex so the 22px
             circle is centred on both axes of the 44px cell with no extra classes. */
          'grid size-11 shrink-0 place-items-center md:size-8'
        : 'flex min-h-11 items-center gap-3 md:min-h-8',
      props.class,
    )}
  >
    {props.input}
    {props.indicator}
    <Show when={props.label !== undefined}>
      {/* `min-w-0` so a long label truncates or wraps inside its column instead of pushing the
          control out of the row — the row is often inside a card that is already at its width. */}
      <span class="min-w-0 flex-1">
        <span class="block text-17 text-text-primary md:text-sm">{props.label}</span>
        <Show when={props.description !== undefined}>
          <span class="mt-0.5 block text-sm text-text-muted md:text-xs">{props.description}</span>
        </Show>
      </span>
    </Show>
  </label>
);

/**
 * The indicator's shared class list — a 22px circle, its border mixed off `--text-primary` so it
 * inverts with the theme for free rather than needing an entry in the `html.dark` block. A
 * `border-black/20` would have needed one, and an UNLISTED variant there measures as invisible on a
 * dark surface with a green build, which is the failure mode that block exists to document.
 *
 * `size-5.5` is 22px on the spacing scale (`calc(var(--spacing) * 5.5)`), not an arbitrary bracket, so
 * it moves with `--spacing` like everything else. Verified in the built sheet rather than assumed: v4's
 * numeric scale is dynamic but not unlimited, and a step it declines to emit is a class that silently
 * does nothing — here it would leave the circle at the size of its own border.
 */
const CIRCLE =
  'grid size-5.5 shrink-0 place-items-center rounded-full border-2 transition-colors duration-150 ' +
  'border-[color-mix(in_oklab,var(--text-primary)_28%,transparent)] ' +
  'peer-checked:border-primary ' +
  /* The ring is on the CIRCLE and keyed off the input's `:focus-visible`, so the keyboard gets a ring
     where the control is drawn and a mouse click gets none. `ring-offset-2` with a transparent offset
     colour leaves a 2px gap of whatever the row sits on rather than punching a card-coloured hole. */
  'peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 peer-focus-visible:ring-offset-2 ' +
  'peer-focus-visible:ring-offset-transparent motion-reduce:transition-none';

/**
 * Both indicator marks stack in the circle's single grid cell rather than flowing as two rows, and
 * each is always present so the change has something to transition — `display: none` would make it a
 * hard cut.
 *
 * `scale-0` at rest, and the variant that grows it lives on the CIRCLE rather than here. That is not a
 * style choice: `peer-*` compiles to a SIBLING combinator (`.peer:checked ~ &`), and a mark is a
 * DESCENDANT of the circle, not a sibling of the input — so `peer-checked:scale-100` written on the
 * mark itself is a selector that can never match. It is the same trap CLAUDE.md records for a
 * `peer-checked:` class on a span inside a label. The circle therefore reaches its own marks with
 * `peer-checked:[&>[data-mark=…]]:`, which is explicit about which mark and cannot be widened by a
 * caller's `label` content the way a `group-has-[:checked]` on the row could.
 */
const MARK = 'col-start-1 row-start-1 scale-0 transition-transform duration-150 motion-reduce:transition-none';

export const Checkbox: Component<
  ChoiceRowProps & {
    checked: boolean;
    /**
     * Called with the value the box should take NEXT, not with the event — the same signature as
     * `Toggle`, and load-bearing for the same reason: a caller writing `onChange={() => set(!on())}`
     * reads a signal that may not have flushed, so two flips in one tick both compute the same next
     * value and the second is a no-op. Receiving the value means the caller writes `onChange={set}`.
     */
    onChange: (checked: boolean) => void;
    /**
     * The third state a table header needs: some rows selected, not all. It is a DOM property with no
     * attribute, so it is set in an effect below — `indeterminate={true}` in JSX would compile to an
     * attribute the browser ignores. It also overrides `checked` visually, which is what "some" means.
     */
    indeterminate?: boolean;
    name?: string;
    value?: string;
  }
> = (props) => {
  let input!: HTMLInputElement;

  /* Two-argument form: the first function is the only thing tracked, so this re-runs on
     `indeterminate` alone and does not re-read the element. */
  createEffect(
    () => props.indeterminate ?? false,
    (v) => {
      input.indeterminate = v;
    },
  );

  return (
    <ChoiceRow
      label={props.label}
      description={props.description}
      class={props.class}
      input={
        <input
          ref={input}
          type="checkbox"
          class="peer sr-only"
          /* Both forms, and neither derives the other — the reasoning `SegmentedTabs` spells out at
             length. The PROPERTY is what `:checked` matches at runtime, and every visual state below
             is a `peer-checked:` variant, so without it the circle stops tracking the selection the
             moment it changes. `defaultChecked` reflects the ATTRIBUTE, which is the only thing a
             serialised document carries — this app prerenders, so without it a first paint shows an
             empty circle for a box that is checked. */
          checked={props.checked}
          defaultChecked={props.checked}
          disabled={props.disabled}
          name={props.name}
          value={props.value}
          aria-label={props['aria-label']}
          onChange={(e) => props.onChange(e.currentTarget.checked)}
        />
      }
      indicator={
        <span
          aria-hidden="true"
          class={cn(
            CIRCLE,
            'peer-checked:bg-primary peer-indeterminate:border-primary peer-indeterminate:bg-primary',
            /* "Some" beats "all": a control that is somehow both draws the dash alone, never a check
               with a bar through it. That is decided by the order of the two rules in the GENERATED
               sheet and not by the order they are written here — verified in the built CSS, where
               `peer-indeterminate:…:scale-0` follows `peer-checked:…:scale-100`. Worth re-checking if
               Tailwind's variant ordering ever moves, since the failure is a look and not an error. */
            'peer-checked:[&>[data-mark=check]]:scale-100',
            'peer-indeterminate:[&>[data-mark=check]]:scale-0',
            'peer-indeterminate:[&>[data-mark=dash]]:scale-100',
          )}
        >
          {/* 16px inline, because `.material-symbols-outlined` declares `font-size: 24px` and that WINS
              over the `text-[20px]` utility `Icon`'s `size` prop emits — the intended look for the
              app's icons, and a nuisance for a glyph inside a 22px box. */}
          <Icon name="check" data-mark="check" class={cn(MARK, 'text-white')} style={{ 'font-size': '16px' }} />
          {/* A 10×2 bar rather than a second glyph: it costs no font coverage, and a `remove` glyph at
              16px has a thinner stroke than the check beside it, which reads as a rendering fault. */}
          <span data-mark="dash" class={cn(MARK, 'h-0.5 w-2.5 rounded-full bg-white')} />
        </span>
      }
    />
  );
};

/**
 * Radio — the same circle with a filled dot.
 *
 * ── Read this before reaching for it ─────────────────────────────────────────
 *
 * iOS has no radio button either, and for one-of-N its answers are a **segmented control** when the
 * options are few, a picker or menu when they are many, and a list with a trailing checkmark when they
 * need description text. So for **five or fewer visible options `SegmentedTabs` is the more
 * iOS-correct control**, and `Select` (which presents an `ActionSheet` on a phone) is the answer for
 * many. This exists for the case those two cannot cover: a small set where each option needs a
 * sentence explaining what it does, which is a shape an admin console genuinely has.
 *
 * `ChoiceCards` in `SettingsShell` is a fourth answer and NOT a radio group, deliberately — it is
 * `aria-pressed` buttons, because a radio group cannot autosave: a screen reader has to select an
 * option in order to read it out.
 */
export const Radio: Component<
  ChoiceRowProps & {
    checked: boolean;
    /**
     * Fires when this option BECOMES selected, and takes no argument — unlike `Checkbox`'s. A radio's
     * `change` event only fires on the way in, so a `(checked: boolean)` signature here would hand the
     * caller a parameter that is always `true` and imply an un-select that the platform never sends.
     * De-selection happens when a sibling is chosen.
     */
    onChange: () => void;
    /** The group. Radios without a shared `name` are unrelated controls and arrow keys will not move between them. */
    name: string;
    value?: string;
  }
> = (props) => (
  <ChoiceRow
    label={props.label}
    description={props.description}
    class={props.class}
    input={
      <input
        type="radio"
        class="peer sr-only"
        /* Both forms, for the reason `Checkbox` above spells out. */
        checked={props.checked}
        defaultChecked={props.checked}
        disabled={props.disabled}
        name={props.name}
        value={props.value}
        aria-label={props['aria-label']}
        onChange={() => props.onChange()}
      />
    }
    indicator={
      <span aria-hidden="true" class={cn(CIRCLE, 'peer-checked:[&>[data-mark=dot]]:scale-100')}>
        {/* A dot INSIDE the ring, not a filled circle: the ring stays visible when selected, which is
            what distinguishes "one member of a set" from a checkbox's "on" — the two are the same
            silhouette on purpose, so the difference has to be legible at 22px. 10px against 22 is both
            platforms' own ratio. */}
        <span data-mark="dot" class={cn(MARK, 'size-2.5 rounded-full bg-primary')} />
      </span>
    }
  />
);
