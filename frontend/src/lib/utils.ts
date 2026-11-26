import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
// `tr`, not `t` — this module is one of the two directories that must run in a project
// with no i18n layer at all. See lib/translate.ts.
import { tr, formatLocale } from '@/lib/translate';

/**
 * `tailwind-merge` has to be TOLD about a custom font size, or it drops it.
 *
 * It resolves conflicts by parsing class names against its own copy of the scale, and it
 * cannot read `@theme`. For `text-*` it asks "known size, or arbitrary value?" — and if
 * neither, it files the class under text-COLOUR. So a `--text-*` token invented in the
 * stylesheet lands in the colour group, collides with whatever real colour class sits
 * beside it in the same `cn()` call, and the later one wins: the size silently disappears
 * and the element renders at the inherited size.
 *
 * Measured, not hypothetical: `text-17` on the settings row label rendered 16px/20px
 * instead of 17px/21.25px with every gate green, caught only by a pixel diff (YMAX 213).
 * **A new `--text-*` token must be added to this list in the same commit that adds it to
 * `@theme`.** Only the font-size group needs this; radius, spacing, width and blur names
 * are ones tailwind-merge already ships.
 */
const twMerge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: ['3xs', '2xs', '13', '15', '17'] }] } },
});

/**
 * Merge conditional class names, with later Tailwind utilities winning.
 *
 * Still needed in v2, and this is worth being explicit about because v2 deleted
 * `classList` in favour of `class` accepting an array or object. That change removes the
 * need to *choose* between two props; it does not resolve Tailwind CONFLICTS. `class={['p-2',
 * props.class]}` emits both `p-2` and an incoming `p-4`, and which one applies is then
 * decided by their order in the stylesheet rather than by the caller's intent. So: use
 * v2's array form for conditions a component owns, and `cn()` wherever a caller's
 * `props.class` has to be able to override a default.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * "3 min ago" / "2 hours ago" / "Yesterday" — the one relative-time formatter.
 *   - 'long'  (default): "3 minutes ago", "2 hours ago"
 *   - 'short'          : "3m ago", "2h ago"  (compact rows)
 * Empty/absent input yields `fallback` (''), so callers need no `Show` guard.
 *
 * ── Why not `Intl.RelativeTimeFormat` ────────────────────────────────────────
 *
 * It would delete the plural branches below and get every locale's rule right for free,
 * which makes it the obvious rewrite — and it is the wrong one here, for two reasons that
 * only show up downstream. It cannot express "Just now", "Yesterday" or "Tomorrow" (it
 * yields "0 minutes ago", "1 day ago"), so those would have to stay dictionary messages
 * while their neighbours became engine output — one concept, two homes. And the shipped
 * `public/assets/locales/zh.json` translates all twenty-odd `time.*` keys today; dropping
 * the call sites makes every one of them a DEAD key, which `scripts/check-locales.mjs`
 * fails on. The key set is a contract with the locale files, not an implementation detail.
 */
