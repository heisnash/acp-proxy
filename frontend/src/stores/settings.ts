import { createEffect, createRoot, createStore } from 'solid-js';

/**
 * Settings store — user preferences, persisted to `localStorage`.
 *
 * Covers what `/settings/general` renders: three notification toggles, a density select, a
 * language select and a timezone. Add a field by extending `Settings` + `defaultSettings`;
 * `loadFromStorage` merges over the defaults, so a new field does not break a payload
 * saved by an older build.
 *
 * ── Why this is a STORE plus one effect in v2, and not six signals ────────────
 *
 * v1 held six signals and wrapped every setter in
 *
 *     const persist = (set) => (value) => { set(value); save(); };
 *
 * where `save()` read all six signals back and wrote the object. **That shape is broken
 * in Solid 2**, and it is the sharpest read-after-write trap in the migration: v2 batches
 * signal writes to the microtask queue, so a read before the flush returns the OLD value
 * — `setCount(1); count()` is still `0`, which the features doc states outright. `save()`
 * therefore serialises the settings as they were BEFORE the change: the first edit is
 * lost entirely and every later one persists a step behind. Nothing in the UI shows it,
 * because the signal itself is correct and the page re-renders normally. It surfaces on
 * the next RELOAD, as a toggle that silently forgot.
 *
 * Three ways out, and why this one:
 *
 *   · `flush()` between the write and the read — correct, and the features doc reserves
 *     `flush()` for "write, then touch the DOM" precisely because draining the whole
 *     queue to answer one local question is a blunt instrument;
 *   · read the value the setter was handed instead of the signal — works for one field,
 *     but `save()` needs the other five, so five of the six reads are still stale;
 *   · **persist from an EFFECT**, which is what this does. The compute phase serialises
 *     the whole store (reading every field, so it depends on every field) and the effect
 *     phase writes the string. Reading in the compute phase means reading AFTER the
 *     flush, by construction — the hazard is not avoided by discipline, it is unreachable.
 *
 * It also removes the `persist()` wrapper from all six setters, so a new field cannot
 * forget to persist. `defer: true` skips the run at creation, which would otherwise
 * write back exactly what was just read.
 */

export interface NotificationSettings {
  /** Desktop notification when a long-running job finishes. */
  activity: boolean;
  /** Desktop notification when an action needs confirmation. */
  mentions: boolean;
  /** Desktop notification when something fails. */
  errors: boolean;
}

export interface Settings {
  notifications: NotificationSettings;
  /** Row density for tables and lists. */
  density: 'comfortable' | 'compact';
  /** UI language. */
  language: string;
  /** IANA timezone, or 'auto' to follow the browser. */
  timezone: string;
}

const defaultSettings: Settings = {
  notifications: {
    activity: true,
    mentions: true,
    errors: true,
  },
  density: 'comfortable',
  language: 'en',
  timezone: 'auto',
};

const SETTINGS_KEY = 'app-settings';

function loadFromStorage(): Settings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<Settings>;
      // Merge with the defaults so newly-added fields get a value.
      return {
        ...defaultSettings,
        ...parsed,
        notifications: { ...defaultSettings.notifications, ...parsed.notifications },
      };
    }
  } catch (e) {
    /*
     * `localStorage` is absent outside a browser, and this module is imported by the
     * SSR pass that prerenders the shell — so an unreadable store is an expected
     * condition there, not an error worth a stack trace in every build. Defaults are
     * returned below either way.
     */
    if (typeof localStorage !== 'undefined') console.error('Failed to load settings:', e);
  }
  return defaultSettings;
}

function createSettingsStore() {
  const [settings, setSettings] = createStore<Settings>(loadFromStorage());

  /**
   * The one write path. See the header: the compute phase reads (post-flush, so the
   * values are the new ones), the effect phase writes.
   *
   * `JSON.stringify` over the store proxy is doing two jobs at once, both wanted: it
   * touches every field, so this effect depends on all of them and a field added later is
   * covered without being named here; and it yields a string, so an identical re-serialise
   * is caught by the memo's own equality check and does not hit `localStorage` again.
   */
  createEffect(
    () => JSON.stringify(settings),
    (json) => {
      try {
        localStorage.setItem(SETTINGS_KEY, json);
      } catch (e) {
        console.error('Failed to save settings:', e);
      }
    },
    { defer: true },
  );

  /**
   * Raise a desktop notification for `type`, honouring its toggle in `/settings/general`.
   * Silent when the category is off, or when the tab is already focused (the in-app toast
   * covers that case).
   */
  const sendNotification = async (
    type: keyof NotificationSettings,
    title: string,
    body?: string,
  ): Promise<void> => {
    if (!settings.notifications[type]) return;
    if (document.hasFocus()) return;
    if (!('Notification' in window)) return;

    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return;

    // `BASE_URL`-prefixed: a system notification's icon is fetched by the browser from
    // the ORIGIN, so a leading slash points outside a sub-path deployment and the
    // notification silently renders with no icon.
    const notification = new Notification(title, {
      body,
      icon: `${import.meta.env.BASE_URL}assets/icons/icon.svg`,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  };

  /**
   * The surface is deliberately UNCHANGED from v1 — accessor plus setter per field, with
   * the three toggles under `notifications`. Pages read `settingsStore.density()` and call
   * `settingsStore.setDensity(v)`; that the state behind it is now one store rather than
   * six signals is this module's business.
   *
   * The setters take the DRAFT form v2 made the default (`s.density = value`), which
   * replaced v1's `produce()` wrapper and the path-setter spelling both.
   */
  return {
    notifications: {
      activity: () => settings.notifications.activity,
      setActivity: (value: boolean) => setSettings((s) => { s.notifications.activity = value; }),
      mentions: () => settings.notifications.mentions,
      setMentions: (value: boolean) => setSettings((s) => { s.notifications.mentions = value; }),
      errors: () => settings.notifications.errors,
      setErrors: (value: boolean) => setSettings((s) => { s.notifications.errors = value; }),
    },
    density: () => settings.density,
    setDensity: (value: Settings['density']) => setSettings((s) => { s.density = value; }),
    language: () => settings.language,
    setLanguage: (value: string) => setSettings((s) => { s.language = value; }),
    timezone: () => settings.timezone,
    setTimezone: (value: string) => setSettings((s) => { s.timezone = value; }),
    sendNotification,
  };
}

export const settingsStore = createRoot(createSettingsStore);
