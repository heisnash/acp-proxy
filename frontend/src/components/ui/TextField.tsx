import type { Component } from 'solid-js';
import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

interface TextFieldProps extends JSX.InputHTMLAttributes<HTMLInputElement> {
  /**
   * The field's name — and, unless `placeholder` says otherwise, its placeholder too.
   *
   * ONE string for both is the point of this component rather than a convenience: two props for one
   * word is two things to translate, and the pair drifts silently because each looks right on its own.
   */
  label: string;
  /** Leading glyph inside the pill. Optional; a field reads fine without one. */
  icon?: string;
  /** Inline error message. Also turns the pill's border red. */
  error?: string;
  /** A muted line under the pill. Suppressed while `error` is showing — two messages is one too many. */
  hint?: string;
  /**
   * Keep the label's row in the layout while it is invisible, so the field's height NEVER CHANGES.
   *
   * Off by default: an untouched form is nothing but pills, and the label pushes the pill down by its
   * own row the moment there is something to label. That is the cheaper shape for a short form, and
   * the movement is the feedback.
   *
   * Turn it on wherever a height change is a layout change rather than a field growing: a field beside
   * another in a CSS grid row (the second one would sit 22px lower than the first as soon as one is
   * typed into), a field inside a fixed-height card, a row in a list that must not reflow, or a form
   * long enough that the growth would move whatever is under the caret. The label then only fades and
   * rises, which is what `design-lite`'s sign-in screen does and why that page never jumps.
   */
  reserveLabel?: boolean;
}

/**
 * TextField — the label lives in the placeholder until there is something to label.
 *
 * An empty field shows its name as the placeholder and nothing above it. Type into it and the name
 * floats to a small label above the pill, so the reader can still see what they filled in. Migrated
 * from `design-lite`'s `/account` screen, where the pattern is CSS-only; this is the same mechanism.
 *
 * ── Why it is worth having, next to `Input` ───────────────────────────────────
 *
 * `Input` is the general field: a permanent label above the pill, which is right for a long form where
 * the reader scans labels to find the field they want. This one is for SHORT forms — a create dialog,
 * a rename, one or two fields in a panel — where a permanent label spends a line of chrome per field on
 * a word the placeholder has already said. Neither is a replacement for the other, and a form should
 * pick one rather than mix them: two label treatments in one column reads as an accident.
 *
 * ── The mechanism, and why it is CSS rather than a signal ─────────────────────
 *
 * `:placeholder-shown` on the input, reached from the wrapper with
 * `group-has-[:placeholder-shown]/field:`. No state, no `onInput`, nothing to keep in step — and three
 * properties fall out of it for free:
 *
 *   · **an autofilled value counts as content.** `:placeholder-shown` is FALSE when Chrome fills the
 *     field, so the label appears. A signal fed from `onInput` does not fire for autofill, which is how
 *     this pattern usually ends up showing a placeholder over a filled field;
 *   · **a field that ships with a `value` shows its label from the first paint**, because there IS
 *     something to label. That is the rule working rather than a special case;
 *   · **it works before the bundle has hydrated anything** — which is worth more in v2 than it was in
 *     v1, because this app prerenders its shell. A prerendered form is interactive-looking well before
 *     hydration, and a JS-driven floating label would sit in the wrong place for that whole window.
 *
 * `group-has-…`, not `peer-…`: the input sits inside the pill, so it is not the label's sibling and no
 * `peer` selector can reach it.
 *
 * ── The label stays in the accessibility tree while it is invisible ───────────
 *
 * The collapsed state is `height: 0` + `opacity: 0`, NOT `hidden` — so the wrapping `<label>` still
 * names the input for a screen reader at every moment, including while the name is only visible as a
 * placeholder. `display: none` here would leave the field named by its placeholder alone, which is a
 * name that vanishes the moment it is most needed. The icon is `aria-hidden` (see `Icon`), so the glyph
 * name it renders as text is excluded from the accessible name.
 *
 * ── `transition-[…]!`, and `color` in the list — both are load-bearing ────────
 *
 * `styles/index.css` gives the three theme-bound text utilities a colour crossfade so text does not
 * snap during a theme change:
 *
 *     .text-text-primary, .text-text-secondary, .text-text-muted { transition: color 0.3s ease; }
 *
 * That is the SHORTHAND, so it resets `transition-property` — and it is a plain class selector written
 * after Tailwind's utilities, so it wins on source order against an equally specific
 * `transition-[height,margin,opacity]`. Measured on this very label: `transitionProperty` computed as
 * `color`, the height jumped with no animation, and every other declaration looked correct. Nothing in
 * the gate can see it. The stylesheet is byte-identical in v2, so this is not history — it is live.
 *
 * So the utility carries `!`, and `color` is IN the list rather than displaced by it — otherwise fixing
 * the height animation would silently delete the crossfade this label is supposed to have. The rule to
 * carry away is general: **in this template, an element that wears `text-text-*` cannot declare its own
 * `transition-property` without `!`.** Colour-only transitions (`transition-colors`, as on the icon
 * below) are unaffected, which is why this has stayed hidden.
 *
 * ── A collapsed label puts the pill FLUSH against its container's top edge ────
 *
 * Which matters in a scroll container: the pill's focus ring is `0 0 0 2px`, i.e. it paints 2px
 * OUTSIDE the pill, and with the label collapsed there is nothing above the pill to give it that
 * room. In `Modal` the body is `overflow-y-auto`, so the top of the ring was cut clean off —
 * measured with pill top and clip top both at y=433. `Modal` reserves 8px on both axes
 * (`-my-2 py-2` beside the pre-existing `-mx-6 px-6`) and the note there has the mechanism.
 *
 * The general form, for anywhere else this component is dropped: **a clipping ancestor needs ~8px
 * of slack in the axis it clips**, or the ring loses whichever side is flush. It reads as this
 * component being too short, because the clipped side is the one with no label above it — which is
 * exactly how it was first reported.
 *
 * ── Height, and the one thing to check when copying this ──────────────────────
 *
 * `height` animates between two explicit lengths because `auto` does not interpolate, and
 * `interpolate-size`/`calc-size()` are Chrome 129+ while `build.cssTarget` pins the floor at chrome111.
 * The expanded length is DERIVED from the same two theme tokens the type comes from
 * (`calc(var(--text-sm) * var(--text-sm--line-height))` = 1.25rem), so a theme that changes `text-sm`
 * carries the label's row with it instead of leaving a hard-coded 20px behind. `overflow-clip` makes a
 * label that wraps to two lines clip rather than spill out of a zero-height box.
 */
