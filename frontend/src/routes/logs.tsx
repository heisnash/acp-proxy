import { For, Show, createSignal, flush, onCleanup, untrack } from 'solid-js';
import { AppShell } from '@/components/app/AppShell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterTabs,
  IconHolder,
  Notice,
  SearchInput,
  SegmentedTabs,
  Select,
  Sheet,
  SkeletonRows,
  SkeletonStatRow,
  StatRow,
  type SelectOption,
  type StatItem,
} from '@/components/ui';
import {
  api,
  createLoad,
  type ClientSession,
  type CreditsDetail,
  type RequestLog,
  type UsagePoint,
} from '@/api/acp';

/**
 * /logs — the routing log. Every /v1/messages request with the client session it
 * belonged to, the kiro account (and ACP session) session affinity routed it to,
 * and what it cost. Tapping a kiro user opens that account's credits detail.
 *
 * Wide data is never a page-wide table: from `md` the request list is a table
 * that scrolls inside its own card, on a phone each request is a stacked row, so
 * nothing scrolls the page sideways at 393px.
 */
export default function Logs() {
  return (
    <AppShell title="Logs" subtitle="Which client session went to which kiro account, and what it cost">
      <LogsBody />
    </AppShell>
  );
}

// ── formatting ───────────────────────────────────────────────────────────────

