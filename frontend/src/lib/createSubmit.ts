import { createSignal, type Accessor } from 'solid-js';

/**
 * The latency every simulated form submit waits, in ms.
 *
 * One constant rather than a number per call site, so every form in the app answers at
 * the same speed and a reader learns one behaviour. It is deliberately long enough to
 * SEE: the busy sweep on the button loops every 1.5s, so a 400ms round trip would show a
 * third of one cycle and read as a flicker rather than as work.
 *
 * This is a prototype's honest fiction. A real form replaces the `await` inside its
 * task with the RPC and deletes nothing else — `createSubmit` does not know or care
 * whether the promise it is given is a timer or a network call.
 */
export const SUBMIT_LATENCY = 3000;

export interface Submit<A extends unknown[]> {
  /** True from the moment `run` is called until the task settles. */
  busy: Accessor<boolean>;
  /**
   * Fire the task. Safe to pass straight to `onClick` or a keydown handler: it returns
   * `void`, so no caller has to remember `void` or `.catch()`.
   */
  run: (...args: A) => void;
}

/**
 * createSubmit — the busy state a form submit needs, in one place.
 *
 * ── Why this is a primitive and not four lines per page ───────────────────────
 *
 * Every form submit in this app needs the same five behaviours, and hand-rolling them
 * per page got four of them wrong at least once:
 *
 *   1. a `busy` flag to drive `Button`'s `loading` prop, which is what triggers the
 *      `[aria-busy]` sweep in `styles/index.css`;
 *   2. re-entry blocked, so a second Enter or a double-click cannot submit twice;
 *   3. the flag cleared in a `finally`, because a REJECTED task must also stop the
 *      spinner — a button that spins forever is the worst failure mode here;
 *   4. nothing mutated or closed until the task settles, so a form that fails has not
 *      already thrown away the reader's typing;
 *   5. a `void` return, so `onClick={submit.run}` needs no wrapper and no floating
 *      promise.
 *
 * ── Usage ────────────────────────────────────────────────────────────────────
 *
 *     const save = createSubmit(async () => {
 *       await sleep(SUBMIT_LATENCY);        // ← the real RPC goes here
 *       toast.success('Saved');
 *     });
 *
 *     <Button loading={save.busy()} onClick={save.run}>Save</Button>
 *     <Input onKeyDown={(e) => { if (e.key === 'Enter') save.run(); }} />
 *
 * The Enter path matters as much as the click: a single-field form is submitted with the
 * keyboard more often than with the mouse, and routing both through one `run` is what
 * makes the animation appear either way.
 *
 * ── The re-entry guard is a plain `let`, and in v2 it HAS to be ───────────────
 *
 * v1 wrote `if (busy()) return; setBusy(true);` and that was sound, because a Solid 1
 * signal write was visible to the next read in the same tick.
 *
 * **Solid 2 batches every write to the microtask queue**, so a read before the flush
 * returns the OLD value — `setBusy(true); busy()` is `false`, which the features doc
 * spells out with exactly that example. A guard reading the signal it just wrote
 * therefore does not guard: two `run` calls dispatched in one task (a click handler that
 * also sees a synthesised `keydown`, a test firing both, a wrapper calling `run` twice)
 * both observe `false` and both submit. The failure is a DOUBLE MUTATION with a single
 * spinner, which is the shape of bug nobody notices until it reaches a real backend.
 *
 * So there are two pieces of state on purpose, with one job each: `inFlight` is the
 * synchronous truth the guard needs, `busy` is the reactive projection the button reads.
 * `flush()` after the write would also work and is worse — it drains the whole queue to
 * answer one local question, and the features doc reserves it for the rare
 * write-then-touch-the-DOM case.
 *
 * ── Why this is not `action()` ────────────────────────────────────────────────
 *
 * v2's `action` primitive is for mutations whose WRITES SPAN THE ASYNC GAP: an optimistic
 * write, a round trip, then a reconciling write, all as one transaction that reverts
 * cleanly on failure. Its own doc comment says navigation-shaped updates do not need it.
 * A form submit here is the second kind — nothing is written before the round trip, by
 * rule 4 above — and what a caller needs back is a busy flag, which `action` does not
 * provide.
 *
 * The two COMPOSE rather than compete: `action(...)` returns `(...args) => Promise<R>`,
 * which is exactly the argument this takes, so a form that does want optimistic writes
 * passes one in and keeps the spinner:
 *
 *     const save = createSubmit(action(function* (draft: Draft) {
 *       setRows((r) => { r.unshift({ ...draft, pending: true }); });   // optimistic
 *       yield api.create(draft);                                       // round trip
 *       refresh(rows);                                                 // reconcile
 *     }));
 *
 * Note `yield`, not `await`: writes between an `await` and the next `yield` escape the
 * transaction and commit on their own, which loses the atomicity that was the only
 * reason to reach for `action`.
 *
 * ── What it deliberately does NOT do ─────────────────────────────────────────
 *
 * No toast, no error handling, no minimum duration. A rejection propagates to the
 * console rather than being swallowed here, because a primitive that decides how failure
 * is REPORTED takes that decision away from the twenty forms that each report it
 * differently. `busy` is the whole contract.
 */
export function createSubmit<A extends unknown[]>(
  task: (...args: A) => void | Promise<void>,
): Submit<A> {
  const [busy, setBusy] = createSignal(false);
  /** Synchronous mirror of `busy`. See the note above — the signal cannot guard itself. */
  let inFlight = false;

  const run = (...args: A): void => {
    if (inFlight) return;
    inFlight = true;
    setBusy(true);
    void (async () => {
      try {
        await task(...args);
      } finally {
        inFlight = false;
        setBusy(false);
      }
    })();
  };

  return { busy, run };
}

/** The simulated round trip. Named so a call site reads as latency, not as a magic timer. */
export const sleep = (ms: number = SUBMIT_LATENCY): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
