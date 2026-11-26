import { For, Show, createSignal, onCleanup } from 'solid-js';
import { AppShell } from '@/components/app/AppShell';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  IconHolder,
  Notice,
  SkeletonRows,
  TextField,
  Toggle,
  toast,
} from '@/components/ui';
import { api, createLoad, type Account, type ManualLogin } from '@/api/acp';
import { href } from '@/router';

/**
 * /accounts — the kiro accounts backing the pool, with live health and usage.
 * The pool is populated from the Identity Center group (auto-sync) and from the
 * add form; a periodic health check refreshes tokens and ejects dead accounts.
 */
export default function Accounts() {
  return (
    <AppShell title="Accounts" subtitle="kiro Identity Center accounts in the pool">
      <AccountsBody />
    </AppShell>
  );
}

function fmtTokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function fmtTime(s?: string): string {
  return s && !s.startsWith('0001') ? s.replace('T', ' ').slice(0, 16) : '—';
}

/** Console page where an admin adds an individual Kiro seat ("Seats added to Kiro" → Add user). */
const SEAT_CONSOLE =
  'https://us-east-1.console.aws.amazon.com/amazonq/developer/home?region=us-east-1#/kiro/users?region=us-east-1&subTab=users';

/**
 * An account has no Kiro seat when kiro-cli reports "No profiles available" or a
 * prompt fails for lack of a profile (the pool then cools the account down). A
 * seat is granted by an admin in the console; group membership alone is not
 * reliable, so every new user needs an individual seat.
 */
function needsSeat(a: Account): boolean {
  const e = a.lastError ?? '';
  return !a.disabled && (a.needsSeat || a.coolingDown || /No profiles available|profile not ready|profileArn/i.test(e));
}

/** A custom account whose device-flow sign-in has expired (or never happened). */
function needsRelogin(a: Account): boolean {
  return a.custom && !a.disabled && a.needsRelogin;
}

function statusBadge(a: Account) {
  if (a.disabled) return <Badge variant="error" size="sm">ejected</Badge>;
  if (needsSeat(a)) return <Badge variant="warning" size="sm">needs Kiro seat</Badge>;
  if (needsRelogin(a)) return <Badge variant="warning" size="sm">re-login required</Badge>;
  if (a.lastError && !a.loggedIn) return <Badge variant="error" size="sm">unhealthy</Badge>;
  if (a.active) return <Badge variant="success" size="sm">active</Badge>;
  if (a.loggedIn) return <Badge variant="success" size="sm">logged in</Badge>;
  if (a.custom) return <Badge variant="warning" size="sm">sign-in required</Badge>;
  if (a.hasPassword) return <Badge variant="default" size="sm">credentialed</Badge>;
  return <Badge variant="warning" size="sm">no password</Badge>;
}

