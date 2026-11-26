import { For, Show, createSignal } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { AppShell } from '@/components/app/AppShell';
import {
  Badge,
  Button,
  Card,
  IconHolder,
  Notice,
  SkeletonStatRow,
  StatRow,
  type StatItem,
  Toggle,
  toast,
} from '@/components/ui';
import { api, BASE, createLoad, type Account } from '@/api/acp';
import { paths } from '@/router';

/**
 * / — the acp-proxy overview (dashboard archetype): a stat row, the public
 * endpoint card, the instance MFA control, and quick actions.
 */
export default function Overview() {
  return (
    <AppShell title="Overview" subtitle="Anthropic-compatible proxy over your ACP accounts">
      <OverviewBody />
    </AppShell>
  );
}

function OverviewBody() {
  const navigate = useNavigate();
  // One config fetch, shared: MFA status exists only with a managed Identity Center
  // (idcConfigured) — without one /admin/api/mfa answers 400, so it is not asked.
  const configReq = api.config();
  const config = createLoad(() => configReq);
  const accounts = createLoad(() => api.accounts());
  const mfa = createLoad(async () => ((await configReq).idcConfigured ? api.getMFA() : null));
  const [mfaBusy, setMfaBusy] = createSignal(false);

  const stats = (): StatItem[] => {
    const c = config.data();
    const a: Account[] = accounts.data()?.accounts ?? [];
    return [
      { label: 'Accounts', value: String(a.length), icon: 'group', tone: 'primary' },
      {
        label: 'Logged in',
        value: String(a.filter((x) => x.loggedIn || x.hasPassword).length),
        icon: 'verified_user',
        tone: 'success',
      },
      { label: 'Models', value: String(c?.models.length ?? 0), icon: 'network_intelligence' },
      { label: 'API keys', value: String(c?.apiKeys ?? 0), icon: 'key' },
    ];
  };

  const toggleMfa = async (enabled: boolean): Promise<void> => {
    setMfaBusy(true);
    try {
      await api.setMFA(enabled);
      const m = mfa.data();
      if (m) mfa.set({ ...m, enabled, mfaMode: enabled ? 'CONTEXT_AWARE' : 'DISABLED' });
      toast.success(`MFA ${enabled ? 'enabled' : 'disabled'}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMfaBusy(false);
    }
  };

  // The API may live on its own host (server.apiURL, e.g. Global Accelerator) while the
  // console is served from another (CloudFront); otherwise it is this origin + base path.
  const endpoint = (): string => {
    const api = config.data()?.apiUrl?.replace(/\/$/, '');
    return api ? `${api}/v1/messages` : `${location.origin}${BASE}v1/messages`;
  };

  return (
    <div class="flex flex-col gap-4 pb-4">
      <Show when={config.data() || accounts.data()} fallback={<SkeletonStatRow cols={4} />}>
        <StatRow stats={stats()} cols={4} />
      </Show>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card padding="lg" class="flex flex-col gap-4">
          <div class="flex items-center gap-3">
            <IconHolder icon="api" tone="primary" />
            <div>
              <h2 class="text-base font-semibold text-text-primary">Public endpoint</h2>
              <p class="text-sm text-text-secondary">Anthropic Messages API, drop-in compatible</p>
            </div>
          </div>
          <div class="rounded-2xl glass-input px-4 py-3 font-mono text-sm text-text-primary break-all">
            {endpoint()}
          </div>
          <p class="text-sm text-text-secondary leading-relaxed">
            Send requests with the header <code class="rounded bg-black/5 px-1.5 py-0.5">x-api-key</code> and a
            configured key. The official Anthropic SDKs work unchanged — point <code class="rounded bg-black/5 px-1.5 py-0.5">base_url</code> here.
          </p>
          <Show when={config.data()}>
            {(c) => (
              <div class="flex flex-wrap gap-1.5">
                <For each={c().models}>
                  {(m) => (
                    <Badge variant={m === c().defaultModel ? 'primary' : 'default'}>
                      {m}
                      {m === c().defaultModel ? ' · default' : ''}
                    </Badge>
                  )}
                </For>
              </div>
            )}
          </Show>
          <div>
            <Button variant="secondary" icon="forum" class="touch-44" onClick={() => navigate(paths.playground())}>
              Open playground
            </Button>
          </div>
        </Card>

        <Card padding="lg" class="flex flex-col gap-4">
          <div class="flex items-center gap-3">
            <IconHolder icon="shield" tone={mfa.data()?.enabled ? "warning" : "success"} />
            <div class="flex-1">
              <h2 class="text-base font-semibold text-text-primary">Multi-factor auth</h2>
              <p class="text-sm text-text-secondary">Identity Center, instance-wide</p>
            </div>
            <Toggle
              checked={mfa.data()?.enabled ?? false}
              disabled={mfaBusy() || !mfa.data()}
              onChange={(v) => void toggleMfa(v)}
            />
          </div>
          <Show
            when={mfa.data()}
            fallback={<Show when={mfa.loading()}><p class="text-sm text-text-muted">Loading MFA status…</p></Show>}
          >
            {(m) => (
              <Notice tone={m().enabled ? 'warning' : 'info'} title={`Mode: ${m().mfaMode}`}>
                {m().enabled
                  ? 'Automated device-flow login requires MFA to be off for the accounts in the pool.'
                  : 'MFA is off, so pooled accounts can complete headless device-flow login.'}
              </Notice>
            )}
          </Show>
          <Show when={config.data() && !config.data()!.idcConfigured}>
            <Notice tone="warning" title="Identity Center not configured">
              Account provisioning, password reset and MFA control are disabled.
            </Notice>
          </Show>
        </Card>
      </div>

      <Card padding="lg">
        <div class="flex items-center gap-3">
          <IconHolder icon="group" tone="primary" />
          <div class="flex-1">
            <h2 class="text-base font-semibold text-text-primary">Accounts</h2>
            <p class="text-sm text-text-secondary">
              Manage the kiro accounts backing the pool — add, log in, reset passwords.
            </p>
          </div>
          <Button icon="arrow_forward" iconPosition="right" class="touch-44" onClick={() => navigate(paths.accounts())}>
            Manage
          </Button>
        </div>
      </Card>
    </div>
  );
}
