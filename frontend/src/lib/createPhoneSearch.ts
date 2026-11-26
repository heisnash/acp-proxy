import { createSignal, type Accessor } from 'solid-js';

/**
 * createPhoneSearch — the open/closed state of a phone screen's own search field.
 *
 * ── Why this is four lines in a file rather than four lines per page ──────────
 *
 * Because the fourth line is a RULE, and it is the one every call site would eventually get
 * wrong: **closing the field clears the query.** A field that hides while its value still
 * narrows the list leaves the reader looking at three rows of thirty with nothing on screen
 * saying why — and the control that would explain it is the one they just dismissed. Every page
 * that reveals a search field has to answer that, and there is only one right answer, so it
 * lives here instead of in each page's toggle handler.
 *
 * The pages that use it: `/collection`, `/workspace`, `/records`, `/notifications` — everything
 * whose desktop toolbar had an `ExpandingSearch` that the phone bar has taken over, plus
 * `/inbox`, which searches its sections. A page with nothing searchable passes
 * `showSearch={false}` to `Layout` and never needs this.
 *
 * @param clear resets whatever the field was narrowing — usually a `setQuery('')`.
 */
export function createPhoneSearch(clear: () => void): {
  /** Whether the field is revealed. Gate the `PhoneSearch` element on this AND on being narrow. */
  open: Accessor<boolean>;
  /** For the bar's magnifier: reveals the field, or hides it and clears the query. */
  toggle: () => void;
} {
  const [open, setOpen] = createSignal(false);

  const toggle = (): void => {
    const next = !open();
    setOpen(next);
    /* Read from `next` rather than re-reading `open()`. Under v2 a signal written in a handler
       reads back its PRE-FLUSH value in the same synchronous task, so `if (!open())` here would
       be asking about the state before the line above it — true on the way in, which clears the
       query at the moment the field is revealed. The bug this avoids is a search box that wipes
       what you typed the second time you open it. */
    if (!next) clear();
  };

  return { open, toggle };
}