export const TextField: Component<TextFieldProps> = (props) => {
  /*
   * `placeholder` is CONSUMED here, not forwarded — the input below writes its own. That is why this
   * is `omit` and not a plain spread of `props`: the fallback in the `placeholder` attribute would be
   * overwritten by the caller's `undefined` if `props` were spread wholesale, and
   * `:placeholder-shown` would then match a field with content in it.
   */
  const rest = omit(props, 'label', 'icon', 'error', 'hint', 'reserveLabel', 'class', 'placeholder');

  return (
    <div class={cn('group/field', props.class)}>
      <label class="block">
        <span
          class={cn(
            'block overflow-clip text-sm font-medium text-text-secondary',
            /* No global transition damper in this sheet, so the guard is per-component. */
            'motion-reduce:transition-none',
            props.reserveLabel
              ? /* Reserved: the row is always there, so only the fade and a 4px rise move. */
                'mb-1.5 transition-[opacity,translate,color]! duration-200 ease-out ' +
                'group-has-[:placeholder-shown]/field:-translate-y-1 ' +
                'group-has-[:placeholder-shown]/field:opacity-0'
              : /* Default: the row itself collapses, so the pill sits where a bare pill would. */
                'mb-1.5 h-[calc(var(--text-sm)*var(--text-sm--line-height))] ' +
                'transition-[height,margin,opacity,color]! duration-200 ease-out ' +
                'group-has-[:placeholder-shown]/field:mb-0 ' +
                'group-has-[:placeholder-shown]/field:h-0 ' +
                'group-has-[:placeholder-shown]/field:opacity-0',
          )}
        >
          {props.label}
        </span>

        {/* The WRAPPER owns the surface and the focus ring; the input inside is transparent and
            borderless. Putting both on one element stacks two rings — the house rule in CLAUDE.md.
            The utilities are `Input`'s, value for value, so the two primitives are indistinguishable
            in one form; `bg-white/70` and `border-white/80` are both listed in the `html.dark` block,
            which is what makes this invert with no per-mode JavaScript. `group` (unnamed) is here so
            the icon can tint on focus without reaching for the outer `group/field`. */}
        <span
          class={cn(
            'group flex items-center gap-2.5 rounded-full border bg-white/70 px-4 py-2.5',
            'backdrop-blur-md transition-all duration-200',
            'border-white/80 focus-within:border-[rgba(var(--primary-rgb),0.3)]',
            'focus-within:shadow-[0_0_0_2px_rgba(var(--primary-rgb),0.15)]',
            props.error && 'border-red-500/50 focus-within:shadow-[0_0_0_2px_rgba(239,68,68,0.15)]',
          )}
        >
          <Show when={props.icon}>
            {(icon) => (
              <Icon
                name={icon()}
                size="sm"
                class="shrink-0 text-text-muted transition-colors group-focus-within:text-primary"
              />
            )}
          </Show>
          <input
            class={cn(
              'w-full min-w-0 appearance-none border-none bg-transparent text-text-primary',
              /* `outline-hidden`, which v4 split apart from its `…-none` sibling: the sibling
                 sets `outline-style: none` outright, while this one paints a transparent outline
                 and so KEEPS a real one in forced-colors mode. That matters at every one of the
                 17 sites v1 wrote the sibling at, and here specifically: the wrapper draws this
                 field's focus ring as a box-shadow, box-shadows are dropped in forced colors,
                 and the result is a Windows High Contrast reader with no focus indicator at all.
                 One declaration, not two: the base applies at every state, so v1's extra
                 `focus:` copy of it could never change anything. `focus:ring-0` stays — that one
                 cancels a ring rather than an outline. */
              'outline-hidden placeholder:text-text-muted/70 focus:ring-0',
            )}
            /*
             * `||`, not `??`. An explicit `placeholder=""` would make `:placeholder-shown` never match,
             * so the label would be stuck open over an empty field — the one way to break this
             * component from the outside. An empty string falls back to the label like an absent one.
             */
            placeholder={props.placeholder || props.label}
            {...rest}
          />
        </span>
      </label>

      <Show when={props.error}>
        {(error) => <span class="mt-1.5 block text-xs text-red-500">{error()}</span>}
      </Show>
      <Show when={props.hint && !props.error}>
        {(hint) => <span class="mt-1.5 block text-sm text-text-muted">{hint()}</span>}
      </Show>
    </div>
  );
};
