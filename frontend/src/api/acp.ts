/**
 * Client for the acp-proxy backend.
 *
 * The admin API is authenticated by the OIDC session cookie the backend sets
 * after login — so requests just send credentials (same origin), no token in
 * the browser. A 401 means the session expired: bounce to login.
 * The /v1 playground still uses an API key, passed per call.
 *
 * Every URL is relative to `BASE`, never domain-absolute: the console may be mounted
 * under a sub-path (`server.rootPath`, e.g. `/acp-proxy/`). The production build uses
 * a placeholder base the Go server substitutes with the configured root path at serve
 * time (`internal/web`), so one binary serves `/` or any prefix.
 */

/** The app's base path; always ends in `/` (`/` at the root, `/acp-proxy/` under a prefix). */
export const BASE: string = import.meta.env.BASE_URL;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Send the browser to the OAuth login, returning here afterwards. */
export function login(): void {
  const ret = encodeURIComponent(location.pathname + location.search);
  location.href = `${BASE}auth/login?return=` + ret;
}

export interface SessionUser {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}admin/api` + path, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    login();
    throw new ApiError(401, 'session expired');
  }
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new ApiError(res.status, (data.error as string) || `HTTP ${res.status}`);
  }
  return data as T;
}

/** Returns the signed-in user, or null when not authenticated. */
export async function me(): Promise<SessionUser | null> {
  const res = await fetch(`${BASE}auth/me`, { credentials: 'include' });
  if (!res.ok) return null;
  const j = (await res.json()) as { authenticated: boolean; user?: SessionUser };
  return j.authenticated ? (j.user ?? null) : null;
}

/** Clears the session and returns to the sign-in screen. */
export async function logout(): Promise<void> {
  await fetch(`${BASE}auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
  location.href = BASE;
}

// ── Admin types ──────────────────────────────────────────────────────────────

export interface Account {
  id: string;
  username: string;
  disabled: boolean;
  autoLogin: boolean;
  hasPassword: boolean;
  source: string;
  models?: string[];
  lastLoginAt?: string;
  loggedIn: boolean;
  // Runtime health / usage.
  active: boolean;
  email?: string;
  lastCheckAt?: string;
  lastError?: string;
  fails: number;
  creditsUsed: number;
  turnCount: number;
  coolingDown: boolean;
  /** Signed in but kiro-cli resolved no Kiro profile — needs an individual seat. */
  needsSeat: boolean;
  /** Self-managed account (user's own Identity Center, device-flow login). */
  custom: boolean;
  /** The custom account's own Identity Center start URL / region. */
  startUrl?: string;
  region?: string;
  /** A custom account whose sign-in expired and must be re-approved by the user. */
  needsRelogin: boolean;
  /** Persistent usage over the last 30 days (from the request log). */
  usage30d?: { requests: number; errors: number; credits: number; inputTokens: number; outputTokens: number };
}

export interface ManualLogin {
  state: string; // none | starting | waiting_approval | succeeded | failed
  url?: string;
  code?: string;
  username?: string;
  otp?: string;
  error?: string;
}

export interface SyncState {
  lastSyncAt?: string;
  added: number;
  disabled: number;
  total: number;
  error: string;
}

export interface ProxyConfig {
  models: string[];
  defaultModel: string;
  modelAliases: Record<string, string>;
  identityCenter: { startUrl: string; region: string; group: string; autoSync: boolean };
  apiKeys: number;
  idcConfigured: boolean;
  sync: SyncState;
  /** Public API base URL when the API has its own host (e.g. Global Accelerator); '' = this origin. */
  apiUrl?: string;
}

// ── Request log / routing ───────────────────────────────────────────────────

