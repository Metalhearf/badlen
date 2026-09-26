import { readStored, writeStored } from './storage';

/** Where the last recovery reload is recorded, for the tab that performed it. */
const KEY = 'badlen-preload-reload';

/**
 * How long a fresh failure still counts as the same one. A reload that fixed the
 * mismatch loads its chunks within a second or two; one that failed again this quickly
 * is a server handing out an index whose chunks it does not have, and reloading on it
 * again only spins.
 */
const WINDOW_MS = 30_000;

/**
 * Whether a failed dynamic import is worth reloading for.
 *
 * True once, then false until the window has passed: an index that keeps pointing at
 * chunks the server cannot serve would otherwise reload the page for ever, and a loop
 * is worse than the hung route it was meant to repair. The stamp lives in
 * `sessionStorage` because it has to survive the reload it authorises and must not
 * outlive the tab.
 */
export function shouldReloadAfterPreloadError(now: number = Date.now()): boolean {
  const stored = readStored(KEY, { session: true });
  const last = Number(stored);
  if (stored !== null && Number.isFinite(last) && now - last < WINDOW_MS) return false;
  // No storage means no way to tell a first failure from a hundredth, so the page stays
  // on the hung route rather than risking the loop.
  return writeStored(KEY, String(now), { session: true });
}
