import { useEffect, useState } from 'react';
import { toLocale, BCP47, type Locale, type TimeWindow, TIME_WINDOWS } from '@badlen/shared';
import { clearStored, readStored, unquote, writeStored } from './storage';

/**
 * Display preferences that follow the account: what is stored, how it is read back, and
 * the plain readers the non-React callers use.
 *
 * Two problems shape this file, and neither is solved by a hook alone.
 *
 * **Provider order.** ThemeProvider and PrivacyProvider sit above AuthProvider, so they
 * cannot read the signed-in user through context, and AuthProvider lives inside the router
 * it needs for redirects. So the preferences live in a module-level store instead, which
 * anything can read from wherever it sits in the tree.
 *
 * **First paint.** The values arrive from the server after a fetch, but the theme and
 * privacy mode are needed on the very first render: reading them late would show the wrong
 * palette and flash the amounts before hiding them, which is the one thing privacy mode
 * exists to prevent. So localStorage is the synchronous cache.
 *
 * The server is the source of truth. localStorage is only how it survives a reload.
 */
// The three keys the settings form has always written, kept under their original names: a
// reader upgrading keeps the choices they made.
export const PREF_WINDOW_KEY = 'badlen:pref:window';
export const PREF_DATE_KEY = 'badlen:pref:date';
export const PREF_LANG_KEY = 'badlen:pref:lang';

/**
 * Which drawing the wealth screen leads with, by the key of a `WEALTH_SHAPES` entry.
 *
 * Local to the browser like the other view picks of the app, and read back through a
 * lookup that falls back to the first shape: a key naming a shape a later build no longer
 * offers costs the reader the default and never an empty card.
 */
export const PREF_WEALTH_SHAPE_KEY = 'badlen:pref:wealthShape';

export type DateFormat = 'locale' | 'dmy' | 'iso';

export interface Preferences {
  skin?: string;
  themeMode?: string;
  lang?: string;
  window?: string;
  dateFormat?: string;
  hiddenTiles?: string[];
  sidebarCollapsed?: boolean;
  amountsHidden?: boolean;
  /**
   * A net-worth milestone the reader set for themselves, as a decimal string; the empty
   * string is a reader taking it back. The server is what puts it on the ladder.
   */
  customMilestone?: string;
  /**
   * The reference index /performance draws the reader's curve against, a key of
   * `BENCHMARKS`. The server holds the same closed list and answers the default for
   * anything else, so a stale value here costs a comparison nothing.
   */
  benchmark?: string;
  /**
   * How much of the overview's top row the wealth curve takes, in percent. The reader
   * moves it with the rule between the two panels; `OverviewSplit` holds the bounds and
   * clamps whatever is stored, so a value from a build with other bounds costs nothing.
   */
  overviewSplit?: number;
}

/**
 * Where each preference is cached.
 *
 * `badlen-theme-mode`, not `badlen-theme`: the latter is the older light/dark-only key
 * ThemeProvider still migrates from, and reading it here would resurrect a preference the
 * reader has since changed.
 */
const CACHE_KEY: Record<keyof Preferences, string> = {
  skin: 'badlen-skin',
  themeMode: 'badlen-theme-mode',
  lang: PREF_LANG_KEY,
  window: PREF_WINDOW_KEY,
  dateFormat: PREF_DATE_KEY,
  hiddenTiles: 'badlen:insights:hidden',
  sidebarCollapsed: 'badlen-sidebar',
  amountsHidden: 'badlen:pref:hideAmounts',
  customMilestone: 'badlen:pref:customMilestone',
  benchmark: 'badlen:pref:benchmark',
  overviewSplit: 'badlen:pref:overviewSplit',
};

/**
 * Written and read as bare strings, not JSON, because the plain readers at the foot of this
 * file compare the raw value and a JSON-quoted `"3m"` matches none of their literals. Writing
 * one of these through anything that JSON-encodes leaves the preference taking effect
 * nowhere, silently.
 *
 * Reading still accepts a quoted value, so a browser holding one from an older build keeps
 * its choice.
 */