/** One /v1/messages request: which client session went to which kiro account. */
export interface RequestLog {
  id: number;
  time: string;
  apiKey: string;
  sessionKey: string;
  sessionSource: string; // claude-code-header | header | metadata-session | metadata-user | fingerprint | ''
  accountId: string;
  accountUsername: string;
  acpSessionId: string;
  affinity: string; // hit | new | repin | ''
  model: string;
  requestedModel: string;
  stream: boolean;
  stopReason: string;
  inputTokens: number;
  outputTokens: number;
  credits: number;
  latencyMs: number;
  attempts: number;
  failovers: number;
  error?: string;
}

/** A client session pinned to a kiro account. */
export interface ClientSession {
  sessionKey: string;
  source: string;
  apiKey: string;
  accountId: string;
  accountUsername: string;
  firstSeen: string;
  lastSeen: string;
  requests: number;
  credits: number;
  repins: number;
  live: boolean;
}

export interface LogFilter {
  session?: string;
  account?: string;
  status?: '' | 'ok' | 'error';
  before?: number;
  limit?: number;
}

export interface UsagePoint {
  t: string;
  requests: number;
  errors: number;
  credits: number;
  inputTokens: number;
  outputTokens: number;
}

export interface CreditsDetail {
  detail: {
    accountId: string;
    range: string;
    bucket: 'hour' | 'day';
    from: string;
    to: string;
    totals: {
      requests: number;
      errors: number;
      credits: number;
      inputTokens: number;
      outputTokens: number;
      sessions: number;
      avgLatencyMs: number;
    };
    series: UsagePoint[];
    models: { model: string; requests: number; credits: number }[];
    sessions: ClientSession[];
    recent: RequestLog[];
  };
  username: string;
  lifetime: { creditsUsed: number; turnCount: number };
  inFlight: number;
  pinned: number;
  persistent: boolean;
}

export interface Routing {
  accounts: { id: string; username: string; inFlight: number; capacity: number; pinned: number; coolingDown: boolean }[];
  livePins: number;
  affinityTTL: string;
  persistent: boolean;
}

function qs(params: Record<string, string | number | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== 0) u.set(k, String(v));
  const s = u.toString();
  return s ? '?' + s : '';
}

export const api = {
  logs: (f: LogFilter) =>
    admin<{ records: RequestLog[]; nextBefore: number; persistent: boolean }>(
      'GET',
      '/logs' + qs({ session: f.session, account: f.account, status: f.status, before: f.before, limit: f.limit }),
    ).then((r) => ({ ...r, records: r.records ?? [] })),
  sessions: (f: { account?: string; q?: string; limit?: number; offset?: number }) =>
    admin<{ sessions: ClientSession[]; persistent: boolean }>('GET', '/sessions' + qs(f)).then((r) => ({
      ...r,
      sessions: r.sessions ?? [],
    })),
  routing: () => admin<Routing>('GET', '/routing'),
  credits: (id: string, range: string) =>
    admin<CreditsDetail>('GET', `/accounts/${encodeURIComponent(id)}/credits` + qs({ range })),
  config: () => admin<ProxyConfig>('GET', '/config'),
  accounts: () =>
    admin<{ accounts: Account[]; sync: SyncState }>('GET', '/accounts').then((r) => ({
      accounts: r.accounts ?? [],
      sync: r.sync,
    })),
  createAccount: (b: {
    username: string;
    autoLogin: boolean;
    provision: boolean;
    startUrl?: string;
    region?: string;
  }) => admin<{ id: string; username: string }>('POST', '/accounts', b),
  deleteAccount: (id: string) => admin<{ status: string }>('DELETE', '/accounts/' + id),
  loginAccount: (id: string) => admin<{ status: string }>('POST', `/accounts/${id}/login`),
  manualLogin: (id: string) => admin<ManualLogin>('POST', `/accounts/${id}/manual-login`),
  loginStatus: (id: string) => admin<ManualLogin>('GET', `/accounts/${id}/login-status`),
  checkAccount: (id: string) =>
    admin<{ healthy: boolean; loggedIn: boolean; error: string }>('POST', `/accounts/${id}/check`),
  resetPassword: (id: string) => admin<{ status: string }>('POST', `/accounts/${id}/reset-password`),
  sync: () => admin<SyncState>('POST', '/sync'),
  getMFA: () => admin<{ mfaMode: string; enabled: boolean }>('GET', '/mfa'),
  setMFA: (enabled: boolean) => admin<{ enabled: boolean }>('POST', '/mfa', { enabled }),
};

