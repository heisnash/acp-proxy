import type { Component } from 'solid-js';
import { createUniqueId, omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

interface InputProps extends JSX.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  /** Inline error message; also turns the border red. */
  error?: string;
  icon?: string;
  iconPosition?: 'left' | 'right';
}

/**
 * Input — a glass pill field.
 *
 * The WRAPPER owns the border and focus ring while the inner `<input>` is borderless, so an
 * adornment icon sits inside the ring rather than next to it. Putting `glass-input` and a
 * `focus:ring-*` utility on the same element stacks two rings — that is the defect this
 * split exists to prevent, and it is recorded in CLAUDE.md because it shipped once.
 *
 * ── `TextField` is the one to reach for on a form ─────────────────────────────
 *
 * This is the plain field: a label above, an error below. `TextField` adds the floating
 * label, the character counter and the `aria-describedby` wiring, and is what the settings
 * screens use. `Input` stays because a filter row or a dialog header wants a field with no
 * ceremony, and because it is the smaller thing to copy into a new project.
 */
export const Input: Component<InputProps> = (props) => {
  const rest = omit(props, 'label', 'error', 'icon', 'iconPosition', 'class');

  /*
   * One id per instance, for the error text below.
   *
   * `createUniqueId()` is stable across hydration — the same counter runs on the server and
   * in the client pass — which is why it is used rather than a random string. This app
   * PRERENDERS its shell, so a mismatched id would be a hydration warning on a control that
   * looks fine.
   */
  const errorId = createUniqueId();

  /*
   * Which side the adornment sits on, resolved ONCE.
   *
   * v1 asked `local.icon && local.iconPosition !== 'right'` in three places and
   * `=== 'right'` in two more, so adding a position meant finding five expressions. These two
   * accessors are the same logic named — and they return the glyph rather than a boolean, so
   * the `Show` below narrows it and the `local.icon!` assertions are gone.
   */
  const leadingIcon = () => (props.iconPosition !== 'right' ? props.icon : undefined);
  const trailingIcon = () => (props.iconPosition === 'right' ? props.icon : undefined);

  return (
    <div class={cn('flex flex-col gap-1.5', props.class)}>
      <Show when={props.label}>
        {/*
         * A bare `<label>` with no `for`, exactly as v1 had it. It is only correct because
         * the wrapper is a `flex-col` whose second child is the field: clicking the text does
         * NOT focus the input, which a `for`/`id` pair would fix.
         *
         * Left as-is deliberately — adding an id here means generating one
         * (`createUniqueId`) and threading it through `rest`, which is precisely what
         * `TextField` does. Two components should not both half-do it: use `TextField` when
         * the label matters, and `Input` when the field is self-evident (a search row, a
         * dialog's single field).
         */}
        <label class="text-sm font-medium text-text-secondary">{props.label}</label>
      </Show>

      <div
        class={cn(
          'relative bg-white/70 backdrop-blur-md border border-white/80 rounded-full transition-all duration-200',
          'focus-within:border-[rgba(var(--primary-rgb),0.3)] focus-within:shadow-[0_0_0_2px_rgba(var(--primary-rgb),0.15)]',
          props.error && 'border-red-500/50 focus-within:shadow-[0_0_0_2px_rgba(239,68,68,0.15)]',
        )}
      >
        <Show when={leadingIcon()}>
          {(icon) => (
            <Icon name={icon()} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" size="sm" />
          )}
        </Show>

        <input
          class={cn(
            'w-full px-4 py-2.5 rounded-full text-text-primary placeholder-text-muted/70',
            'bg-transparent border-none outline-hidden',
            'focus:outline-hidden focus:ring-0',
            leadingIcon() && 'pl-10',
            trailingIcon() && 'pr-10',
          )}
          /*
           * `aria-invalid` and the error text are wired together, which v1 left undone: the
           * red border said "wrong" to a sighted reader and nothing at all to a screen
           * reader. The description id is generated per instance so two fields on one form
           * cannot collide.
           */
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={props.error ? errorId : undefined}
          {...rest}
        />

        <Show when={trailingIcon()}>
          {(icon) => (
            <Icon name={icon()} class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted" size="sm" />
          )}
        </Show>
      </div>

      <Show when={props.error}>
        <span id={errorId} class="text-xs text-red-500">
          {props.error}
        </span>
      </Show>
    </div>
  );
};

interface TextareaProps extends JSX.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

/**
 * Textarea — the same glass field, `rounded-3xl` and non-resizable.
 *
 * `resize-none` is the design rule, not laziness: a drag handle is a native control that
 * cannot be styled, and it draws a grey triangle inside a glass panel. A field that needs to
 * grow should grow with its content (`field-sizing: content`), which is a one-line change
 * here when the browser floor allows it.
 */
export const Textarea: Component<TextareaProps> = (props) => {
  const rest = omit(props, 'label', 'error', 'class');

  return (
    <div class={cn('flex flex-col gap-1.5', props.class)}>
      <Show when={props.label}>
        <label class="text-sm font-medium text-text-secondary">{props.label}</label>
      </Show>
      <div
        class={cn(
          'bg-white/70 backdrop-blur-md border border-white/80 rounded-3xl transition-all duration-200',
          'focus-within:border-[rgba(var(--primary-rgb),0.3)] focus-within:shadow-[0_0_0_2px_rgba(var(--primary-rgb),0.15)]',
          props.error && 'border-red-500/50 focus-within:shadow-[0_0_0_2px_rgba(239,68,68,0.15)]',
        )}
      >
        <textarea
          class={cn(
            'w-full px-4 py-3 rounded-3xl text-text-primary placeholder-text-muted/70',
            'bg-transparent border-none outline-hidden resize-none',
            'focus:outline-hidden focus:ring-0',
          )}
          aria-invalid={props.error ? 'true' : undefined}
          {...rest}
        />
      </div>
      <Show when={props.error}>
        <span class="text-xs text-red-500">{props.error}</span>
      </Show>
    </div>
  );
};