function fmtTime(s?: string): string {
  if (!s || s.startsWith('0001')) return '—';
  const d = new Date(s);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function fmtCredits(n: number): string {
  if (!n) return '0';
  if (n < 0.01) return n.toFixed(4);
  return n.toFixed(2);
}

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function fmtInt(n: number): string {
  return n.toLocaleString('en-US');
}

/** Middle-ellipsis for long ids: keeps the start and the end readable. */
function shortId(s: string, keep = 8): string {
  return s.length > keep * 2 + 1 ? `${s.slice(0, keep)}…${s.slice(-keep / 2)}` : s;
}

const SOURCE_LABEL: Record<string, string> = {
  'claude-code-header': 'claude code',
  header: 'x-session-id',
  'metadata-session': 'metadata session',
  'metadata-user': 'metadata user',
  fingerprint: 'fingerprint',
};

function affinityBadge(a: string) {
  if (a === 'hit') return <Badge variant="success" size="sm">sticky</Badge>;
  if (a === 'new') return <Badge variant="primary" size="sm">pinned</Badge>;
  if (a === 'repin') return <Badge variant="warning" size="sm">re-pinned</Badge>;
  return <Badge variant="outline" size="sm">no session</Badge>;
}

function statusBadge(r: RequestLog) {
  if (r.error) return <Badge variant="error" size="sm">error</Badge>;
  return <Badge variant="success" size="sm">{r.stopReason || 'ok'}</Badge>;
}

// ── page ─────────────────────────────────────────────────────────────────────

type View = 'requests' | 'sessions';
type Status = '' | 'ok' | 'error';

function LogsBody() {
  // Deep links: /logs?session=…&account=…
  const params = new URLSearchParams(location.search);
  const [view, setView] = createSignal<View>(params.get('view') === 'sessions' ? 'sessions' : 'requests');
  const [session, setSession] = createSignal(params.get('session') ?? '');
  const [account, setAccount] = createSignal(params.get('account') ?? '');
  const [status, setStatus] = createSignal<Status>('');

  const routing = createLoad(() => api.routing());
  const accounts = createLoad(() => api.accounts());

  // Requests: paged by id cursor, newest first.
  const [records, setRecords] = createSignal<RequestLog[]>([]);
  const [nextBefore, setNextBefore] = createSignal(0);
  const [persistent, setPersistent] = createSignal(true);
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal('');

  // Sessions view.
  const [sessions, setSessions] = createSignal<ClientSession[] | undefined>();

  // Credits sheet.
  const [creditsFor, setCreditsFor] = createSignal<{ id: string; username: string } | null>(null);

  const syncURL = (): void => {
    const u = new URLSearchParams();
    if (view() === 'sessions') u.set('view', 'sessions');
    if (session()) u.set('session', session());
    if (account()) u.set('account', account());
    const q = u.toString();
    history.replaceState(history.state, '', location.pathname + (q ? '?' + q : ''));
  };

  let seq = 0;
  const loadRequests = async (more = false, initial = false): Promise<void> => {
    const my = ++seq;
    if (more) setLoadingMore(true);
    else if (!initial) setLoading(true); // `loading` starts true; see the first load below
    try {
      const r = await api.logs({
        session: session().trim(),
        account: account(),
        status: status(),
        before: more ? nextBefore() : undefined,
        limit: 50,
      });
      if (my !== seq) return; // a newer filter won
      setRecords(more ? [...records(), ...r.records] : r.records);
      setNextBefore(r.nextBefore);
      setPersistent(r.persistent);
      setError('');
    } catch (e) {
      if (my === seq) setError((e as Error).message);
    } finally {
      if (my === seq) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  const loadSessions = async (): Promise<void> => {
    try {
      const r = await api.sessions({ account: account(), q: session().trim(), limit: 200 });
      setSessions(r.sessions);
      setPersistent(r.persistent);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const reload = (): void => {
    // Every caller has just written a filter (`setView`, `setAccount`, `setStatus`, …) in the
    // same handler. Solid 2 batches writes until the microtask, and a read before then still
    // returns the committed value, so without this the URL and the request used the PREVIOUS
    // filter: each tab, status or account click showed the result of the click before it.
    flush();
    syncURL();
    routing.reload();
    if (view() === 'requests') void loadRequests();
    else void loadSessions();
  };
  // The first load runs in this component's body, so it must neither track nor write
  // synchronously: a read here is STRICT_READ_UNTRACKED (it is a deliberate one-time
  // snapshot of the deep-link filters, hence `untrack`), and a synchronous signal write
  // throws REACTIVE_WRITE_IN_OWNED_SCOPE in dev, which aborted the page under `vite dev`.
  // Every later load comes from an event handler or a timer, where both are allowed.
  untrack(() => {
    if (view() === 'requests') void loadRequests(false, true);
    else void loadSessions();
  });

  // Debounce typing in the session search.
  let typing: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(typing));
  const onSearch = (v: string): void => {
    setSession(v);
    clearTimeout(typing);
    typing = setTimeout(reload, 350);
  };

  const filterSession = (key: string): void => {
    setSession(key);
    setView('requests');
    reload();
  };
  const filterAccount = (id: string): void => {
    setAccount(id);
    setView('requests');
    setCreditsFor(null);
    reload();
  };
  const openCredits = (id: string, username: string): void => {
    if (id) setCreditsFor({ id, username: username || id });
  };

  const accountOptions = (): SelectOption[] => [
    { id: '', label: 'All accounts' },
    ...(accounts.data()?.accounts ?? []).map((a) => ({ id: a.id, label: a.username })),
  ];

  const stats = (): StatItem[] => {
    const r = routing.data();
    const accts = r?.accounts ?? [];
    const inFlight = accts.reduce((n, a) => n + a.inFlight, 0);
    const cap = accts.reduce((n, a) => n + a.capacity, 0);
    return [
      { label: 'Live sessions', value: fmtInt(r?.livePins ?? 0), icon: 'route', note: `pinned · TTL ${r?.affinityTTL ?? '—'}` },
      { label: 'In flight', value: `${inFlight}/${cap}`, icon: 'bolt', note: `${accts.length} accounts` },
      {
        label: 'Cooling down',
        value: String(accts.filter((a) => a.coolingDown).length),
        icon: 'timer',
        tone: accts.some((a) => a.coolingDown) ? 'warning' : undefined,
      },
      { label: 'Log store', value: r?.persistent ? 'Postgres' : 'Memory', icon: 'database', tone: r?.persistent ? 'success' : 'warning' },
    ];
  };

  return (
    <div class="flex flex-col gap-4 pb-4">
      <Show when={routing.data()} fallback={<SkeletonStatRow cols={4} />}>
        <StatRow stats={stats()} cols={4} />
      </Show>

      <Show when={!persistent()}>
        <Notice tone="warning" title="Logging database not connected">
          Showing the in-memory log of this process (recent requests only, lost on restart). Set{' '}
          <b>dependencies.db</b> to a reachable Postgres to keep 30 days of history and persist session affinity.
        </Notice>
      </Show>

      <Card padding="md" class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            tabs={[
              { id: 'requests', label: 'Requests', icon: 'receipt_long' },
              { id: 'sessions', label: 'Sessions', icon: 'route' },
            ]}
            activeTab={view()}
            onTabChange={(id) => {
              setView(id as View);
              reload();
            }}
          />
          <div class="flex-1" />
          <Button variant="ghost" size="icon-sm" icon="refresh" aria-label="Refresh" class="touch-44" onClick={reload} />
        </div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_minmax(0,16rem)]">
          <SearchInput
            value={session()}
            onInput={onSearch}
            placeholder={view() === 'requests' ? 'Client session id (exact)' : 'Client session id prefix'}
            size="md"
          />
          <Select
            value={account()}
            options={accountOptions()}
            onChange={(v) => {
              setAccount(v);
              reload();
            }}
            fullWidth
            label="Kiro account"
            placeholder="All accounts"
          />
        </div>
        <Show when={view() === 'requests'}>
          <FilterTabs
            tabs={[
              { id: '', label: 'All' },
              { id: 'ok', label: 'Succeeded' },
              { id: 'error', label: 'Errors' },
            ]}
            activeTab={status()}
            onTabChange={(id) => {
              setStatus(id as Status);
              reload();
            }}
          />
        </Show>
      </Card>

      <Show when={error()}>
        <Notice tone="error" title="Could not load">{error()}</Notice>
      </Show>

      <Show when={view() === 'requests'}>
        <Card padding="none" class="overflow-hidden">
          <Show when={!loading()} fallback={<div class="p-4"><SkeletonRows rows={5} /></div>}>
            <Show
              when={records().length > 0}
              fallback={
                <EmptyState
                  icon="receipt_long"
                  title="No requests"
                  description={session() || account() || status() ? 'Nothing matches these filters.' : 'Requests to /v1/messages appear here.'}
                />
              }
            >
              <RequestTable records={records()} onSession={filterSession} onAccount={openCredits} />
              <RequestCards records={records()} onSession={filterSession} onAccount={openCredits} />
            </Show>
          </Show>
        </Card>
        <Show when={nextBefore() > 0 && !loading()}>
          <div class="flex justify-center">
            <Button variant="secondary" icon="expand_more" class="touch-44" loading={loadingMore()} onClick={() => void loadRequests(true)}>
              Load older
            </Button>
          </div>
        </Show>
      </Show>

      <Show when={view() === 'sessions'}>
        <Card padding="none" class="overflow-hidden">
          <Show when={sessions()} fallback={<div class="p-4"><SkeletonRows rows={5} /></div>}>
            <Show
              when={(sessions() ?? []).length > 0}
              fallback={<EmptyState icon="route" title="No sessions" description="Client sessions appear after their first request." />}
            >
              <SessionList sessions={sessions() ?? []} onSession={filterSession} onAccount={openCredits} />
            </Show>
          </Show>
        </Card>
      </Show>

      <CreditsSheet target={creditsFor()} onClose={() => setCreditsFor(null)} onFilter={filterAccount} onSession={(k) => {
        setCreditsFor(null);
        filterSession(k);
      }} />
    </div>
  );
}

// ── pieces ───────────────────────────────────────────────────────────────────

interface RowActions {
  onSession: (key: string) => void;
  onAccount: (id: string, username: string) => void;
}

/** A tappable session id (filters the log to that session). */
function SessionLink(props: { value: string; source: string; onSession: (k: string) => void; keep?: number }) {
  return (
    <Show when={props.value} fallback={<span class="text-text-muted">—</span>}>
      <button
        type="button"
        class="touch-44 inline-flex min-w-0 max-w-full items-center gap-1 rounded-md font-mono text-xs text-text-primary hover:text-primary"
        title={`${props.value} (${SOURCE_LABEL[props.source] ?? props.source}) — show only this session`}
        onClick={() => props.onSession(props.value)}
      >
        <span class="truncate">{shortId(props.value, props.keep ?? 8)}</span>
      </button>
    </Show>
  );
}

/** A tappable kiro user (opens the credits detail). */
function AccountLink(props: { id: string; username: string; onAccount: (id: string, u: string) => void }) {
  return (
    <Show when={props.id} fallback={<span class="text-text-muted">—</span>}>
      <button
        type="button"
        class="touch-44 inline-flex min-w-0 max-w-full items-center gap-1 rounded-md text-sm font-medium text-primary hover:underline"
        title={`${props.username || props.id} — credits detail`}
        onClick={() => props.onAccount(props.id, props.username)}
      >
        <span class="truncate">{props.username || props.id}</span>
      </button>
    </Show>
  );
}

function RequestTable(props: { records: RequestLog[] } & RowActions) {
  return (
    <div class="hidden md:block overflow-x-auto">
      <table class="w-full min-w-[60rem] text-sm">
        <thead>
          <tr class="text-left text-xs font-medium text-text-muted border-b border-white/40">
            <th class="px-4 py-2.5 font-medium">Time</th>
            <th class="px-3 py-2.5 font-medium">Client session</th>
            <th class="px-3 py-2.5 font-medium">Kiro user</th>
            <th class="px-3 py-2.5 font-medium">ACP session</th>
            <th class="px-3 py-2.5 font-medium">Model</th>
            <th class="px-3 py-2.5 font-medium text-right">Tokens in/out</th>
            <th class="px-3 py-2.5 font-medium text-right">Credits</th>
            <th class="px-3 py-2.5 font-medium text-right">Latency</th>
            <th class="px-4 py-2.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-white/40">
          <For each={props.records}>
            {(r) => (
              <tr class="align-middle" data-testid="log-row">
                <td class="px-4 py-2 whitespace-nowrap tabular-nums text-text-secondary">{fmtTime(r.time)}</td>
                <td class="px-3 py-2 max-w-[14rem]">
                  <div class="flex flex-col items-start">
                    <SessionLink value={r.sessionKey} source={r.sessionSource} onSession={props.onSession} />
                    <span class="text-3xs text-text-muted">{SOURCE_LABEL[r.sessionSource] ?? 'none'}</span>
                  </div>
                </td>
                <td class="px-3 py-2 max-w-[14rem]">
                  <div class="flex flex-col items-start gap-0.5">
                    <AccountLink id={r.accountId} username={r.accountUsername} onAccount={props.onAccount} />
                    {affinityBadge(r.affinity)}
                  </div>
                </td>
                <td class="px-3 py-2 font-mono text-xs text-text-secondary" title={r.acpSessionId}>
                  {r.acpSessionId ? shortId(r.acpSessionId, 8) : '—'}
                </td>
                <td class="px-3 py-2 whitespace-nowrap text-text-secondary" title={r.requestedModel}>
                  {r.model}
                  <Show when={r.stream}>
                    <span class="ml-1 text-3xs text-text-muted">stream</span>
                  </Show>
                </td>
                <td class="px-3 py-2 text-right tabular-nums text-text-secondary">
                  {fmtInt(r.inputTokens)} / {fmtInt(r.outputTokens)}
                </td>
                <td class="px-3 py-2 text-right tabular-nums text-text-primary">{fmtCredits(r.credits)}</td>
                <td class="px-3 py-2 text-right tabular-nums text-text-secondary">
                  {fmtMs(r.latencyMs)}
                  <Show when={r.failovers > 0}>
                    <span class="block text-3xs text-amber-600">{r.failovers} failover</span>
                  </Show>
                </td>
                <td class="px-4 py-2 max-w-[14rem]">
                  <div class="flex flex-col items-start gap-0.5">
                    {statusBadge(r)}
                    <Show when={r.error}>
                      <span class="max-w-full truncate text-3xs text-red-600" title={r.error}>{r.error}</span>
                    </Show>
                  </div>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

function RequestCards(props: { records: RequestLog[] } & RowActions) {
  return (
    <ul class="md:hidden flex flex-col divide-y divide-white/40">
      <For each={props.records}>
        {(r) => (
          <li class="flex min-w-0 flex-col gap-1.5 px-4 py-3" data-testid="log-card">
            <div class="flex items-center gap-2">
              <span class="tabular-nums text-xs text-text-muted">{fmtTime(r.time)}</span>
              <div class="flex-1" />
              {affinityBadge(r.affinity)}
              {statusBadge(r)}
            </div>
            <div class="grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 text-sm">
              <span class="text-xs text-text-muted">Session</span>
              <div class="min-w-0">
                <SessionLink value={r.sessionKey} source={r.sessionSource} onSession={props.onSession} keep={10} />
              </div>
              <span class="text-xs text-text-muted">Kiro user</span>
              <div class="min-w-0">
                <AccountLink id={r.accountId} username={r.accountUsername} onAccount={props.onAccount} />
              </div>
              <span class="text-xs text-text-muted">ACP session</span>
              <span class="truncate font-mono text-xs text-text-secondary">{r.acpSessionId || '—'}</span>
            </div>
            <p class="text-xs text-text-secondary tabular-nums">
              {r.model} · {fmtInt(r.inputTokens)}/{fmtInt(r.outputTokens)} tok · {fmtCredits(r.credits)} cr · {fmtMs(r.latencyMs)}
              <Show when={r.failovers > 0}>
                <span class="text-amber-600"> · {r.failovers} failover</span>
              </Show>
            </p>
            <Show when={r.error}>
              <p class="truncate text-xs text-red-600" title={r.error}>{r.error}</p>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

function SessionList(props: { sessions: ClientSession[] } & RowActions) {
  return (
    <ul class="flex flex-col divide-y divide-white/40">
      <For each={props.sessions}>
        {(s) => (
          <li class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3" data-testid="session-row">
            <IconHolder icon="route" size="sm" tone={s.live ? 'success' : 'neutral'} />
            <div class="min-w-0 flex-1 basis-48">
              <div class="flex min-w-0 items-center gap-2">
                <div class="min-w-0">
                  <SessionLink value={s.sessionKey} source={s.source} onSession={props.onSession} keep={12} />
                </div>
                <Badge size="sm" variant="outline">{SOURCE_LABEL[s.source] ?? s.source}</Badge>
                <Show when={s.live}>
                  <Badge size="sm" variant="success">live</Badge>
                </Show>
              </div>
              <p class="text-xs text-text-muted tabular-nums">
                {fmtInt(s.requests)} requests · {fmtCredits(s.credits)} credits
                <Show when={s.repins > 0}> · {s.repins} re-pins</Show> · last {fmtTime(s.lastSeen)}
              </p>
            </div>
            <div class="flex min-w-0 max-w-full items-center gap-1 text-sm">
              <span class="text-xs text-text-muted">→</span>
              <AccountLink id={s.accountId} username={s.accountUsername} onAccount={props.onAccount} />
            </div>
          </li>
        )}
      </For>
    </ul>
  );
}

// ── credits detail ───────────────────────────────────────────────────────────

function CreditsSheet(props: {
  target: { id: string; username: string } | null;
  onClose: () => void;
  onFilter: (id: string) => void;
  onSession: (key: string) => void;
}) {
  return (
    <Sheet
      open={props.target !== null}
      onClose={props.onClose}
      title={props.target ? `${props.target.username} · credits` : 'Credits'}
      detent="full"
    >
      <Show when={props.target} keyed>
        {(t) => <CreditsBody id={t.id} onFilter={props.onFilter} onSession={props.onSession} />}
      </Show>
    </Sheet>
  );
}

function CreditsBody(props: { id: string; onFilter: (id: string) => void; onSession: (key: string) => void }) {
  const [range, setRange] = createSignal('24h');
  const data = createLoad<CreditsDetail>(() => api.credits(props.id, range()));

  const stats = (): StatItem[] => {
    const d = data.data();
    const t = d?.detail.totals;
    return [
      { label: `Credits (${range()})`, value: fmtCredits(t?.credits ?? 0), icon: 'toll', note: `${fmtCredits(d?.lifetime.creditsUsed ?? 0)} since restart` },
      { label: 'Requests', value: fmtInt(t?.requests ?? 0), icon: 'receipt_long', note: t?.errors ? `${t.errors} errors` : 'no errors', tone: t?.errors ? 'warning' : undefined },
      { label: 'Client sessions', value: fmtInt(t?.sessions ?? 0), icon: 'route', note: `${d?.pinned ?? 0} pinned now` },
      { label: 'Avg latency', value: fmtMs(t?.avgLatencyMs ?? 0), icon: 'timer', note: `${fmtInt(t?.inputTokens ?? 0)} in · ${fmtInt(t?.outputTokens ?? 0)} out tok` },
    ];
  };

  return (
    <div class="flex flex-col gap-4 pb-6">
      <div class="flex flex-wrap items-center gap-2">
        <SegmentedTabs
          tabs={[
            { id: '24h', label: '24 h' },
            { id: '7d', label: '7 days' },
            { id: '30d', label: '30 days' },
          ]}
          activeTab={range()}
          onTabChange={(id) => {
            setRange(id);
            data.reload();
          }}
        />
        <div class="flex-1" />
        <Button variant="secondary" size="sm" icon="filter_list" class="touch-44" onClick={() => props.onFilter(props.id)}>
          All requests
        </Button>
      </div>

      <Show when={data.error()}>
        <Notice tone="error" title="Could not load credits">{data.error()}</Notice>
      </Show>

      <Show when={data.data()} fallback={<SkeletonStatRow cols={4} />}>
        {(d) => (
          <>
            <StatRow stats={stats()} cols={4} />
            <Card padding="md" class="flex flex-col gap-2">
              <h3 class="text-sm font-semibold text-text-primary">
                Credits per {d().detail.bucket === 'hour' ? 'hour' : 'day'}
              </h3>
              <UsageBars points={d().detail.series} bucket={d().detail.bucket} />
            </Card>

            <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card padding="md" class="flex min-w-0 flex-col gap-2">
                <h3 class="text-sm font-semibold text-text-primary">By model</h3>
                <Show when={d().detail.models.length > 0} fallback={<p class="text-sm text-text-muted">No usage in this range.</p>}>
                  <ul class="flex flex-col divide-y divide-white/40">
                    <For each={d().detail.models}>
                      {(m) => (
                        <li class="flex items-center gap-2 py-2 text-sm">
                          <span class="min-w-0 flex-1 truncate text-text-primary">{m.model || '—'}</span>
                          <span class="tabular-nums text-text-muted">{fmtInt(m.requests)} req</span>
                          <span class="w-20 text-right tabular-nums text-text-primary">{fmtCredits(m.credits)}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Card>
              <Card padding="md" class="flex min-w-0 flex-col gap-2">
                <h3 class="text-sm font-semibold text-text-primary">Top client sessions</h3>
                <Show when={d().detail.sessions.length > 0} fallback={<p class="text-sm text-text-muted">No sessions in this range.</p>}>
                  <ul class="flex flex-col divide-y divide-white/40">
                    <For each={d().detail.sessions}>
                      {(s) => (
                        <li class="flex min-w-0 items-center gap-2 py-1 text-sm">
                          <div class="min-w-0 flex-1">
                            <SessionLink value={s.sessionKey} source={s.source} onSession={props.onSession} keep={10} />
                          </div>
                          <span class="tabular-nums text-text-muted">{fmtInt(s.requests)} req</span>
                          <span class="w-20 text-right tabular-nums text-text-primary">{fmtCredits(s.credits)}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Card>
            </div>

            <Card padding="md" class="flex min-w-0 flex-col gap-2">
              <h3 class="text-sm font-semibold text-text-primary">Recent requests</h3>
              <Show when={d().detail.recent.length > 0} fallback={<p class="text-sm text-text-muted">No requests in this range.</p>}>
                <ul class="flex flex-col divide-y divide-white/40">
                  <For each={d().detail.recent}>
                    {(r) => (
                      <li class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-sm">
                        <span class="tabular-nums text-xs text-text-muted">{fmtTime(r.time)}</span>
                        <div class="min-w-0 flex-1 basis-32">
                          <SessionLink value={r.sessionKey} source={r.sessionSource} onSession={props.onSession} />
                        </div>
                        <span class="text-xs text-text-secondary">{r.model}</span>
                        <span class="w-16 text-right tabular-nums text-text-primary">{fmtCredits(r.credits)}</span>
                        {statusBadge(r)}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Card>
          </>
        )}
      </Show>
    </div>
  );
}

/**
 * A single-series bar chart of credits per bucket. One hue (primary), bars
 * anchored to the baseline with rounded data-ends and a 2px gap, recessive
 * axis text, and a hover/focus readout above the plot (the title attribute is
 * the fallback). The per-request list below is the table view.
 */
function UsageBars(props: { points: UsagePoint[]; bucket: 'hour' | 'day' }) {
  const [hover, setHover] = createSignal<UsagePoint | null>(null);
  const max = (): number => Math.max(0, ...props.points.map((p) => p.credits));
  const label = (p: UsagePoint): string => {
    const d = new Date(p.t);
    const pad = (n: number) => String(n).padStart(2, '0');
    return props.bucket === 'hour'
      ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`
      : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const readout = (p: UsagePoint): string =>
    `${label(p)} · ${fmtCredits(p.credits)} credits · ${fmtInt(p.requests)} requests${p.errors ? ` · ${p.errors} errors` : ''}`;

  return (
    <div class="flex min-w-0 flex-col gap-1">
      <p class="min-h-4 truncate text-xs tabular-nums text-text-secondary">
        {hover() ? readout(hover()!) : max() > 0 ? `peak ${fmtCredits(max())} credits` : 'No credits used in this range'}
      </p>
      <div class="flex h-32 items-end gap-0.5 border-b border-black/10" onMouseLeave={() => setHover(null)}>
        <For each={props.points}>
          {(p) => (
            <button
              type="button"
              class="group flex h-full min-w-0 flex-1 items-end focus:outline-none"
              title={readout(p)}
              aria-label={readout(p)}
              onMouseEnter={() => setHover(p)}
              onFocus={() => setHover(p)}
              onBlur={() => setHover(null)}
            >
              <span
                class={`block w-full rounded-t-[4px] transition-colors ${p.credits > 0 ? 'bg-primary/70 group-hover:bg-primary group-focus-visible:bg-primary' : 'bg-transparent'}`}
                style={{ height: max() > 0 && p.credits > 0 ? `${Math.max(3, (p.credits / max()) * 100)}%` : '0' }}
              />
            </button>
          )}
        </For>
      </div>
      <div class="flex justify-between text-3xs tabular-nums text-text-muted">
        <span>{props.points.length ? label(props.points[0]!) : ''}</span>
        <span>{props.points.length ? label(props.points[props.points.length - 1]!) : ''}</span>
      </div>
    </div>
  );
}