// ── Messages API (the public /v1 surface, exercised by the playground) ─────────

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Stream a completion from /v1/messages, invoking onText for each text delta.
 * Returns the final stop reason. Throws ApiError on a non-200 or an SSE error event.
 */
export async function streamChat(
  opts: {
    apiKey: string;
    model: string;
    messages: ChatMessage[];
    maxTokens: number;
    webSearch?: boolean;
    signal?: AbortSignal;
  },
  onText: (delta: string) => void,
): Promise<{ stopReason: string }> {
  const headers: Record<string, string> = { 'x-api-key': opts.apiKey, 'Content-Type': 'application/json' };
  if (opts.webSearch) headers['X-Acp-Web-Search'] = 'true';
  const res = await fetch(`${BASE}v1/messages`, {
    method: 'POST',
    headers,
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.model,
      max_tokens: opts.maxTokens,
      stream: true,
      messages: opts.messages,
    }),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let msg = `HTTP ${res.status}`;
    try {
      const j = JSON.parse(text) as { error?: { message?: string } };
      if (j.error?.message) msg = j.error.message;
    } catch {
      /* keep HTTP status */
    }
    throw new ApiError(res.status, msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let stopReason = 'end_turn';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const events = buf.split('\n\n');
    buf = events.pop() ?? '';
    for (const block of events) {
      const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      const payload = dataLine.slice(5).trim();
      if (!payload) continue;
      const evt = JSON.parse(payload) as {
        type: string;
        delta?: { type?: string; text?: string; stop_reason?: string };
        error?: { message?: string };
      };
      if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta') {
        onText(evt.delta.text ?? '');
      } else if (evt.type === 'message_delta' && evt.delta?.stop_reason) {
        stopReason = evt.delta.stop_reason;
      } else if (evt.type === 'error') {
        throw new ApiError(502, evt.error?.message ?? 'stream error');
      }
    }
  }
  return { stopReason };
}

// ── A minimal load helper (Solid 2 has no plain createResource export) ─────────

import { type Accessor, createSignal, flush, untrack } from 'solid-js';

export interface Loaded<T> {
  data: Accessor<T | undefined>;
  error: Accessor<string>;
  loading: Accessor<boolean>;
  reload: () => void;
  set: (v: T) => void;
}

/** Fetch once on setup; expose data/error/loading and a reload(). */
export function createLoad<T>(fn: () => Promise<T>): Loaded<T> {
  const [data, setData] = createSignal<T | undefined>();
  const [error, setError] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const run = (): void => {
    fn()
      .then((d) => {
        setData(() => d);
        setError('');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  };
  const reload = (): void => {
    // A caller writes the signal `fn` reads and reloads in the same handler
    // (`setRange(id); data.reload()`). Writes are batched until the microtask, so commit
    // them first, or `fn` fetches with the previous value.
    flush();
    setLoading(true);
    run();
  };
  // The first fetch must not go through `reload()`: this runs in the calling component's
  // body, and a synchronous signal write there throws REACTIVE_WRITE_IN_OWNED_SCOPE in dev,
  // which aborted every page that used createLoad under `vite dev`. `loading` already
  // starts true, so the initial write was redundant anyway; the later writes happen in
  // promise callbacks and event handlers, outside any owned scope. `untrack` because `fn`
  // is a fetch thunk, not a computation: the reactive arguments it reads (a prop, a range
  // signal) are a deliberate snapshot here, and `reload()` re-reads them later.
  untrack(run);
  return { data, error, loading, reload, set: (v: T) => setData(() => v) };
}
