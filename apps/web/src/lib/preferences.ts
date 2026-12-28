import { useEffect, useState } from 'react';
import {
  toLocale,
  BCP47,
  GRADIENTS,
  type Gradient,
  type Locale,
  type TimeWindow,
  TIME_WINDOWS,
} from '@badlen/shared';
import { clearStored, readStored, unquote, writeStored } from './storage';

/**
 * Display preferences that follow the account: what is stored, how it is read back, and
 * the plain readers the non-React callers use.
 *
 * A module-level store, because ThemeProvider and PrivacyProvider sit above AuthProvider
 * and cannot read the user through context. localStorage is the synchronous cache for the
 * first paint: a late theme shows the wrong palette, a late privacy mode flashes the
 * amounts. The server is the source of truth.
 */
// The settings form's original key names, kept so upgrading keeps the choices.
export const PREF_WINDOW_KEY = 'badlen:pref:window';
export const PREF_DATE_KEY = 'badlen:pref:date';
export const PREF_LANG_KEY = 'badlen:pref:lang';

export type DateFormat = 'locale' | 'dmy' | 'iso';

export interface Preferences {
  skin?: string;
  themeMode?: string;
  colorVision?: string;
  /** A key of `GRADIENTS`; anything else draws none. */
  gradient?: string;
  lang?: string;
  window?: string;
  dateFormat?: string;
  hiddenTiles?: string[];
  sidebarCollapsed?: boolean;
  amountsHidden?: boolean;
  /** A net-worth milestone the reader set, as a decimal string; '' takes it back. */
  customMilestone?: string;
  /** The reference index for /performance, a key of `BENCHMARKS`; the server falls back. */
  benchmark?: string;
  /** The wealth curve's share of the overview's top row, in percent; `OverviewSplit` clamps it. */
  overviewSplit?: number;
  /** The same for the three-card row a wide window draws: where its two rules sit. */
  overviewSplitWide?: number[];
  /** The newest What's new version the reader has opened or turned away; see `lib/whatsNew.ts`. */
  whatsNewSeen?: string;
}

/**
 * Where each preference is cached. `badlen-theme-mode`, not the older light/dark-only
 * `badlen-theme` ThemeProvider still migrates from.
 */
const CACHE_KEY: Record<keyof Preferences, string> = {
  skin: 'badlen-skin',
  themeMode: 'badlen-theme-mode',
  colorVision: 'badlen-color-vision',
  gradient: 'badlen-gradient',
  lang: PREF_LANG_KEY,
  window: PREF_WINDOW_KEY,
  dateFormat: PREF_DATE_KEY,
  hiddenTiles: 'badlen:insights:hidden',
  sidebarCollapsed: 'badlen-sidebar',
  amountsHidden: 'badlen:pref:hideAmounts',
  customMilestone: 'badlen:pref:customMilestone',
  benchmark: 'badlen:pref:benchmark',
  overviewSplit: 'badlen:pref:overviewSplit',
  overviewSplitWide: 'badlen:pref:overviewSplitWide',
  whatsNewSeen: 'badlen:pref:whatsNewSeen',
};

/**
 * Written as bare strings, not JSON: the plain readers compare raw values, and a quoted
 * `"3m"` matches nothing. A quoted value from an older build is still read.
 */
const BARE_STRING_KEYS = new Set<keyof Preferences>([
  'skin',
  'themeMode',
  'colorVision',
  'gradient',
  'lang',
  'window',
  'dateFormat',
  // A query parameter too: a quoted `"sp500"` would be refused with a 400.
  'benchmark',
]);

/** `badlen-sidebar` held the word `collapsed`, not a boolean. */
const SIDEBAR_COLLAPSED = 'collapsed';

function readCache<K extends keyof Preferences>(key: K): Preferences[K] | undefined {
  const raw = readStored(CACHE_KEY[key]);
  if (raw === null) return undefined;
  if (key === 'sidebarCollapsed') return (raw === SIDEBAR_COLLAPSED) as Preferences[K];
  if (BARE_STRING_KEYS.has(key)) return unquote(raw) as Preferences[K];
  try {
    return JSON.parse(raw) as Preferences[K];
  } catch {
    // An older build's shape: let the default stand.
    return undefined;
  }
}

