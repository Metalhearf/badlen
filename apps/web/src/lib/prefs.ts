import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';

/** App preferences kept locally (no backend). */
export const PREF_WINDOW_KEY = 'badlen:pref:window';
export const PREF_DATE_KEY = 'badlen:pref:date';
export const PREF_LANG_KEY = 'badlen:pref:lang';

export function readDefaultWindow(): TimeWindow {
  const v = localStorage.getItem(PREF_WINDOW_KEY);
  return v && (TIME_WINDOWS as readonly string[]).includes(v) ? (v as TimeWindow) : '1y';
}

export type DateFormat = 'locale' | 'dmy' | 'iso';

export function readDateFormat(): DateFormat {
  const v = localStorage.getItem(PREF_DATE_KEY);
  return v === 'dmy' || v === 'iso' || v === 'locale' ? v : 'locale';
}

/** Format a date according to the user's preference. */
export function formatDate(input: Date | string | number, fmt: DateFormat = readDateFormat()): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (fmt === 'iso') return `${y}-${m}-${day}`;
  if (fmt === 'dmy') return `${day}/${m}/${y}`;
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}