export function formatRelativeTime(
  date: string | Date | undefined | null,
  opts: { style?: 'long' | 'short'; fallback?: string } = {},
): string {
  const { style = 'long', fallback = '' } = opts;
  if (!date) return fallback;
  const past = new Date(date);
  if (Number.isNaN(past.getTime())) return fallback;

  /*
   * ── A future instant is not "Just now" ──────────────────────────────────────
   *
   * `diffMs` used to be signed while every branch assumed it was positive, so an instant
   * AHEAD of now produced a negative `mins`, fell into `mins < 1`, and rendered "Just
   * now". Not a rounding artefact: it mislabels a whole class of fact a console like this
   * is full of — an SLA deadline, a rotation date, the next maintenance window, a task
   * awaiting approval. `Math.abs` for the magnitude, `ahead` for the direction.
   *
   * The 30-second dead band means a few hundred milliseconds of skew between a fixture's
   * resolved timestamp and the browser's clock cannot make a just-created row read "in 0
   * minutes".
   */
  const signedMs = Date.now() - past.getTime();
  const ahead = signedMs < -30_000;
  const diffMs = Math.abs(signedMs);
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(diffMs / 86400000);

  /*
   * The plural CHOICE is made here; the plural FORMS live in the catalogue. Written out
   * per unit rather than through a helper, because `tr` needs the English inline at the
   * call site. A locale with one plural form (Chinese) translates `*One` and `*Other`
   * identically, which is the correct answer rather than a shortcut.
   *
   * Past and future are separate keys, not one message with a `{{ direction }}`
   * placeholder: "in 3 days" and "3 days ago" put the marker at opposite ends of the
   * phrase in English, and a language that inflects the noun cannot express the pair by
   * substituting a word.
   */
  if (mins < 1) return tr('time.justNow', 'Just now');

  if (ahead) {
    if (mins < 60) {
      return style === 'short'
        ? tr('time.inMinuteShort', 'in {{ n }}m', { n: mins })
        : mins === 1
          ? tr('time.inMinuteOne', 'in {{ n }} minute', { n: mins })
          : tr('time.inMinuteOther', 'in {{ n }} minutes', { n: mins });
    }
    if (hours < 24) {
      return style === 'short'
        ? tr('time.inHourShort', 'in {{ n }}h', { n: hours })
        : hours === 1
          ? tr('time.inHourOne', 'in {{ n }} hour', { n: hours })
          : tr('time.inHourOther', 'in {{ n }} hours', { n: hours });
    }
    if (days === 1) return tr('time.tomorrow', 'Tomorrow');
    if (days < 7) {
      return style === 'short'
        ? tr('time.inDayShort', 'in {{ n }}d', { n: days })
        : tr('time.inDayOther', 'in {{ n }} days', { n: days });
    }
    return past.toLocaleDateString(formatLocale());
  }

  if (mins < 60) {
    return style === 'short'
      ? tr('time.minuteShort', '{{ n }}m ago', { n: mins })
      : mins === 1
        ? tr('time.minuteOne', '{{ n }} minute ago', { n: mins })
        : tr('time.minuteOther', '{{ n }} minutes ago', { n: mins });
  }
  if (hours < 24) {
    return style === 'short'
      ? tr('time.hourShort', '{{ n }}h ago', { n: hours })
      : hours === 1
        ? tr('time.hourOne', '{{ n }} hour ago', { n: hours })
        : tr('time.hourOther', '{{ n }} hours ago', { n: hours });
  }
  if (days === 1) return tr('time.yesterday', 'Yesterday');
  if (days < 7) {
    return style === 'short'
      ? tr('time.dayShort', '{{ n }}d ago', { n: days })
      : days === 1
        ? tr('time.dayOne', '{{ n }} day ago', { n: days })
        : tr('time.dayOther', '{{ n }} days ago', { n: days });
  }

  return past.toLocaleDateString(formatLocale());
}

/**
 * A clock time.
 *
 * `formatLocale()` rather than a hardcoded `'en-US'`, and no `hour12` — that flag forced
 * 12-hour AM/PM on every locale, including ones that always write 24-hour. Letting `Intl`
 * decide from the tag is the whole reason to call it.
 */
export function formatTime(date: string | Date): string {
  return new Date(date).toLocaleTimeString(formatLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDate(date: string | Date): string {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  // One message each, not `t('time.today') + ', ' + time`: the separator and the order of
  // the two parts are the translator's business, not this function's.
  if (d.toDateString() === today.toDateString()) {
    return tr('time.todayAt', 'Today, {{ time }}', { time: formatTime(d) });
  }
  if (d.toDateString() === yesterday.toDateString()) {
    return tr('time.yesterdayAt', 'Yesterday, {{ time }}', { time: formatTime(d) });
  }
  return d.toLocaleDateString(formatLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Truncate to `max` characters with a trailing ellipsis. */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
