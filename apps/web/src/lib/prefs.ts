import { toLocale, BCP47, type Locale, type TimeWindow, TIME_WINDOWS } from '@badlen/shared';

/** App preferences kept locally (no backend). */
export const PREF_WINDOW_KEY = 'badlen:pref:window';
export const PREF_DATE_KEY = 'badlen:pref:date';
export const PREF_LANG_KEY = 'badlen:pref:lang';

/**
 * Reads a preference, tolerating the absence of storage. Every figure and date on
 * screen goes through one of the helpers below, so a browser that denies
 * localStorage (private mode, a locked-down profile) must fall back to the
 * defaults rather than take the whole interface down.
 */
function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Same tolerance as `readLangPref` below, and for the same reason it needed one: the
 * settings form used to write through `usePersistentState`, which JSON-encodes, so storage
 * held `"3m"` with the quotes and this matched no window at all — the preference never
 * took effect on the dashboard. The preferences store writes it bare now; this keeps
 * reading a value an older build left behind.
 */
export function readDefaultWindow(): TimeWindow {
  const raw = read(PREF_WINDOW_KEY);
  const v = raw?.startsWith('"') ? raw.slice(1, -1) : raw;
  return v && (TIME_WINDOWS as readonly string[]).includes(v) ? (v as TimeWindow) : '1y';
}

/**
 * The stored language preference. The settings form writes it through
 * `usePersistentState`, which JSON-encodes, so what lands in storage is `"en"`
 * with the quotes; anything reading it back raw matched neither language and fell
 * back to French on every reload. Both forms are accepted, so a browser that
 * already stored either one keeps working.
 */
export function readLangPref(): Locale {
  const raw = read(PREF_LANG_KEY);
  return toLocale(raw?.startsWith('"') ? raw.slice(1, -1) : raw);
}

/**
 * BCP 47 tag for date formatting, derived from the language preference. Read from
 * storage rather than from i18next, because i18next itself imports this module.
 */
export function dateLocale(): string {
  return BCP47[readLangPref()];
}

export type DateFormat = 'locale' | 'dmy' | 'iso';

/** Same inherited quoting problem as `readDefaultWindow`, same tolerance. */
export function readDateFormat(): DateFormat {
  const raw = read(PREF_DATE_KEY);
  const v = raw?.startsWith('"') ? raw.slice(1, -1) : raw;
  return v === 'dmy' || v === 'iso' || v === 'locale' ? v : 'locale';
}

/** Format a date according to the user's preference. */
export function formatDate(
  input: Date | string | number,
  fmt: DateFormat = readDateFormat(),
): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (fmt === 'iso') return `${y}-${m}-${day}`;
  if (fmt === 'dmy') return `${day}/${m}/${y}`;
  return new Intl.DateTimeFormat(dateLocale(), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
