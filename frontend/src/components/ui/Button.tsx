import type { Component } from 'solid-js';
import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

/** A pill with a label. */
type TextSize = 'sm' | 'md' | 'lg';

/**
 * A circle with a glyph and no label.
 *
 * Named by SIZE ORDER, unlike v1 — where the scale ran `icon-sm` 32, `icon` 40, `icon-md`
 * **44**, `icon-lg` 48, so `md` was larger than `lg` and the one value a phone layout has to
 * hit was the odd name in the middle. Here the four steps ascend, and the touch floor is the
 * top of the scale rather than a footnote inside it.
 */
type IconSize = 'icon-sm' | 'icon' | 'icon-lg' | 'icon-xl';

interface CommonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'active' | 'outline' | 'glass' | 'danger';
  /**
   * Run the SUBMIT ANIMATION and block activation: a spinner in place of `icon`, plus the
   * sweep that `styles/index.css` hangs off `[aria-busy]`.
   *
   * It is a prop rather than something the button infers, because only the caller knows when
   * its work started and finished — `createSubmit`'s `busy()` is the accessor written for it.
   * Leave it off and the button is inert chrome with no motion. See the `aria-disabled` note.
   */
  loading?: boolean;
  /**
   * Render as a `<label for=…>` rather than a `<button>`.
   *
   * For a CSS-only control whose state is a hidden checkbox elsewhere in the document — the side
   * panel on `/columns`. It exists so such a trigger is the SAME component as every other
   * button rather than a hand-written label with a copied class list: the two had already drifted,
   * and the panel button was reported as not vertically centred beside the "New message" button it
   * sits next to. `loading`, `disabled` and `onClick` do not apply to this shape — its activation is
   * the checkbox's.
   */
  htmlFor?: string;
  /** Material Symbols glyph (or a brand icon name — see Icon). */
  icon?: string;
  iconPosition?: 'left' | 'right';
}

/**
 * ONE button, and the type is what keeps it honest.
 *
 * An icon size draws no text, so it MUST carry an accessible name — the union makes that a
 * compile error rather than an audit finding. That guarantee is the one thing v1's separate
 * second, icon-only button component had that a merge could have lost, so it is the first thing the
 * merge reproduces: `<Button icon="menu" size="icon" />` does not typecheck.
 */
export type ButtonProps = CommonProps &
  ({ size?: TextSize } | { size: IconSize; 'aria-label': string });

const variantStyles = {
  primary: 'bg-primary hover:bg-primary/90 text-white shadow-lg shadow-primary/30 hover:shadow-primary/40',
  secondary: 'bg-white/60 hover:bg-white/80 text-text-primary border border-white/50 shadow-sm',
  /* Also the quiet-chrome look v1 spelled `plain` on its second button component: a toolbar
     or header circle that is transparent until hover. The two class lists were identical, so
     the merge needed no new variant for it — which is itself the argument that the second
     component was a duplicate rather than an option. */
  ghost: 'hover:bg-white/40 text-text-muted hover:text-text-primary',
  /* A control that is OPEN or SELECTED — it carries the hover fill permanently, so a
     dropdown trigger does not go quiet the moment the pointer moves into the menu it opened. */
  active: 'text-primary bg-white/50',
  outline: 'border border-primary/30 text-primary hover:bg-primary/10',
  glass:
    'bg-white/40 hover:bg-white/60 backdrop-blur-md border border-white/50 text-text-secondary hover:text-text-primary',
  danger: 'bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/30 hover:shadow-red-500/40',
};

const sizeStyles: Record<TextSize | IconSize, string> = {
  sm: 'px-3 py-1.5 text-sm gap-1.5',
  md: 'px-4 py-2.5 text-sm gap-2',
  lg: 'px-6 py-3 text-base gap-2.5',
  /* 32 — a dense row: a table's overflow menu, a pager arrow, a card header. */
  'icon-sm': 'size-8',
  /* 36 — the chrome default. */
  icon: 'size-9',
  /* 40 — chrome that has to be found without looking for it. */
  'icon-lg': 'size-10',
  /* 44 — the touch minimum, and the height every phone toolbar control in this app lands on
     (`ExpandingSearch`'s `md`, a `SegmentedTabs` `md` row, the settings bar's back circle).
     None of the three smaller steps grows to reach it: a header cluster of 44px circles reads
     as a toolbar of buttons rather than as chrome, so a caller in a thumb zone keeps the small
     box and adds `touch-44`, which grows a transparent `::before` instead. That class has to
     go on THIS element — on a wrapper the extra region hits a `div` and does nothing, which is
     the defect that made v1's entire header cluster untappable at its edges. */
  'icon-xl': 'size-11',
};

