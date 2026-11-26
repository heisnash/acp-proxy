import { createMemo, createRoot, createSignal, isPending, refresh } from 'solid-js';
import { unaryGet } from '@/lib/streamClient';

export interface UserInfo {
  name: string;
  email?: string;
  username?: string;
  /** Avatar URL; falls back to initials when absent. */
  picture?: string;
  /** Renders the "Admin" chip in the profile dropdown. */
  isAdmin?: boolean;
}

export interface Tenant {
  /** Internal id used for switching. */
  id: string;
  /** Display name. */
  name: string;
  /** The externally-visible identifier, surfaced (and copyable) in the menu. */
  tenantId: string;
  /** Plan label shown next to the name. */
  plan?: string;
  /**
   * Which environment this tenant IS, as a wire enum (`development` / `staging` /
   * `production`) — never a label. `TENANT_ENV` in `TenantMenu` resolves it to prose.
   *
   * Set by `createTenant`, which is the only writer: the sample rows carry `plan` instead,
   * so the menu shows a plan line for a fetched tenant and an environment line for a created
   * one. A tenant has one or the other, and the menu says so in its own comment.
   */
  planKind?: string;
}

/**
 * What `design.v1.Profile/Get` answers — the SESSION, not just the user.
 *
 * The tenant list and the active tenant are in the same response on purpose. They arrive
 * from the same authority as the identity does, and splitting them into a second call lets
 * the shell render a signed-in user with no tenant for one frame — which the tenant menu
 * and every page's scope then have to guard against.
 */
interface Session {
  user: UserInfo;
  tenants: Tenant[];
  activeTenantId: string;
}

/**
 * User / tenant store.
 *
 * ── This one is UNARY, and that is the point ──────────────────────────────────
 *
 * Everything else in this app reads a collection through `createStreamQuery`. A session is
 * one object, so it uses a unary method instead — `unaryGet` — rather than a `total: 1`
 * query whose `data[0]` every caller has to unwrap. The protocol supports both; using the
 * wrong one is a category error that shows up at every call site.
 *
 * ── Nothing is hardcoded, including the fallback ──────────────────────────────
 *
 * There is no sample identity in this file. If the session cannot be read the store is
 * signed OUT — a deliberate choice over a placeholder identity, because "we could not
 * establish who you are" and "you are Nash Li" are very different states, and a console
 * that guesses the second one shows a tenant's data to whoever is looking. `/landing`
 * reads `isSignedIn` and offers "Get started", which is the honest outcome.
 *
 * ── The v2 rewrite: the session is a MEMO, so boot has no imperative step ─────
 *
 * v1 had five signals and a `refresh()` that filled them, and `index.tsx` had to
 * `await userStore.refresh()` in the right position before `render()` — the shell would
 * otherwise paint one frame with a blank avatar. That await was invisible from this file,
 * and v2 has no mount file to hold it.
 *
 * Here the session IS an async memo. Reading it before it lands suspends, so `App.tsx`'s
 * `<Loading>` boundary holds the boot overlay until the identity is known — the same
 * outcome, expressed once, in the file that owns the data. There is no ordering left to get
 * wrong: a component that reads `userInfo()` cannot observe a pre-session state, because
 * reading is what waits.
 *
 * Deliberately NO `loadingValue`. It is the one option that would break this: a memo born
 * with a value suspends nothing, so the shell would render with an empty user exactly as v1
 * did without its await.
 *
 * ── Errors are a VALUE here, not a throw ─────────────────────────────────────
 *
 * The fetch's rejection is caught inside the compute and becomes `null`. A rejected memo
 * would propagate to the nearest error boundary, and "the session endpoint is down" must
 * not blank the app — it must render the signed-out state, which is a perfectly good screen.
 * Same technique as `lib/createStreamQuery.ts`, which tags its failures instead, because a
 * panel does have somewhere to show an error.
 */
const METHOD = 'design.v1.Profile/Get';

/**
 * What `userInfo()` reads while signed out. A frozen module constant rather than a fresh
 * object per call, so an identity check can compare cheaply and a `<Show>` on it does not
 * see a new reference on every read.
 */
const NO_USER: UserInfo = Object.freeze({ name: '' });

