import { For, Show, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useLocation } from '@solidjs/router';
import { Button, Icon, IconHolder, Spinner } from '@/components/ui';
import { me, login, logout, type SessionUser } from '@/api/acp';
import { href, routePath } from '@/router';

/**
 * AppShell — the console's one layout. Phone-first liquid glass: a left glass
 * rail on desktop, a top bar + slide-in drawer on phone. It also gates the whole
 * app on the OIDC session: unauthenticated visitors get a sign-in screen, never
 * the admin surface.
 *
 * This replaces the template's Layout/Toolbar/Sidebar/ProfileMenu — the console
 * has three screens and one identity, so the template's tenant/notifications/
 * theme/search chrome was all removed rather than hidden.
 */

interface NavItem {
  href: string;
  label: string;
  icon: string;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Overview', icon: 'monitoring' },
  { href: '/accounts', label: 'Accounts', icon: 'group' },
  { href: '/logs', label: 'Logs', icon: 'receipt_long' },
  { href: '/playground', label: 'Playground', icon: 'forum' },
];

type AuthState = 'loading' | 'in' | 'out';

export function AppShell(props: { title: string; subtitle?: string; children: JSX.Element }): JSX.Element {
  const [state, setState] = createSignal<AuthState>('loading');
  const [user, setUser] = createSignal<SessionUser | null>(null);
  const [drawer, setDrawer] = createSignal(false);

  // One-shot session check at setup (Solid 2 has no onMount).
  void (async () => {
    const u = await me();
    setUser(u);
    setState(u ? 'in' : 'out');
  })();

  return (
    <Show when={state() !== 'loading'} fallback={<BootSpinner />}>
      <Show when={state() === 'in'} fallback={<SignIn />}>
        <div class="min-h-dvh md:grid md:grid-cols-[260px_1fr]">
          {/* Desktop rail */}
          <aside class="hidden md:flex md:flex-col glass-panel m-3 rounded-3xl p-4 sticky top-3 h-[calc(100dvh-1.5rem)]">
            <Brand />
            <nav class="mt-6 flex flex-col gap-1">
              <For each={NAV}>{(n) => <NavRow item={n} />}</For>
            </nav>
            <div class="mt-auto">
              <UserCard user={user()} />
            </div>
          </aside>

          {/* Phone top bar */}
          <header class="md:hidden sticky top-0 z-30 flex items-center gap-2 px-3 min-h-14 glass-panel border-b border-white/30">
            <Button size="icon" variant="ghost" class="touch-44" aria-label="Open navigation" onClick={() => setDrawer(true)} icon="menu" />
            <span class="flex-1 truncate text-[17px] font-semibold text-text-primary">{props.title}</span>
            <UserMenu user={user()} compact />
          </header>

          {/* Content — fills the full width of the content column */}
          <main class="w-full min-w-0 px-3 sm:px-4 md:px-6 py-4 md:py-6">
            <div class="hidden md:block mb-5">
              <h1 class="text-2xl font-semibold text-text-primary tracking-tight">{props.title}</h1>
              <Show when={props.subtitle}>
                <p class="mt-1 text-sm text-text-secondary">{props.subtitle}</p>
              </Show>
            </div>
            {props.children}
          </main>

          {/* Phone drawer */}
          <Show when={drawer()}>
            <div class="md:hidden fixed inset-0 z-50">
              <div class="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
              <div class="absolute left-0 top-0 h-full w-72 max-w-[85vw] glass-dropdown glass-sheet-full rounded-r-3xl p-4 flex flex-col shadow-2xl">
                <div class="flex items-center justify-between">
                  <Brand />
                  <Button size="icon" variant="ghost" class="touch-44" aria-label="Close navigation" onClick={() => setDrawer(false)} icon="close" />
                </div>
                <nav class="mt-6 flex flex-col gap-1" onClick={() => setDrawer(false)}>
                  <For each={NAV}>{(n) => <NavRow item={n} />}</For>
                </nav>
                <div class="mt-auto">
                  <UserCard user={user()} />
                </div>
              </div>
            </div>
          </Show>
        </div>
      </Show>
    </Show>
  );
}

function Brand(): JSX.Element {
  return (
    <div class="flex items-center gap-2.5">
      <div class="size-9 rounded-full bg-primary/15 text-primary grid place-items-center">
        <Icon name="hub" />
      </div>
      <span class="text-lg font-bold text-text-primary tracking-tight">acp-proxy</span>
    </div>
  );
}

function NavRow(props: { item: NavItem }): JSX.Element {
  const loc = useLocation();
  const active = (): boolean => {
    const path = routePath(loc.pathname); // the location carries the base path; NAV hrefs do not
    return props.item.href === '/' ? path === '/' : path.startsWith(props.item.href);
  };
  return (
    // A plain anchor — the router's preloadLinks intercepts same-origin clicks
    // for client-side navigation (Solid router 2 exports no <A> component). NAV hrefs
    // are base-free route paths (compared with the base-free location above); the
    // rendered href carries the base path so it stays inside the app's mount.
    <a
      href={href(props.item.href)}
      class={`flex items-center gap-3 rounded-full px-3 h-11 touch-44 text-sm font-medium transition-colors ${
        active()
          ? 'bg-primary/15 text-primary'
          : 'text-text-secondary hover:bg-white/40 hover:text-text-primary'
      }`}
    >
      <Icon name={props.item.icon} />
      {props.item.label}
    </a>
  );
}

function UserCard(props: { user: SessionUser | null }): JSX.Element {
  return (
    <div class="rounded-3xl bg-white/40 p-3 flex items-center gap-3">
      <IconHolder icon="account_circle" tone="primary" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-medium text-text-primary">{props.user?.name || props.user?.email || 'Signed in'}</p>
        <Show when={props.user?.email && props.user?.name}>
          <p class="truncate text-xs text-text-muted">{props.user!.email}</p>
        </Show>
      </div>
      <Button size="icon-sm" variant="ghost" class="touch-44" aria-label="Sign out" onClick={() => void logout()} icon="logout" />
    </div>
  );
}

function UserMenu(props: { user: SessionUser | null; compact?: boolean }): JSX.Element {
  return (
    <Button size="icon" variant="ghost" class="touch-44" aria-label="Sign out" onClick={() => void logout()} icon="logout" />
  );
}

function BootSpinner(): JSX.Element {
  return (
    <div class="min-h-dvh grid place-items-center">
      <Spinner size="lg" />
    </div>
  );
}

function SignIn(): JSX.Element {
  return (
    <div class="min-h-dvh grid place-items-center p-6">
      <div class="glass-panel rounded-3xl w-full max-w-sm p-8 text-center flex flex-col items-center gap-5">
        <div class="size-14 rounded-full bg-primary/15 text-primary grid place-items-center">
          <Icon name="hub" size="lg" />
        </div>
        <div>
          <h1 class="text-xl font-semibold text-text-primary">acp-proxy</h1>
          <p class="mt-1.5 text-sm text-text-secondary leading-relaxed">
            Sign in with your account to manage the pool and test the API.
          </p>
        </div>
        <Button size="lg" icon="login" class="touch-44 w-full justify-center" onClick={() => login()}>
          Sign in
        </Button>
      </div>
    </div>
  );
}
