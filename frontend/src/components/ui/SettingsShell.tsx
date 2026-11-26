import type { Component } from 'solid-js';
import { For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { cn } from '@/lib/utils';
import { Icon } from './Icon';
import { SectionLabel } from './PageHeading';
import { tr } from '@/lib/translate';

/**
 * SettingsShell — the pieces a settings page is assembled from.
 *
 * All four were hand-copied before this file existed: `SettingRow` in three `pages/Settings.tsx`
 * (identical markup, drifted padding — `p-4` here, `p-3` there), and the section rail in all three
 * as the same twenty lines of nav.
 *
 * ── The save model these are shaped for ───────────────────────────────────────
 *
 * One CARD is one FORM is one save. Explicit and automatic saving must never mix inside a single
 * form, so:
 *
 *   · a card holding text inputs or a `ChoiceCards` group gets an explicit save;
 *   · a card holding only `Toggle`s and `Select`s autosaves, and says so.
 *
 * Splitting by card is what makes that legal — the rule forbids mixing within a form, not within a
 * page. It is also why `FieldBlock` carries no save button of its own: the boundary is the card, and
 * a per-field save would put three commit points in one form.
 *
 * A section save button is SECONDARY, not primary. Primary is reserved for a button that saves the
 * whole page, and five primary buttons down one page tell the reader nothing about which one owns
 * what.
 */

export interface SettingsSection {
  id: string;
  title: string;
  icon: string;
  /**
   * Group heading this section sits under. Sections are rendered in array order and a heading is
   * emitted whenever the group changes, so ordering the array wrongly splits a group into two —
   * there is no grouping pass.
   */
  group?: string;
  /**
   * Hidden unless the viewer passes `canSee`. Gating lives on the SECTION rather than on the page
   * because per-section is the superset: a page-wide check is the case where every section shares
   * one predicate, and the real consoles show the other case is common (usage, branding and plugin
   * permissions each unlock their own area).
   */
  adminOnly?: boolean;
}

/**
 * SettingsRail — the section list. Vertical from `lg`, a horizontally scrolling pill row below it so
 * the content keeps the full width on a phone.
 *
 * Buttons with `aria-pressed`, not a radio group: this is a navigation control whose selection is
 * mirrored in the URL, and it must commit on activation only. A radio group would apply a section as
 * a screen reader read past it.
 */
export const SettingsRail: Component<{
  sections: SettingsSection[];
  active: string;
  onSelect: (id: string) => void;
  /** Section ids the viewer may see. Defaults to allowing everything. */
  canSee?: (section: SettingsSection) => boolean;
  class?: string;
}> = (props) => {
  const visible = () => props.sections.filter((s) => props.canSee?.(s) ?? true);

  return (
    <nav
      aria-label={tr('ui.settingsSections', 'Settings sections')}
      class={cn('flex flex-row lg:flex-col gap-1 overflow-x-auto lg:overflow-visible no-scrollbar', props.class)}
    >
      {/*
        `keyed={false}`, and here the second argument is the reason to prefer it rather than a
        consequence of it: an unkeyed row IS its position, so v2 hands the index as a plain `number`
        instead of an accessor. That is exactly right for the group-heading arithmetic below — the
        index of a slot cannot change, so a reactive index would be a value that never updates,
        dressed as one that might.
      */}
      <For each={visible()} keyed={false}>
        {(section, i) => {
          /*
           * A heading whenever the group changes. Compared against the PREVIOUS VISIBLE section, not
           * the previous declared one — hiding an admin-only section must not leave its group
           * heading behind with nothing under it.
           *
           * `visible()` is read INSIDE the accessor. v1 took the snapshot once at row-creation time
           * (`const list = visible()`), which froze the comparison: a `canSee` predicate that
           * changes after mount — an admin flag arriving from the session — would move the sections
           * and leave the headings computed against the old list.
           */
          const isFirstOfGroup = () => {
            const list = visible();
            return !!section().group && (i === 0 || list[i - 1]?.group !== section().group);
          };
          const active = () => props.active === section().id;
          return (
            <>
              <Show when={isFirstOfGroup()}>
                {/* Hidden below `lg`: the mobile rail is one scrolling row, where an inline heading
                    would read as a tappable item. */}
                <SectionLabel class={cn('hidden lg:block px-4', i > 0 && 'pt-3')}>{section().group}</SectionLabel>
              </Show>
              <button
                type="button"
                /* String, not a boolean — v2 types the enumerated ARIA attributes that way, and the
                   boolean form silently dropped the attribute on the unselected rows. */
                aria-pressed={active() ? 'true' : 'false'}
                onClick={() => props.onSelect(section().id)}
                class={cn(
                  'flex items-center gap-3 px-4 py-2.5 rounded-full text-left transition-colors',
                  'shrink-0 lg:shrink whitespace-nowrap',
                  active() ? 'bg-primary/10 text-primary' : 'text-text-secondary hover:bg-white/40 hover:text-text-primary',
                )}
              >
                <Icon name={section().icon} size="sm" />
                <span class="font-medium text-sm">{section().title}</span>
              </button>
            </>
          );
        }}
      </For>
    </nav>
  );
};

/**
 * SettingRow — title, description, and a control on the right.
 *
 * `items-start` rather than `items-center`: a two-line description with a centred switch leaves the
 * switch floating between the two lines, and the rows on a settings page rarely all wrap to the same
 * height.
 */
export const SettingRow: Component<{
  title: string;
  description?: string;
  /**
   * `sm` is `p-3` instead of `p-4`.
   *
   * It exists for one reason: idaas already ships `p-3` at these rows and its appearance is frozen,
   * so folding its local copy into this component without a density would move every switch row by
   * 4px. Prefer the default in new work.
   */
  padding?: 'sm' | 'md';
  children: JSX.Element;
}> = (props) => (
  /* `concentric-3xl` and not `rounded-3xl`: these rows fill a `Card`, and two 24px curves 16px
     apart is the flared corner iOS 26's shape system removes. It derives `Card`'s published radius
     minus its published padding — 8px inside the usual `padding="md"` card — and falls back to the
     full 24px when the row is used outside one, which is what makes the swap safe at every call
     site. `styles/index.css` has the contract; the figure is never written here. */
  <div class={cn('flex items-start justify-between gap-4 concentric-3xl bg-white/30', props.padding === 'sm' ? 'p-3' : 'p-4')}>
    <div class="min-w-0">
      <p class="text-sm font-medium text-text-primary">{props.title}</p>
      <Show when={props.description}>
        {(description) => <p class="text-xs text-text-muted mt-0.5 leading-relaxed">{description()}</p>}
      </Show>
    </div>
    <div class="shrink-0 pt-0.5">{props.children}</div>
  </div>
);

/**
 * FieldBlock — a labelled control with an optional hint.
 *
 * `wire` prints the API field name the value maps to. It is here because this is a TEMPLATE for
 * prototypes: a reviewer asking "is this real?" can read the wire name and go look, and a field with
 * no wire name is visibly a drawing. Leave it off in a product.
 */
export const FieldBlock: Component<{
  label: string;
  wire?: string;
  hint?: string;
  /** Marks the value as fixed. Renders the label muted and adds no control chrome. */
  readOnly?: boolean;
  children: JSX.Element;
}> = (props) => (
  <div class="flex flex-col gap-1.5">
    <div class="flex items-baseline gap-2 flex-wrap">
      {/* A bare `<label>` with no `for`: the control is `props.children`, so this component cannot
          know its id. It wraps nothing either, which is the honest limitation — a caller that needs
          the association passes an `id`/`aria-labelledby` pair itself. Not fixed by generating a
          `createUniqueId()` here, because there is no way to hand that id to an arbitrary child. */}
      <label class={cn('text-sm font-medium', props.readOnly ? 'text-text-muted' : 'text-text-secondary')}>
        {props.label}
      </label>
      <Show when={props.wire}>
        {(wire) => <code class="font-mono text-2xs px-1.5 py-0.5 rounded-full bg-black/5 text-text-muted">{wire()}</code>}
      </Show>
    </div>
    {props.children}
    <Show when={props.hint}>{(hint) => <p class="text-xs text-text-muted leading-relaxed">{hint()}</p>}</Show>
  </div>
);

export interface ChoiceOption {
  id: string;
  label: string;
  /** One line on what choosing this MEANS. Not a restatement of the label. */
  blurb: string;
  /** Shown as a tinted chip — for an option whose consequence needs naming. */
  consequence?: string;
}

/**
 * ChoiceCards — one-of-N where each option needs a line of explanation.
 *
 * **Buttons with `aria-pressed`, deliberately not a radio group.** The accessibility rule is that a
 * radio group must not autosave, because a screen reader cannot read an option without selecting it
 * — so browsing three options would apply all three in turn. A button only fires on activation,
 * which makes an autosaving one-of-N legal. If you swap these for real radios you owe the card an
 * explicit save button.
 *
 * `consequence` exists because the options that need this control are usually the ones with
 * enforcement behind them (an environment tag that changes rate limits, a mode that redirects users
 * elsewhere). Naming the effect at the point of choice is cheaper than a paragraph underneath that
 * nobody reads.
 */
export const ChoiceCards: Component<{
  options: ChoiceOption[];
  value: string;
  onChange: (id: string) => void;
  cols?: 2 | 3;
  /** Accessible name for the group — what is being chosen. */
  label: string;
}> = (props) => (
  <div
    role="group"
    aria-label={props.label}
    class={cn('grid gap-2 grid-cols-1', (props.cols ?? 2) === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}
  >
    {/* Unkeyed: the cards are fixed slots whose selected state changes, and a caller's option list
        is typically rebuilt on every read (it is usually a `.map()` over `t()` calls). Keyed would
        remount all three on each of those and restart their colour transitions. */}
    <For each={props.options} keyed={false}>
      {(opt) => {
        const on = () => props.value === opt().id;
        return (
          <button
            type="button"
            aria-pressed={on() ? 'true' : 'false'}
            onClick={() => props.onChange(opt().id)}
            class={cn(
              /* Concentric with the card these sit in, for the reason `SettingRow` above states. */
              'flex flex-col gap-1 p-3 concentric-3xl border text-left transition-colors',
              on() ? 'bg-primary/10 border-primary/30' : 'bg-white/30 border-white/40 hover:bg-white/50',
            )}
          >
            {/*
              No tick on the selected card. The tinted fill plus the primary border already carry the
              state, `aria-pressed` carries it for assistive tech, and a redundant glyph is a second
              thing to keep aligned. Removing it is also what lets idaas fold its local `ChoiceRow`
              into this component with no pixel movement at all.
            */}
            <span class="text-sm font-medium text-text-primary">{opt().label}</span>
            <span class="text-xs text-text-muted leading-relaxed">{opt().blurb}</span>
            <Show when={opt().consequence}>
              {(consequence) => (
                <span class="mt-1 inline-flex self-start items-center gap-1 px-2 py-0.5 rounded-full bg-yellow-500/10 text-2xs font-medium text-yellow-700">
                  <Icon name="bolt" size="xs" />
                  {consequence()}
                </span>
              )}
            </Show>
          </button>
        );
      }}
    </For>
  </div>
);