function AccountsBody() {
  const data = createLoad(() => api.accounts());
  const config = createLoad(() => api.config());
  const [busyId, setBusyId] = createSignal('');
  const [syncBusy, setSyncBusy] = createSignal(false);
  const [confirmDel, setConfirmDel] = createSignal<Account | null>(null);
  const [delBusy, setDelBusy] = createSignal(false);

  const [username, setUsername] = createSignal('');
  const [autoLogin, setAutoLogin] = createSignal(true);
  const [provision, setProvision] = createSignal(true);
  const [addBusy, setAddBusy] = createSignal(false);
  // Custom account: the user's own Identity Center (start URL + region),
  // signed in by a human-approved device flow. No provisioning / password.
  const [custom, setCustom] = createSignal(false);
  const [startUrl, setStartUrl] = createSignal('');
  const [region, setRegion] = createSignal('');

  // Manual device-flow login: a human opens the URL and approves in the browser,
  // which (unlike headless approval) provisions a new account's Kiro profile.
  const [flow, setFlow] = createSignal<{ id: string; username: string; data: ManualLogin } | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  onCleanup(() => clearInterval(pollTimer));

  const startManualLogin = async (a: Account): Promise<void> => {
    setBusyId(a.id);
    clearInterval(pollTimer);
    try {
      const data = await api.manualLogin(a.id);
      setFlow({ id: a.id, username: a.username, data });
      if (data.state === 'succeeded') {
        toast.success(`Logged in ${a.username}`);
        setFlow(null);
        data_reload();
      } else {
        pollTimer = setInterval(() => void pollLogin(a.id, a.username), 2500);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId('');
    }
  };

  const pollLogin = async (id: string, uname: string): Promise<void> => {
    try {
      const data = await api.loginStatus(id);
      const cur = flow();
      if (cur && cur.id === id) setFlow({ id, username: uname, data });
      if (data.state === 'succeeded') {
        clearInterval(pollTimer);
        toast.success(`${uname} logged in — Kiro profile ready`);
        setFlow(null);
        data_reload();
      } else if (data.state === 'failed') {
        clearInterval(pollTimer);
        toast.error(`${uname}: ${data.error || 'login failed'}`);
      }
    } catch {
      /* keep polling */
    }
  };

  const data_reload = (): void => data.reload();

  const accounts = (): Account[] => data.data()?.accounts ?? [];
  const sync = () => data.data()?.sync;

  const run = async (id: string, fn: () => Promise<unknown>, ok: string): Promise<void> => {
    setBusyId(id);
    try {
      await fn();
      toast.success(ok);
      data.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId('');
    }
  };

  const add = async (e: Event): Promise<void> => {
    e.preventDefault();
    setAddBusy(true);
    const name = username().trim();
    try {
      if (custom()) {
        await api.createAccount({
          username: name,
          autoLogin: false,
          provision: false,
          startUrl: startUrl().trim(),
          region: region().trim(),
        });
        toast.success('Custom account added', `Press Login on the row to sign in to your own org and approve the device flow.`);
        setStartUrl('');
        setRegion('');
      } else {
        await api.createAccount({ username: name, autoLogin: autoLogin(), provision: provision() });
        toast.success('Account added', `Next: add an individual Kiro seat for ${name}, then press Check.`);
      }
      setUsername('');
      data.reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setAddBusy(false);
    }
  };

  const runSync = async (): Promise<void> => {
    setSyncBusy(true);
    try {
      const r = await api.sync();
      toast.success('Synced from Identity Center', `${r.total} members · +${r.added} added · ${r.disabled} disabled`);
      data.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncBusy(false);
    }
  };

  const doDelete = async (): Promise<void> => {
    const a = confirmDel();
    if (!a) return;
    setDelBusy(true);
    try {
      await api.deleteAccount(a.id);
      toast.success('Account deleted', a.username);
      setConfirmDel(null);
      data.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDelBusy(false);
    }
  };

  return (
    <div class="flex flex-col gap-4 pb-4">
      <Show when={accounts().filter(needsSeat).length > 0}>
        <Notice tone="warning" title="Some accounts need a Kiro seat">
          <div class="flex flex-col gap-2">
            <span>
              Group membership does not reliably grant a seat. In the Amazon Q Developer console, open
              <b> Kiro → Users → Seats added to Kiro → Add user</b> and add:{' '}
              <b>{accounts().filter(needsSeat).map((a) => a.username).join(', ')}</b>. Then press <b>Check</b> on the row.
            </span>
            <a
              href={SEAT_CONSOLE}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex w-fit items-center gap-2 rounded-full h-11 touch-44 px-5 text-sm font-semibold bg-primary text-white hover:opacity-90 transition-opacity"
            >
              <Icon name="open_in_new" /> Open Kiro seats console
            </a>
          </div>
        </Notice>
      </Show>

      <Show when={accounts().filter(needsRelogin).length > 0}>
        <Notice tone="warning" title="Some custom accounts need to sign in again">
          The device-flow sign-in expired for{' '}
          <b>{accounts().filter(needsRelogin).map((a) => a.username).join(', ')}</b>. Press <b>Login</b> on the row,
          then open the link and approve the sign-in in your own org portal.
        </Notice>
      </Show>

      <Show when={flow()}>
        {(f) => (
          <Card padding="lg" class="flex flex-col gap-3 border border-primary/30">
            <div class="flex items-center gap-3">
              <IconHolder icon="passkey" tone="primary" />
              <div class="flex-1">
                <h2 class="text-base font-semibold text-text-primary">Approve sign-in for {f().username}</h2>
                <p class="text-sm text-text-secondary">
                  <Show
                    when={f().data.otp}
                    fallback={<>Open the link, sign in with your own credentials and approve the device code below.</>}
                  >
                    Open the link, sign in with the one-time password below and approve. A real sign-in provisions the
                    account's Kiro profile so it can serve requests.
                  </Show>
                </p>
              </div>
              <Button variant="ghost" size="icon-sm" icon="close" aria-label="Close" class="touch-44"
                onClick={() => { clearInterval(pollTimer); setFlow(null); }} />
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Username" value={f().data.username || f().username} />
              <Show when={f().data.otp}>
                <Field label="One-time password" value={f().data.otp || '—'} mono />
              </Show>
              <Field label="Verification code" value={f().data.code || '…'} mono />
              <div class="flex flex-col gap-1">
                <span class="text-xs font-medium text-text-muted">Status</span>
                <Badge variant={f().data.state === 'succeeded' ? 'success' : f().data.state === 'failed' ? 'error' : 'warning'} size="sm">
                  {f().data.state.replace('_', ' ')}
                </Badge>
              </div>
            </div>
            <Show when={f().data.url}>
              <a
                href={f().data.url}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center justify-center gap-2 rounded-full h-11 touch-44 px-5 text-sm font-semibold bg-primary text-white hover:opacity-90 transition-opacity"
              >
                <Icon name="open_in_new" /> Open sign-in page
              </a>
            </Show>
            <Show when={f().data.error}>
              <Notice tone="error" title="Sign-in failed">{f().data.error}</Notice>
            </Show>
            <p class="text-xs text-text-muted">After approving in the browser, this card updates automatically.</p>
          </Card>
        )}
      </Show>

      <Card padding="lg" class="flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <IconHolder icon="person_add" tone="primary" />
          <div class="flex-1">
            <h2 class="text-base font-semibold text-text-primary">Add account</h2>
            <p class="text-sm text-text-secondary">
              Provisioning creates the Identity Center user, adds it to the subscription group and resets its
              password for the first device-flow login.
            </p>
          </div>
          <Show when={config.data()?.identityCenter.autoSync}>
            <Button
              variant="secondary"
              icon="sync"
              class="touch-44"
              loading={syncBusy()}
              onClick={() => void runSync()}
            >
              Sync group
            </Button>
          </Show>
        </div>
        <form class="flex flex-col gap-3" onSubmit={(e) => void add(e)}>
          <label class="flex items-center gap-2.5 text-sm text-text-secondary">
            <Toggle checked={custom()} onChange={setCustom} />
            Custom account — my own Identity Center
          </label>
          <TextField
            label={custom() ? 'Label / email' : 'Username / email'}
            placeholder="user@example.com"
            value={username()}
            onInput={(e) => setUsername(e.currentTarget.value)}
          />
          <Show
            when={custom()}
            fallback={
              <div class="flex flex-wrap items-center gap-6">
                <label class="flex items-center gap-2.5 text-sm text-text-secondary">
                  <Toggle checked={autoLogin()} onChange={setAutoLogin} />
                  Auto-login on demand
                </label>
                <label class="flex items-center gap-2.5 text-sm text-text-secondary">
                  <Toggle checked={provision()} onChange={setProvision} />
                  Provision in Identity Center
                </label>
              </div>
            }
          >
            <TextField
              label="Start URL"
              placeholder="https://my-org.awsapps.com/start"
              value={startUrl()}
              onInput={(e) => setStartUrl(e.currentTarget.value)}
            />
            <TextField
              label="Region"
              placeholder="us-east-1"
              value={region()}
              onInput={(e) => setRegion(e.currentTarget.value)}
            />
            <p class="text-xs text-text-muted">
              No password is stored. After adding, press <b>Login</b> on the row: a verification link and code appear,
              you sign in to your own org and approve. If the sign-in later expires the account is flagged for re-login.
            </p>
          </Show>
          <div>
            <Button
              type="submit"
              icon="add"
              loading={addBusy()}
              disabled={!username().trim() || (custom() && (!startUrl().trim() || !region().trim()))}
              class="touch-44"
            >
              {custom() ? 'Add custom account' : 'Add account'}
            </Button>
          </div>
        </form>
        <Show when={sync()?.lastSyncAt && !sync()!.lastSyncAt!.startsWith('0001')}>
          <p class="text-xs text-text-muted">
            Last group sync {fmtTime(sync()!.lastSyncAt)} · {sync()!.total} members
            <Show when={sync()!.error}>
              {' '}· <span class="text-red-600">{sync()!.error}</span>
            </Show>
          </p>
        </Show>
      </Card>

      <Card padding="lg" class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-semibold text-text-primary">Pool</h2>
          <Button variant="ghost" size="sm" icon="refresh" class="touch-44" onClick={() => data.reload()}>
            Refresh
          </Button>
        </div>
        <Show when={data.data()} fallback={<SkeletonRows rows={3} />}>
          <Show
            when={accounts().length > 0}
            fallback={
              <EmptyState
                icon="group_off"
                title="No accounts yet"
                description="Add one above, or sync from the Identity Center group."
              />
            }
          >
            <ul class="flex flex-col divide-y divide-white/40">
              <For each={accounts()}>
                {(a) => (
                  <li class="flex flex-wrap items-center gap-3 py-3" data-testid="account-row">
                    <IconHolder
                      icon="account_circle"
                      tone={a.disabled ? 'error' : a.loggedIn ? 'success' : 'neutral'}
                    />
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="truncate font-medium text-text-primary">{a.username}</span>
                        {statusBadge(a)}
                        <Show when={a.autoLogin}>
                          <Badge size="sm">auto</Badge>
                        </Show>
                        <Show when={a.source === 'idc-sync'}>
                          <Badge size="sm" variant="outline">
                            synced
                          </Badge>
                        </Show>
                        <Show when={a.custom}>
                          <Badge size="sm" variant="outline">
                            custom
                          </Badge>
                        </Show>
                      </div>
                      <p class="text-xs text-text-muted">
                        <a class="text-primary hover:underline" href={href(`/logs?account=${encodeURIComponent(a.id)}`)}>
                          {(a.usage30d?.credits ?? 0).toFixed(2)} credits · {a.usage30d?.requests ?? 0} req ·{' '}
                          {fmtTokens((a.usage30d?.inputTokens ?? 0) + (a.usage30d?.outputTokens ?? 0))} tok (30d)
                        </a>{' '}
                        · checked {fmtTime(a.lastCheckAt)}
                      </p>
                      <Show when={a.lastError}>
                        <p class="truncate text-xs text-red-600" title={a.lastError}>
                          {a.lastError}
                        </p>
                      </Show>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon="login"
                        class="touch-44"
                        loading={busyId() === a.id}
                        onClick={() => void startManualLogin(a)}
                      >
                        Login
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="health_and_safety"
                        class="touch-44"
                        disabled={busyId() === a.id}
                        onClick={() => void run(a.id, () => api.checkAccount(a.id), `Checked ${a.username}`)}
                      >
                        Check
                      </Button>
                      <Show when={!a.custom}>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          icon="lock_reset"
                          aria-label={`Reset password for ${a.username}`}
                          class="touch-44"
                          disabled={busyId() === a.id}
                          onClick={() => void run(a.id, () => api.resetPassword(a.id), `Password reset for ${a.username}`)}
                        />
                      </Show>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        icon="delete"
                        aria-label={`Delete ${a.username}`}
                        class="touch-44 text-red-600"
                        disabled={busyId() === a.id}
                        onClick={() => setConfirmDel(a)}
                      />
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
        <Show when={config.data() && !config.data()!.idcConfigured}>
          <Notice tone="warning" title="Identity Center not configured">
            Provisioning, password reset and group sync are disabled; only pre-seeded accounts work.
          </Notice>
        </Show>
      </Card>

      <ConfirmDialog
        open={confirmDel() !== null}
        title="Delete account"
        message={`Remove ${confirmDel()?.username ?? ''} from the pool and delete its local kiro state? The Identity Center user is left untouched.`}
        variant="danger"
        confirmText="Delete"
        loading={delBusy()}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDel(null)}
      />
    </div>
  );
}

function Field(props: { label: string; value: string; mono?: boolean }) {
  return (
    <div class="flex flex-col gap-1">
      <span class="text-xs font-medium text-text-muted">{props.label}</span>
      <span class={`truncate text-sm text-text-primary ${props.mono ? 'font-mono' : ''}`}>{props.value}</span>
    </div>
  );
}
