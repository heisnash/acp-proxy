import { Errored, Loading, onSettled } from 'solid-js';
import { Router } from './router';
import { Toaster } from './components/ui/Toast';
import { locale, t } from './stores/i18n';
import { setStreamLanguage } from './lib/streamClient';
import './styles/index.css';

/**
 * Application root. The console talks only to its own backend (no mock worker),
 * so there is no startup gate — the shell renders immediately and each screen
 * checks the OIDC session itself (see AppShell).
 */

setStreamLanguage(locale);

const bootDone = (): void => {
  (window as unknown as { __appReady?: () => void }).__appReady?.();
};

function Crashed(props: { error: () => unknown; reset: () => void }) {
  onSettled(bootDone);
  const detail = (): string => {
    const err = props.error();
    return err instanceof Error ? (err.stack ?? err.message) : String(err);
  };
  return (
    <div class="min-h-dvh flex items-center justify-center p-6">
      <div class="glass-panel rounded-3xl w-full max-w-lg p-6">
        <p class="text-lg font-semibold text-text-primary">{t('copy.crashed')}</p>
        <p class="mt-2 text-sm text-text-secondary leading-relaxed">{t('copy.crashedHint')}</p>
        <pre class="mt-4 max-h-48 overflow-auto rounded-2xl bg-black/5 p-3 text-xs text-text-muted whitespace-pre-wrap">
          {detail()}
        </pre>
        <button
          type="button"
          class="mt-4 rounded-full px-5 h-11 text-sm font-semibold bg-primary text-white hover:opacity-90 transition-opacity"
          onClick={props.reset}
        >
          {t('copy.retry')}
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <Toaster />
      <Router>
        {(props) => {
          onSettled(bootDone);
          return (
            <Errored fallback={(err, reset) => <Crashed error={err} reset={reset} />}>
              <Loading fallback={null}>{props.children}</Loading>
            </Errored>
          );
        }}
      </Router>
    </>
  );
}
