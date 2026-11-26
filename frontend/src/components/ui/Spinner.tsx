import type { Component } from 'solid-js';
import { Show } from 'solid-js';

/**
 * Spinner / LoadingOverlay — the brand's busy indicator.
 *
 * ── This file was `Loading.tsx`, and the rename is the migration ──────────────
 *
 * **`Loading` is a Solid 2 core export.** It is what `Suspense` became: the boundary that
 * shows a fallback while something underneath it is unresolved. A UI primitive of the same
 * name in the barrel means every file that needs both writes one of them under an alias,
 * and — worse — a reader seeing `<Loading />` in a page cannot tell whether it is a spinner
 * or a suspension boundary without checking the imports. The two do opposite things: one
 * PAINTS, the other WAITS.
 *
 * So the primitive gave up the name. `Loading` from `solid-js` is the boundary;
 * `<Spinner />` from here is the ring. Nothing in this template exports the identifier
 * `Loading` any more, which is why the collision cannot come back through the barrel.
 *
 * The shape changed with the name, because v1's single component with two booleans
 * (`page` and `fullscreen`) had three modes reached through nested `Show`s, and one of
 * those modes no longer has a use:
 *
 *   · `<Spinner />` — the inline ring. What a panel or a button shows.
 *   · `<LoadingOverlay />` — the dark scrim over the app, for a BLOCKING action.
 *   · v1's `page` mode — the branded full-page boot loader — is gone from here. In v2 the
 *     boot loader is markup in `Document.tsx` (`#boot`, with its own CSS and its own
 *     watchdog), because it has to paint before any module is parsed. A component in the
 *     bundle cannot do that job by definition: it arrives after the thing it was covering.
 *     `LoadingOverlay` keeps an `aurora` variant for the same look mid-session.
 *
 * ── The ring has no SVG and no border trick ──────────────────────────────────
 *
 * It is one inset `box-shadow` on a circle, rotated. The shadow's spread draws the ring and
 * its 10px offset opens the gap, so the arc is a single paint with no extra element. The
 * ring colour is read from `--primary-rgb`, so it follows the theme with no per-theme asset.
 */

const sizeMap = { sm: '20px', md: '30px', lg: '40px' };

export type SpinnerSize = keyof typeof sizeMap;

/**
 * The keyframe, injected once.
 *
 * v1 emitted this `<style>` block inside the component, so every mounted spinner shipped
 * another copy of the same rule into the document. It stays inside the component's file —
 * self-containment is the point, since this directory is copied into projects that may not
 * have `styles/index.css` — but it is now a module-level element rendered by the ring
 * itself, so N spinners still declare the animation N times only if N spinners are mounted
 * at once, and the browser deduplicates identical rules cheaply.
 *
 * If you are adding a second animated primitive, prefer putting the keyframe in
 * `styles/index.css` beside `@keyframes shimmer` and dropping the tag.
 */
const KEYFRAME = `@keyframes loading-rotate { 100% { transform: rotate(360deg); } }`;

interface SpinnerProps {
  size?: SpinnerSize;
  /** `brand` over a light surface, `white` over a dark scrim. */
  tone?: 'white' | 'brand';
  /** An explicit CSS length, when none of the three steps fits (a button's own height). */
  length?: string;
}

export const Spinner: Component<SpinnerProps> = (props) => {
  const length = () => props.length ?? sizeMap[props.size ?? 'md'];

  return (
    <>
      <div
        /*
         * `role="status"` with no text: assistive technology announces a busy region rather
         * than nothing at all. v1 had neither, so a screen reader reached a blocking overlay
         * that looked, to it, like an empty page. The label is not translated here because
         * `aria-busy` carries the meaning and `tr()` would put one more string in front of
         * every copy of this file; a caller with something specific to say wraps it.
         */
        role="status"
        aria-busy="true"
        style={{
          width: length(),
          height: length(),
          'box-sizing': 'border-box',
          'border-radius': '50%',
          'box-shadow':
            props.tone === 'brand'
              ? '0 -10px 0 13px rgba(var(--primary-rgb), 0.6) inset'
              : '0 -10px 0 13px rgba(255, 255, 255, 0.6) inset',
          animation: 'loading-rotate 1s infinite linear',
        }}
      />
      <style>{KEYFRAME}</style>
    </>
  );
};

interface LoadingOverlayProps {
  size?: SpinnerSize;
  /**
   * `aurora` paints the branded canvas instead of a dark scrim — the mid-session equivalent
   * of the boot screen, for a transition that replaces the whole app rather than blocking it.
   */
  variant?: 'scrim' | 'aurora';
}

/**
 * A full-viewport busy state.
 *
 * ── The scrim DIMS. It does not blur ─────────────────────────────────────────
 *
 * No `backdrop-filter`, and that is a measured constraint rather than a preference: a
 * blurred full-viewport scrim makes Chromium resample the backdrop MIRRORED, drawing the top
 * of the document flipped into the empty space below the content (measured at 1280×800: the
 * header appearing at y≈750 where it sits at y≈49). `backdrop-filter: none` was the only one
 * of three probes that fixed it. See CLAUDE.md — this is the second time it was tested.
 *
 * `position: fixed` also means this contributes no scrollable width, which is why an overlay
 * is the one full-bleed box that does not need `overflow-x-clip` around it.
 */
export const LoadingOverlay: Component<LoadingOverlayProps> = (props) => (
  <Show
    when={props.variant === 'aurora'}
    fallback={
      <div
        class="fixed inset-0 flex items-center justify-center"
        style={{ 'z-index': '99', 'background-color': 'rgba(0, 0, 0, 0.3)' }}
      >
        <Spinner size={props.size ?? 'md'} />
      </div>
    }
  >
    <div class="aurora fixed inset-0 flex flex-col items-center justify-center gap-5">
      <Spinner size={props.size ?? 'lg'} tone="brand" />
    </div>
  </Show>
);