/** The four sizes that are SQUARE, so the pill radius makes them a circle. */
const ICON_SIZES = new Set<string>(['icon-sm', 'icon', 'icon-lg', 'icon-xl']);

/**
 * Button — THE button. There is no second one.
 *
 * ── Why one component and not two ─────────────────────────────────────────────
 *
 * v1 shipped this beside an `IconButton`, split by shape: pills here, circles there. The
 * split does not survive contact with the design language, because in it **a control with no
 * text is a circle** — that is a rule about every button, not a second kind of button. So the
 * two files held one `<button>` written twice: two `type="button"`-before-the-spread notes, two
 * focus rings, two press scales, two `disabled:` blocks, and a `variant` list that overlapped
 * on the only look `IconButton` had (its `plain` and this file's `ghost` were the same three
 * utilities). Drift was already visible — only one of them carried `shrink-0`, and only one
 * blocked activation while busy — and drift is the real cost: whoever reaches for the second
 * component gets subtly different mechanics with nothing to warn them.
 *
 * What replaces it is a `size`. An `icon-*` size makes the box square, switches the press dip
 * to the small one, adds `shrink-0`, and — through the props union above — makes `aria-label`
 * a compile error to omit. `variant="ghost"` is the quiet chrome look. Nothing was lost; a
 * file was.
 *
 * ── This is a native `<button>`, and that is the whole Kobalte story here ──────
 *
 * v1 wrapped `@kobalte/core/button`'s `Root`. That primitive exists to make NON-button
 * elements behave like buttons: it adds `role`, `tabindex`, Enter/Space activation and
 * `data-disabled` when you render an `<a>` or a `<div>` as a button. This component never
 * did — every call site rendered a real `<button>` — so all of that machinery resolved to
 * the element's own native behaviour, and removing it changes nothing a user can observe.
 *
 * What it cost: a dependency in the critical path of the most-rendered control in the app,
 * and a `Root` whose prop merging had to be reasoned about on top of ours. What replaces it
 * is `type="button"` written before the spread. That default matters more than the primitive
 * did — a `<button>` inside a `<form>` defaults to `submit`, so without it every ghost
 * button in a dialog would submit the dialog. A caller that wants the browser default passes
 * `type="submit"` and the spread overrides us: spread order is the whole mechanism, and an
 * attribute written after it wins where one written before it loses.
 *
 * The three Kobalte components that were NOT this easy — the dialog, the dropdown and the
 * popover — are rebuilt on the platform in their own files.
 */
