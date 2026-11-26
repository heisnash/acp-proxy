import { For, Show, createSignal } from 'solid-js';
import { AppShell } from '@/components/app/AppShell';
import {
  Button,
  Card,
  EmptyState,
  IconHolder,
  Notice,
  Select,
  type SelectOption,
  Textarea,
  TextField,
  Toggle,
} from '@/components/ui';
import { api, createLoad, streamChat, type ChatMessage } from '@/api/acp';

const KEY_STORE = 'acp_playground_key';

/**
 * /playground — exercise the public /v1/messages surface with a real API key.
 * Streams the response token by token, so it doubles as a live proof the whole
 * chain (auth → translation → ACP → model) works.
 */
export default function Playground() {
  return (
    <AppShell title="Playground" subtitle="Test the /v1/messages API end to end">
      <PlaygroundBody />
    </AppShell>
  );
}

function PlaygroundBody() {
  const config = createLoad(() => api.config().catch(() => null));
  const [apiKey, setApiKey] = createSignal(localStorage.getItem(KEY_STORE) ?? '');
  const [model, setModel] = createSignal('');
  const [draft, setDraft] = createSignal('');
  const [messages, setMessages] = createSignal<ChatMessage[]>([]);
  const [streaming, setStreaming] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [webSearch, setWebSearch] = createSignal(false);

  const modelOptions = (): SelectOption[] =>
    (config.data()?.models ?? []).map((m) => ({ id: m, label: m }));

  const effectiveModel = (): string => model() || config.data()?.defaultModel || 'claude-opus-5.5';

  const persistKey = (v: string): void => {
    setApiKey(v);
    if (v) localStorage.setItem(KEY_STORE, v);
    else localStorage.removeItem(KEY_STORE);
  };

  const send = async (): Promise<void> => {
    const text = draft().trim();
    if (!text || busy()) return;
    if (!apiKey().trim()) {
      setError('Enter an API key first.');
      return;
    }
    setError('');
    const next: ChatMessage[] = [...messages(), { role: 'user', content: text }];
    setMessages(next);
    setDraft('');
    setStreaming('');
    setBusy(true);
    try {
      let acc = '';
      const { stopReason } = await streamChat(
        { apiKey: apiKey().trim(), model: effectiveModel(), messages: next, maxTokens: 1024, webSearch: webSearch() },
        (delta) => {
          acc += delta;
          setStreaming(acc);
        },
      );
      setMessages([...next, { role: 'assistant', content: acc }]);
      setStreaming('');
      if (stopReason && stopReason !== 'end_turn') setError(`stop reason: ${stopReason}`);
    } catch (e) {
      setError((e as Error).message);
      setMessages(next);
    } finally {
      setBusy(false);
    }
  };

  const reset = (): void => {
    setMessages([]);
    setStreaming('');
    setError('');
  };

  return (
    <div class="flex flex-col gap-4 pb-4">
      <Card padding="lg" class="flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <IconHolder icon="vpn_key" tone="primary" />
          <div class="flex-1">
            <h2 class="text-base font-semibold text-text-primary">Request</h2>
            <p class="text-sm text-text-secondary">Uses an API key (not the admin token)</p>
          </div>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="API key (x-api-key)"
            type="password"
            autocomplete="off"
            value={apiKey()}
            onInput={(e) => persistKey(e.currentTarget.value)}
          />
          <div class="flex flex-col gap-1.5">
            <span class="text-xs font-medium text-text-muted">Model</span>
            <Select
              value={effectiveModel()}
              options={modelOptions()}
              onChange={setModel}
              fullWidth
              placeholder="Pick a model"
            />
          </div>
        </div>
        <label class="flex items-center gap-2.5 text-sm text-text-secondary">
          <Toggle checked={webSearch()} onChange={setWebSearch} />
          Web search — let kiro look up current information and cite sources
        </label>
      </Card>

      <Card padding="lg" class="flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-semibold text-text-primary">Conversation</h2>
          <Show when={messages().length > 0}>
            <Button variant="ghost" size="sm" icon="restart_alt" class="touch-44" onClick={reset}>
              Clear
            </Button>
          </Show>
        </div>

        <Show
          when={messages().length > 0 || streaming()}
          fallback={
            <EmptyState
              icon="forum"
              title="No messages yet"
              description="Send a prompt below to stream a completion from the proxy."
            />
          }
        >
          <div class="flex flex-col gap-3">
            <For each={messages()}>
              {(m) => <Bubble role={m.role} content={m.content} />}
            </For>
            <Show when={streaming()}>
              <Bubble role="assistant" content={streaming()} pending />
            </Show>
          </div>
        </Show>

        <Show when={error()}>
          <Notice tone="error" title="Request failed">
            {error()}
          </Notice>
        </Show>

        <form
          class="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div class="flex-1">
            <Textarea
              placeholder="Type a message…  (Enter to send, Shift+Enter for newline)"
              rows={2}
              value={draft()}
              onInput={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
          </div>
          <Button
            type="submit"
            size="icon-xl"
            icon="arrow_upward"
            aria-label="Send"
            loading={busy()}
            disabled={!draft().trim()}
            class="touch-44"
          />
        </form>
      </Card>
    </div>
  );
}

function Bubble(props: { role: 'user' | 'assistant'; content: string; pending?: boolean }) {
  const isUser = (): boolean => props.role === 'user';
  return (
    <div class={`flex gap-3 ${isUser() ? 'flex-row-reverse' : ''}`}>
      <IconHolder icon={isUser() ? 'person' : 'smart_toy'} tone={isUser() ? 'neutral' : 'primary'} size="sm" />
      <div
        class={`max-w-[80%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
          isUser() ? 'bg-primary text-white' : 'glass-panel text-text-primary'
        }`}
      >
        {props.content}
        <Show when={props.pending}>
          <span class="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-full bg-current align-middle" />
        </Show>
      </div>
    </div>
  );
}
