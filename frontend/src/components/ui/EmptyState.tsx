import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';

/**
 * EmptyState — the centred icon + title + description + (optional) action block.
 *
 * Two variants cover the recurring shapes:
 *   `circle` — a prominent circular-icon hero (a whole page with no content)
 *   `muted`  — a quiet inline placeholder (an empty section inside a Card)
 *
 * ── v1 called `splitProps` and threw the rest away ────────────────────────────
 *
 * It read `const [local] = splitProps(props, [ …every key… ])` and never used the second
 * element. That built a proxy per render to produce something `props` already was, and it
 * had a live failure mode: a key added to `EmptyStateProps` but not to that array read as
 * `undefined` off `local` with no error anywhere. There is nothing to spread onto a DOM
 * element here, so v2 reads `props` directly and the list is gone.
 */
export interface EmptyStateProps {
  icon?: string;
  title?: JSX.Element;
  description?: JSX.Element;
  /** Action area (buttons, links) rendered below the description. */
  children?: JSX.Element;
  variant?: 'circle' | 'muted';
  /** Vertical padding scale. Defaults: circle→`lg`, muted→`md`. */
  padding?: 'sm' | 'md' | 'lg';
  /** Override the icon classes (e.g. a coloured error icon). */
  iconClass?: string;
  /** Override the title classes (e.g. a coloured error title). */
  titleClass?: string;
  class?: string;
}

const paddingClass = { sm: 'py-8', md: 'py-16', lg: 'py-24' } as const;

export const EmptyState: Component<EmptyStateProps> = (props) => {
  const variant = () => props.variant || 'circle';
  const pad = () => paddingClass[props.padding || (variant() === 'circle' ? 'lg' : 'md')];

  return (
    <div
      class={cn(
        'flex flex-col items-center justify-center text-center',
        pad(),
        variant() === 'muted' && 'text-text-muted',
        props.class,
      )}
    >
      {/*
       * The icon is taken from `Show`'s accessor rather than re-read as `props.icon!`.
       * v1 needed the assertion twice — once per variant branch — because the guard and
       * the reads were separate expressions; the callback carries the narrowing, so the
       * two `!`s are gone.
       */}
      <Show when={props.icon}>
        {(icon) => (
          <Show
            when={variant() === 'circle'}
            fallback={<Icon name={icon()} size="xl" class={props.iconClass ?? 'mb-4 opacity-50'} />}
          >
            <div class="size-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
              <Icon name={icon()} size="xl" class={props.iconClass ?? 'text-primary opacity-50'} />
            </div>
          </Show>
        )}
      </Show>

      <Show when={props.title}>
        <Show
          when={variant() === 'circle'}
          fallback={<p class={cn('text-lg font-medium', props.titleClass)}>{props.title}</p>}
        >
          <h3 class={cn('text-xl font-semibold text-text-primary mb-3', props.titleClass)}>{props.title}</h3>
        </Show>
      </Show>

      <Show when={props.description}>
        <p class={cn(variant() === 'circle' ? 'text-text-muted max-w-md leading-relaxed mb-6' : 'text-sm')}>
          {props.description}
        </p>
      </Show>

      {props.children}
    </div>
  );
};