// A refused store loses nothing: the module store and the server still hold the value.
function writeCache<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  if (key === 'sidebarCollapsed') {
    writeStored(CACHE_KEY[key], value ? SIDEBAR_COLLAPSED : 'expanded');
  } else if (BARE_STRING_KEYS.has(key)) {
    writeStored(CACHE_KEY[key], String(value));
  } else {
    writeStored(CACHE_KEY[key], JSON.stringify(value));
  }
}

function seedFromCache(): Preferences {
  const seeded: Preferences = {};
  for (const key of Object.keys(CACHE_KEY) as (keyof Preferences)[]) {
    const value = readCache(key);
    if (value !== undefined) (seeded as Record<string, unknown>)[key] = value;
  }
  return seeded;
}

let current: Preferences = seedFromCache();
const listeners = new Set<() => void>();

function announce(): void {
  for (const notify of listeners) notify();
}

export function getPreferences(): Preferences {
  return current;
}

export function subscribeToPreferences(notify: () => void): () => void {
  listeners.add(notify);
  return () => void listeners.delete(notify);
}

/**
 * Adopt what the server holds, once the user is known and after every write. Only the keys
 * it has: a preference never set there keeps the local choice.
 */
export function adoptServerPreferences(fromServer: Preferences | undefined): void {
  if (!fromServer) return;
  const next: Preferences = { ...current };
  for (const [key, value] of Object.entries(fromServer)) {
    if (value === undefined || value === null) continue;
    (next as Record<string, unknown>)[key] = value;
    writeCache(key as keyof Preferences, value as never);
  }
  current = next;
  announce();
}

/** Set while a sign-out has not reached the server; it must outlive the very sign-out that set it. */
export const LOGOUT_PENDING_KEY = 'badlen:logout-pending';

/** What a sign-out leaves on purpose: state of this browser, not of the reader. */
const SURVIVES_SIGN_OUT = ['badlen:update:dismissed', LOGOUT_PENDING_KEY];

/**
 * Forget everything on sign-out, the cache included, or the seed would hand the previous
 * reader's palette and privacy mode to the next. Every key the application wrote, not a
 * list: a typed salary or loan amount once survived a list of eleven.
 */
export function clearPreferences(): void {
  current = {};
  clearStored(SURVIVES_SIGN_OUT);
  announce();
}

/** The account this browser's store was last written for. */
const OWNER_KEY = 'badlen:owner';

/**
 * Called from the render that first shows `reader`, before any page reads the store: a
 * session that ended without signing out (the browser closed, the session expired) left
 * the previous account's typed figures and choices here. A different reader drops them
 * all, but the language the sign-in screen was just shown in. Silent: the server's
 * preferences are adopted and announced right after.
 *
 * A store nobody claimed is adopted as it is: it predates the stamp, or a sign-out already
 * emptied it, and an account the server holds no preference for has its only copy here.
 */
export function claimStoreFor(reader: string): void {
  const owner = readStored(OWNER_KEY);
  if (owner === reader) return;
  if (owner !== null) {
    clearStored([...SURVIVES_SIGN_OUT, PREF_LANG_KEY]);
    current = current.lang === undefined ? {} : { lang: current.lang };
  }
  writeStored(OWNER_KEY, reader);
}

/**
 * Calls `onOther` when another tab of this browser claims the store for someone other than
 * `reader`: this tab's memory, and every write it would send with the new cookie, are then
 * the previous reader's.
 */
export function watchOwner(reader: string, onOther: () => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key === OWNER_KEY && e.newValue !== null && e.newValue !== reader) onOther();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/**
 * The transport, imported on the first write: `lib/api` reads `readLangPref`, and a
 * circular import between two modules that run code at load hangs a suite. One promise
 * kept, so two writes a click apart reach the server in the order they were made.
 */
let transport: Promise<typeof import('./api')> | null = null;

const sendPreference = (body: Partial<Preferences>): Promise<unknown> =>
  (transport ??= import('./api')).then(({ api }) => api.patch('/auth/me/preferences', body));

/**
 * Change one preference: store and cache at once, then the server without waiting, since a
 * failed PATCH must not undo a choice the reader sees they made.
 */