export const Button: Component<ButtonProps> = (originalProps) => {
  /*
   * One local alias so the union above does not have to be re-narrowed on every read. The
   * union exists to constrain CALLERS (an icon size demands an `aria-label`); inside the
   * component both arms are the same object, and `size` is simply "one of seven names".
   */
  const props = originalProps as CommonProps & { size?: TextSize | IconSize };

  const rest = omit(
    props,
    'variant',
    'size',
    'loading',
    'icon',
    'iconPosition',
    'class',
    'children',
    'disabled',
    'onClick',
    /* Or the `<button>` branch would spread `htmlFor` onto itself, where it is meaningless, and the
       `<label>` branch would receive it twice. */
    'htmlFor',
  );

  /*
   * An icon size is a SQUARE, so the pill radius makes it a circle — `size-N` sets both axes
   * and the size classes carry no horizontal padding to stretch it.
   *
   * A label-less button at a text size is the bug this guards against: `size="md"` with its
   * label hidden below `sm` kept `px-4 py-2.5`, so an "add" glyph rendered in a 58×46 pill
   * beside a 44px circle. A button with no text has no reason to be wider than it is tall —
   * pass an `icon-*` size and let the shape follow the content.
   *
   * A `Set` membership test rather than v1's four-way `||` chain: the four names now exist
   * once, next to the sizes they name.
   */
  const isIconOnly = () => ICON_SIZES.has(props.size ?? '');

  /**
   * Activation, with the busy state blocking it.
   *
   * ── Both handler forms are dispatched, which v1 got wrong ─────────────────────
   *
   * Solid accepts `onClick={fn}` **and** `onClick={[fn, data]}` — the bound form, which
   * passes `data` as the first argument and exists so a list row does not allocate a closure
   * per item. v1 cast the prop to a function and called it, so the bound form would have
   * thrown `props.onClick is not a function` at click time. Nothing in the consoles
   * used it on a `Button`, so the cast survived; a `<For>` over actions is exactly where
   * someone would reach for it next.
   */
  const handleClick: JSX.EventHandler<HTMLButtonElement, MouseEvent> = (e) => {
    if (props.loading) {
      e.preventDefault();
      return;
    }
    const handler = props.onClick;
    if (!handler) return;
    if (typeof handler === 'function') handler(e);
    else handler[0](handler[1], e);
  };

  /**
   * ── `htmlFor` renders a `<label>`, and why that belongs in THIS component ──────
   *
   * A CSS-only panel or sheet keeps its state in a hidden checkbox, and its trigger has to be a
   * `<label for>` — that is what lets a click toggle the state with no JavaScript at all. Before
   * this, such a trigger was a hand-written `<label>` with a copied class list, and it drifted
   * immediately: `/columns`' predecessor `/labels/colours` had its panel button reported as not vertically centred beside the
   * "New message" button it sits next to, because "the same look" expressed as two class lists is a
   * claim that stops being true. One component, one class list, three elements it can be.
   *
   * `type="button"` and the click handler go with the `<button>` branch — a label has no type, and
   * its activation IS the checkbox's. `loading` is deliberately not wired to it either: a CSS-only
   * control has nothing asynchronous behind it.
   */
  const shared = (): string =>
    cn(
        'inline-flex items-center justify-center font-medium rounded-full',
        /* A circle is a fixed-size FLEX ITEM, and a fixed size does not stop it shrinking —
           `size-8` in a tight toolbar row still gets squeezed into an oval. */
        isIconOnly() && 'shrink-0',
        // `press` replaces `transition-all duration-200 active:scale-95`, and a circle takes
        // `press-sm` instead: the dip is a PERCENTAGE, so the 2% that reads as a depression on
        // a full-width pill is invisible at 32px, where 6% is the same signal. Both land on
        // pointer-DOWN because `:active` does, which is the point — feedback that waits for
        // the click event reads as latency.
        //
        // Three things it fixes. `active:scale-95` is a 5% dip on a full-width pill, which
        // reads as the button flinching rather than depressing — 2% is the same signal at
        // button scale. `transition-all` ran the press-in and the release at one symmetric
        // 200ms, so the press lagged the finger; `press` is 60ms in and 160ms out, which is
        // how a physical button behaves. And `all` meant a `hover:shadow-*` variant animated
        // the shadow on the transform's timing, which is why the primary button's glow
        // trailed the cursor.
        isIconOnly() ? 'press-sm' : 'press',
        'focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30',
        'disabled:pointer-events-none',
        /*
         * A LOADING button is blocked but must not look disabled.
         *
         * `disabled:opacity-50` dimmed the whole control to half — including the spinner and
         * the sweep — so a request in flight read as "unavailable" rather than "working",
         * which is the opposite of the point. The dim is for a button the reader cannot use
         * yet; a busy one is at full strength and says so with motion instead.
         *
         * The exception is a `button[aria-busy='true']:disabled` rule in styles/index.css
         * rather than a class swapped here, so that EVERY pixel of the in-flight look hangs
         * off the one attribute (`aria-busy`) — the sweep, the clipping, the pointer block
         * and now the opacity. A ternary here would have been a second owner of the same
         * state, and the two can disagree: `disabled:opacity-100` reached the class list only
         * when `loading` was true, so anything that set `aria-busy` without going through this
         * prop got the dim back. See "PureCSS first" in docs/tailwind-v4-features.md §21.
         */
        'disabled:opacity-50',
        variantStyles[props.variant || 'primary'],
        sizeStyles[props.size || 'md'],
        props.class,
    );

  /* The three shapes below are ONE function, called inside whichever element wins — JSX is eager, so
     a `const` holding them would build one node set and insert it into two places. */
  const inner = (): JSX.Element => (
    <>
      {/*
        Three shapes, and they are mutually exclusive — which they were NOT.

        A leading-icon `Show` and an icon-only `Show` both fired for an `icon-*` size with an `icon`,
        so such a button drew its glyph TWICE. It sat there unnoticed in v1 because nothing passed an
        icon size there — every circle was the second button component this one absorbed — and
        because `Icon` drew from an attribute at the time, so even a duplicate left `textContent`
        empty. The first call site to want a circle found it immediately, reading `"addadd"`.

        The spinner REPLACES the `icon` prop — and only the prop. A glyph passed as a CHILD is part
        of the label as far as this component is concerned, so `loading` cannot hide it and the
        button draws both: measured `"progress_activityhow_to_regRequest approval"` on lakehouse's
        policy simulator, a spinner and a stamp side by side. Pass icons via `icon=`, never as
        children, or the busy state has two glyphs.
      */}
      <Show when={props.loading}>
        <Icon name="progress_activity" class="animate-spin" size="sm" />
      </Show>
      {/* The glyph comes from `Show`'s accessor, so the three `props.icon!` assertions v1 needed are
          gone — `icon()` is a `string` because the guard IS the narrowing. */}
      <Show when={!props.loading && isIconOnly() ? props.icon : undefined}>
        {(icon) => <Icon name={icon()} size={props.size === 'icon-sm' ? 'sm' : 'md'} />}
      </Show>
      <Show when={!isIconOnly()}>
        <Show when={!props.loading && props.iconPosition !== 'right' ? props.icon : undefined}>
          {(icon) => <Icon name={icon()} size="sm" />}
        </Show>
        {props.children}
        <Show when={!props.loading && props.iconPosition === 'right' ? props.icon : undefined}>
          {(icon) => <Icon name={icon()} size="sm" />}
        </Show>
      </Show>
    </>
  );

  /* The `<label>` shape: same class list, no `type`, no click handler, no `loading`. Its activation
     IS the checkbox's, which is the whole point of it. */
  if (props.htmlFor !== undefined) {
    return (
      <label for={props.htmlFor} class={cn(shared(), 'cursor-pointer')}>
        {inner()}
      </label>
    );
  }

  return (
    <button
      type="button"
      class={shared()}
      /*
       * ── A LOADING button must not be `disabled`, and this was a real bug ──────
       *
       * It used to be `disabled={disabled || loading}`. A disabled element cannot hold
       * focus, so the moment a click started a request the browser moved focus to `<body>`
       * — and Kobalte's dialog, watching for focus leaving itself, dismissed the whole modal
       * about 250ms later. Measured on `/collection`: click Create, and the dialog vanished
       * mid-request while the request carried on invisibly. A form that closes itself while
       * writing is the worst possible read.
       *
       * So `loading` sets `aria-disabled` instead. Focus stays put, the dialog stays open,
       * and the control still announces as unavailable. Activation is blocked in two places
       * because `aria-disabled` blocks nothing on its own: the stylesheet's `[aria-busy]`
       * rule sets `pointer-events: none` for the pointer, and `handleClick` swallows the
       * keyboard, which `pointer-events` cannot reach.
       *
       * **v2 keeps this rule even though the dialog is no longer Kobalte's.** The rebuilt
       * `Modal` uses a native `<dialog>`, whose focus containment is the browser's rather
       * than a focus-out watcher — so the specific 250ms dismissal cannot recur. The rule
       * stands on its own merits: a disabled button cannot be reached with Tab and reads as
       * broken, which is the stance CLAUDE.md already records for save buttons.
       */
      disabled={props.disabled}
      aria-disabled={props.loading ? 'true' : undefined}
      /* This is the ONLY thing the component sets for the in-flight look: the sweep, the
         clipping and the pointer block all hang off this attribute in `styles/index.css`. It
         is also the non-visual half of the statement — without it a busy button announces
         only as unavailable, which is indistinguishable from one that never worked. */
      aria-busy={props.loading ? 'true' : undefined}
      onClick={handleClick}
      {...rest}
    >
      {inner()}
    </button>
  );
};