const BARE_STRING_KEYS = new Set<keyof Preferences>([
  'skin',
  'themeMode',
  'lang',
  'window',
  'dateFormat',
  // Bare like the five above, and for a reason of its own: it travels to the API as a
  // query parameter, so a JSON-quoted `"sp500"` would reach the server as a key it
  // refuses and the reader would be answered a 400 for a choice they made in one click.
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
    // A value written by an older build in a shape this one does not parse: ignore it
    // rather than throw, and let the default stand until the reader chooses again.
    return undefined;
  }
}

// A refused store loses nothing that matters: the module store still holds the value for
// this session, and the server still has it for the next one.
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
 * Adopt what the server holds. Called by AuthProvider once the user is known, and again
 * after every write, since the endpoint returns the merged result.
 *
 * Server keys win, but only the ones it actually has: a preference the reader has never
 * set is absent there, and the cached local choice has to survive that.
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

/**
 * What a sign-out leaves behind on purpose: state of this browser rather than of whoever
 * was signed in. A notice waved away names the build this machine is served, so showing
 * it again to the next person says nothing about who was here before them.
 */
const SURVIVES_SIGN_OUT = ['badlen:update:dismissed'];

/**
 * Forget everything, on sign-out: the next reader on this browser starts clean.
 *
 * The cache goes with the store, or the synchronous seed above would hand the previous
 * reader's palette and privacy mode straight back to the next one.
 *
 * Everything the application wrote, and not the eleven keys of `CACHE_KEY` alone. Those
 * eleven were an inventory of what to remove, and what it left behind was called scratch
 * input: a monthly gross salary, two household incomes, a declared debt, a loan amount, a
 * declared wealth and a table's search string, all typed by the reader, none of them ever
 * sent anywhere, and all seeded back into the forms by `usePersistentState` for whoever
 * signed in next on the same browser. Naming what survives instead is what makes the key
 * somebody adds tomorrow go without their having to think of it.
 */
export function clearPreferences(): void {
  current = {};
  clearStored(SURVIVES_SIGN_OUT);
  announce();
}

/**
 * The transport, fetched when the first write needs it rather than imported.
 *
 * `lib/api` reads `readLangPref` below for the header it sends, so importing it here
 * would close a circle between the two modules, and a circle of two modules that both
 * run code at import is a suite that hangs before its first file rather than an error
 * anybody can read.
 *
 * The one promise is kept, and not a fresh `import()` per write: two writes a click apart
 * would otherwise chain onto two different promises, the second of them already resolved,
 * and reach the server in the order they finished loading rather than the order the reader
 * made them.
 */
let transport: Promise<typeof import('./api')> | null = null;

const sendPreference = (body: Partial<Preferences>): Promise<unknown> =>
  (transport ??= import('./api')).then(({ api }) => api.patch('/auth/me/preferences', body));

/**
 * Change one preference. Writes the store and the cache at once so the interface reacts
 * immediately, then tells the server without waiting: a failed PATCH must not undo a
 * choice the reader can see they made, and the value is already cached for the reload.
 */
export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  current = { ...current, [key]: value };
  writeCache(key, value);
  announce();
  void sendPreference({ [key]: value }).catch(() => {
    // Offline, or signed out. The cache carries it until the next successful write.
  });
}

/**
 * One preference, as state. Re-renders on any change to the store, the adopt included. The
 * setter takes a value or an updater, like `useState`, so a caller that reasons from the
 * previous value can be written the ordinary way.
 */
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

/**
 * The reader's date format, as state, narrowed to the three the app offers. A box that
 * takes a date reads it through this rather than through `readDateFormat`, so changing the
 * setting redraws what is on screen instead of waiting for a reload.
 */
export function useDateFormat(): DateFormat {
  const [raw] = usePreference('dateFormat', 'locale');
  return toDateFormat(raw);
}

/**
 * The readers below take the cached value rather than the store, because they are called
 * from outside React and from before it: i18next, the fetch wrapper and every axis
 * formatter read them, and a test that seeds storage by hand expects to be read.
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

/** The stored language preference. */
export function readLangPref(): Locale {
  return toLocale(readCache('lang') ?? '');
}

/**
 * BCP 47 tag for date formatting, derived from the language preference. Read from
 * storage rather than from i18next, because i18next itself imports this module.
 */
export function dateLocale(): string {
  return BCP47[readLangPref()];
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