function createUserStore() {
  /**
   * An explicit sign-out in THIS session.
   *
   * Kept separate from the fetched session rather than clearing it, because the two answer
   * different questions: `loaded` is what the server said, `signedOut` is what the reader
   * did since. Overwriting one with the other is how v1's `setSignedIn(false)` made
   * `signIn()` unable to tell "never established" from "signed out a moment ago".
   */
  const [signedOut, setSignedOut] = createSignal(false);

  /** The session, or `null` if it could not be read. */
  const loaded = createMemo<Session | null>(() =>
    unaryGet<Session>(METHOD).then(
      (s) => s,
      (e: unknown) => {
        console.error('[user] Could not read the session; staying signed out.', e);
        return null;
      },
    ),
  );

  const session = createMemo<Session | null>(() => (signedOut() ? null : loaded()));

  /**
   * The tenant the reader switched to, if any. `null` means "whatever the session says".
   *
   * A separate signal rather than a mutated copy of the session: the server's answer stays
   * the server's answer, so a `refresh()` cannot be half-overwritten by a local choice, and
   * a real `switchTenant` that POSTs then refreshes needs to delete one line here.
   */
  const [picked, setPicked] = createSignal<string | null>(null);

  /**
   * Tenants created in this browser session, newest last.
   *
   * A SEPARATE signal from `session()` for the same reason `picked` is: the server's answer
   * stays the server's answer, so a `reload()` cannot be half-overwritten by a local
   * creation. `tenants()` concatenates the two, so every existing reader — the menu, the
   * switcher list, `activeTenant()` — picks up a created tenant with no change of its own.
   *
   * A real `createTenant` that POSTs then refreshes deletes this signal and returns the
   * server's row instead; the concat below is the only other line that goes with it.
   */
  const [created, setCreated] = createSignal<Tenant[]>([]);

  const userInfo = (): UserInfo => session()?.user ?? NO_USER;
  const isSignedIn = (): boolean => session() !== null;
  const tenants = (): Tenant[] => [...(session()?.tenants ?? []), ...created()];
  const activeTenantId = (): string => picked() ?? session()?.activeTenantId ?? '';
  const activeTenant = (): Tenant | undefined => tenants().find((t) => t.id === activeTenantId());

  /** True while the session is being re-read. False during the FIRST read, which suspends. */
  const loading = (): boolean => isPending(loaded);

  /**
   * Switch tenant, and RETURN the tenant switched to.
   *
   * The return value is not a convenience — it is the fix for a v2 hazard this exact call
   * site had. v1's `TenantMenu` did:
   *
   *     await userStore.switchTenant(id);
   *     toast.success(t('tenant.switched'),
   *                   t('tenant.switchedDetail', { name: userStore.activeTenant()?.name }));
   *
   * In v2 signal writes are batched to the microtask queue, so that read-back returns the
   * tenant they just LEFT: a toast that confidently names the wrong one. Nothing about the
   * code looks wrong, and the UI is correct a moment later, so it survives review.
   *
   * Handing the new tenant back removes the read-back entirely. The alternative — `flush()`
   * between the two lines — works and is worse: it drains the whole queue to answer a
   * question the setter already knew the answer to.
   */
  const switchTenant = async (id: string): Promise<Tenant | undefined> => {
    // await api.tenant.activate(id)
    await Promise.resolve();
    setPicked(id);
    return tenants().find((t) => t.id === id);
  };

  /**
   * Create a tenant, make it active, and RETURN it.
   *
   * Returns the row for the same reason `switchTenant` does: v2 batches signal writes, so a
   * caller that read `activeTenant()` on the next line would still see the PREVIOUS tenant
   * and toast the wrong name. Handing the row back removes the read-back entirely.
   *
   * The generated ids are the one part a real implementation deletes. `tenantId` follows the
   * shape the sample rows use — a slug plus a short hex suffix — because it is the value the
   * menu makes copyable and a reader comparing it against a ticket should not be able to tell
   * a created tenant from a fetched one by its format alone.
   */
  const createTenant = async (input: {
    name: string;
    planKind: string;
  }): Promise<Tenant | undefined> => {
    // await api.tenant.create(input)
    await Promise.resolve();
    const slug =
      input.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 24) || 'tenant';
    const suffix = Math.random().toString(16).slice(2, 8);
    const row: Tenant = {
      id: `t-${suffix}`,
      name: input.name.trim(),
      tenantId: `${slug}-${suffix}`,
      planKind: input.planKind,
    };
    setCreated((rows) => [...rows, row]);
    setPicked(row.id);
    return row;
  };

  /**
   * Re-read the session.
   *
   * `refresh()` on the memo, which is v2's replacement for calling a loader again: the memo
   * re-runs its compute, keeps showing the value it has while the new one is in flight, and
   * swaps atomically. Nothing here is cleared first — a signed-in shell must not blink
   * through a signed-out state on a refresh, which is what re-assigning five signals used
   * to risk.
   *
   * The local overrides are dropped, because the server's answer is now authoritative for
   * both of the things they overrode.
   */
  const reload = (): void => {
    setSignedOut(false);
    setPicked(null);
    refresh(loaded);
  };

  /**
   * Sign out. Flips the flag; the CALLER navigates (`ProfileMenu` sends the reader to
   * `/landing`). Keeping the redirect out of here means the store has no opinion about
   * routing, so a real implementation only has to swap the `await` for its own logout call.
   */
  const signOut = async (): Promise<void> => {
    // await api.session.logout()
    await Promise.resolve();
    setSignedOut(true);
    setPicked(null);
  };

  /**
   * Sign back in — `/landing`'s CTA path in this demo.
   *
   * Re-reads the session rather than flipping the flag back, because after a real sign-in
   * the identity is what the server says it is, not what it was before the sign-out.
   */
  const signIn = async (): Promise<void> => {
    reload();
    await Promise.resolve();
  };

  return {
    userInfo,
    isSignedIn,
    tenants,
    activeTenantId,
    activeTenant,
    switchTenant,
    createTenant,
    loading,
    reload,
    signIn,
    signOut,
  };
}

export const userStore = createRoot(createUserStore);
