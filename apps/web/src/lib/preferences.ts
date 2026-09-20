import { useEffect, useState } from 'react';
import { api } from './api';
import { PREF_DATE_KEY, PREF_LANG_KEY, PREF_WINDOW_KEY, type DateFormat } from './prefs';

/**
 * Display preferences that follow the account.
 *
 * Two problems shape this file, and neither is solved by a hook alone.
 *
 * **Provider order.** ThemeProvider and PrivacyProvider sit above AuthProvider in
 * `App.tsx`, so they cannot read the signed-in user through context. Reordering them is a
 * larger change than it looks — AuthProvider lives inside the router it needs for
 * redirects — so the preferences live in a module-level store instead, which anything can
 * read from wherever it sits in the tree.
 *
 * **First paint.** The values arrive from the server after a fetch, but the theme and
 * privacy mode are needed on the very first render. Reading them late would show the page
 * in the wrong palette, and — worse — flash the amounts before hiding them, which is the
 * one thing privacy mode exists to prevent. So localStorage is the synchronous cache: it
 * seeds the store before React runs, and the server's copy replaces it when it lands.
 *
 * The server is the source of truth. localStorage is only how it survives a reload.
 */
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
   * A net-worth milestone the reader set for themselves on /projections, as a decimal
   * string, the shape every amount travels in. The empty string is a reader taking it
   * back. The server is what puts it on the ladder; this is only how the form knows what
   * it is editing.
   */
  customMilestone?: string;
  /**
   * The reference index /performance draws the reader's curve against, a key of
   * `BENCHMARKS`. The server holds the same closed list and answers the default for
   * anything else, so a stale value here costs a comparison nothing.
   */
  benchmark?: string;
}

/**
 * Where each preference is cached. These are the keys the app already wrote before the
 * server knew about any of this, so an existing reader keeps their choices on upgrade
 * instead of being reset to the defaults.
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
};

/**
 * Written and read as bare strings, not JSON.
 *
 * `skin` and `themeMode` because that is what ThemeProvider always wrote. The other three
 * because the non-React readers in `prefs.ts` compare the raw value — `readDefaultWindow`
 * against TIME_WINDOWS, `readDateFormat` against its three literals — and a JSON-quoted
 * `"3m"` matches neither. Writing one of these through anything that JSON-encodes leaves
 * the default window and the date format taking effect nowhere, silently: only
 * `readLangPref` has a tolerance for a quoted value.
 *
 * Reading still accepts a quoted value, so a browser holding one from an older build keeps
 * its choice instead of silently reverting.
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

/** Strips the quotes an older build's JSON encoding left around a plain string. */
function unquote(raw: string): string {
  return raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

/** `badlen-sidebar` held the word `collapsed`, not a boolean. */
const SIDEBAR_COLLAPSED = 'collapsed';

function readCache<K extends keyof Preferences>(key: K): Preferences[K] | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  const raw = localStorage.getItem(CACHE_KEY[key]);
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

function writeCache<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (key === 'sidebarCollapsed') {
      localStorage.setItem(CACHE_KEY[key], value ? SIDEBAR_COLLAPSED : 'expanded');
    } else if (BARE_STRING_KEYS.has(key)) {
      localStorage.setItem(CACHE_KEY[key], String(value));
    } else {
      localStorage.setItem(CACHE_KEY[key], JSON.stringify(value));
    }
  } catch {
    // Storage unavailable (private mode, quota). The store still holds the value for this
    // session, and the server still has it for the next one.
  }
}

/** Drops a cached value, with the same tolerance for absent storage as `writeCache`. */
function removeCache(key: keyof Preferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CACHE_KEY[key]);
  } catch {
    // Storage unavailable (private mode, quota). Nothing was cached, so nothing to forget.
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
 * set is absent there, and the cached local choice has to survive that rather than be
 * erased by an undefined.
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
 * Forget everything, on sign-out: the next reader on this browser starts clean.
 *
 * The cache goes with the store, or the synchronous seed above would hand the previous
 * reader's palette, language, hidden tiles and privacy mode straight back to the next one.
 * The keys come from `CACHE_KEY`, which is the one list of what this module writes, so a
 * preference added there is forgotten here too instead of being silently left behind.
 *
 * What it does not touch is what it never wrote: `badlen-theme` is the older light/dark-only
 * key ThemeProvider migrates from, and the Tools calculators, the nav folds and the accounts
 * grouping keep their own storage, which is scratch input and device state rather than
 * anything that follows an account.
 */
export function clearPreferences(): void {
  current = {};
  for (const key of Object.keys(CACHE_KEY) as (keyof Preferences)[]) removeCache(key);
  announce();
}

/**
 * Change one preference. Writes the store and the cache at once so the interface reacts
 * immediately, then tells the server without waiting: a failed PATCH must not undo a
 * choice the reader can see they made, and the value is already cached for the reload.
 */
export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  current = { ...current, [key]: value };
  writeCache(key, value);
  announce();
  void api.patch('/auth/me/preferences', { [key]: value }).catch(() => {
    // Offline, or signed out. The cache carries it until the next successful write.
  });
}

/**
 * One preference, as state. Re-renders on any change to the store, the adopt included.
 *
 * The setter takes a value or an updater, like `useState`, so a caller that reasons from
 * the previous value — a toggle, an entry added to a list — can be written the ordinary
 * way.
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
 * The reader's date format, as state, narrowed to the three the app offers.
 *
 * A box that takes a date reads it through this rather than through `readDateFormat`,
 * so changing the setting redraws what is on screen instead of waiting for a reload.
 */
export function useDateFormat(): DateFormat {
  const [raw] = usePreference('dateFormat', 'locale');
  return raw === 'dmy' || raw === 'iso' ? raw : 'locale';
}