export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  current = { ...current, [key]: value };
  writeCache(key, value);
  announce();
  void sendPreference({ [key]: value }).catch(() => {
    // Offline, or signed out; the cache carries it.
  });
}

/** One preference, as state; the setter takes a value or an updater, like `useState`. */
export function usePreference<K extends keyof Preferences>(
  key: K,
  fallback: NonNullable<Preferences[K]>,
): [
  NonNullable<Preferences[K]>,
  (
    next:
      | NonNullable<Preferences[K]>
      | ((prev: NonNullable<Preferences[K]>) => NonNullable<Preferences[K]>),
  ) => void,
] {
  const [value, setValue] = useState(() => current[key] ?? fallback);
  useEffect(() => subscribeToPreferences(() => setValue((prev) => current[key] ?? prev)), [key]);

  const effective = (value ?? fallback) as NonNullable<Preferences[K]>;
  const set = (
    next:
      | NonNullable<Preferences[K]>
      | ((prev: NonNullable<Preferences[K]>) => NonNullable<Preferences[K]>),
  ) => {
    const resolved =
      typeof next === 'function'
        ? (next as (prev: NonNullable<Preferences[K]>) => NonNullable<Preferences[K]>)(effective)
        : next;
    setPreference(key, resolved);
  };
  return [effective, set];
}

/** The light behind the overview's cards, narrowed to the four the app offers. */
export function useGradient(): [Gradient, (next: Gradient) => void] {
  const [raw, set] = usePreference('gradient', 'none');
  return [toGradient(raw), set];
}

function toGradient(value: string | undefined): Gradient {
  return (GRADIENTS as readonly string[]).includes(value ?? '') ? (value as Gradient) : 'none';
}

/** The reader's date format, as state, so changing the setting redraws what is on screen. */
export function useDateFormat(): DateFormat {
  const [raw] = usePreference('dateFormat', 'locale');
  return toDateFormat(raw);
}

/**
 * The readers below take the cached value: i18next, the fetch wrapper and the axis
 * formatters call them outside React and before it.
 */

/** The window the dashboard and the charts open on. */
export function readDefaultWindow(): TimeWindow {
  return toTimeWindow(readCache('window'));
}

function toTimeWindow(value: string | undefined): TimeWindow {
  return value && (TIME_WINDOWS as readonly string[]).includes(value)
    ? (value as TimeWindow)
    : '1y';
}

/** The first language the browser lists that the app is written in, French when none is. */
function browserLocale(): Locale {
  const listed = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  const known = listed.find((tag) => /^(fr|en)\b/i.test(tag));
  return toLocale(known);
}

/** The stored language preference; until one is made, the browser's. */
export function readLangPref(): Locale {
  const stored = readCache('lang');
  return stored === undefined ? browserLocale() : toLocale(stored);
}

/** BCP 47 tag for date formatting, from storage: i18next itself imports this module. */
export function dateLocale(): string {
  return BCP47[readLangPref()];
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * A formatter per locale and option set. Building an `Intl.DateTimeFormat` costs about a
 * millisecond, so a chart naming its 5 841 rows built one per row and froze a phone for
 * 785 ms; the tag is part of the key, so a language switch still gets its own.
 */
export function dateFormatter(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let fmt = formatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, fmt);
  }
  return fmt;
}

/** The notation dates are written in, narrowed to the three the app offers. */
export function readDateFormat(): DateFormat {
  return toDateFormat(readCache('dateFormat'));
}

function toDateFormat(value: string | undefined): DateFormat {
  return value === 'dmy' || value === 'iso' || value === 'locale' ? value : 'locale';
}

/** Format a date according to the reader's preference. */
export function formatDate(
  input: Date | string | number,
  fmt: DateFormat = readDateFormat(),
): string {
  const t = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(t.getTime())) return String(input);
  // A stored day travels as UTC midnight, the evening before west of Greenwich: keep its own day.
  const d =
    input instanceof Date || t.getTime() % 86_400_000 !== 0
      ? t
      : new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (fmt === 'iso') return `${y}-${m}-${day}`;
  if (fmt === 'dmy') return `${day}/${m}/${y}`;
  return dateFormatter(dateLocale(), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
