import { toLocale, BCP47, type Locale, type TimeWindow, TIME_WINDOWS } from '@badlen/shared';
import { readStored, unquote } from './storage';

/** App preferences, as cached in localStorage; `preferences.ts` syncs them with the server. */
export const PREF_WINDOW_KEY = 'badlen:pref:window';
export const PREF_DATE_KEY = 'badlen:pref:date';
export const PREF_LANG_KEY = 'badlen:pref:lang';

/**
 * Anything that JSON-encodes leaves `"3m"` in storage, with the quotes, and a quoted
 * value matches no window at all: the preference then takes effect nowhere. The
 * preferences store writes it bare; this keeps reading a quoted value an older build
 * left behind.
 */
export function readDefaultWindow(): TimeWindow {
  const raw = readStored(PREF_WINDOW_KEY);
  const v = raw === null ? null : unquote(raw);
  return v && (TIME_WINDOWS as readonly string[]).includes(v) ? (v as TimeWindow) : '1y';
}

/**
 * The stored language preference. The settings form writes it through
 * `usePersistentState`, which JSON-encodes, so what lands in storage is `"en"`
 * with the quotes; anything reading it back raw matched neither language and fell
 * back to French on every reload. `unquote` accepts both forms, so a browser that
 * already stored either one keeps working.
 */
export function readLangPref(): Locale {
  return toLocale(unquote(readStored(PREF_LANG_KEY) ?? ''));
}

/**
 * BCP 47 tag for date formatting, derived from the language preference. Read from
 * storage rather than from i18next, because i18next itself imports this module.
 */
export function dateLocale(): string {
  return BCP47[readLangPref()];
}

export type DateFormat = 'locale' | 'dmy' | 'iso';

/** Same inherited quoting problem as `readDefaultWindow`. */
export function readDateFormat(): DateFormat {
  const raw = readStored(PREF_DATE_KEY);
  const v = raw === null ? null : unquote(raw);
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
