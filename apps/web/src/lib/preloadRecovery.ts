import { createElement, lazy, type ComponentProps, type ComponentType } from 'react';
import { readStored, writeStored } from './storage';

/** Where the last recovery reload is recorded, for the tab that performed it. */
const KEY = 'badlen-preload-reload';

/**
 * How long a fresh failure still counts as the same one: a reload that failed again this
 * quickly is a server missing its own chunks, and reloading again only spins.
 */
const WINDOW_MS = 30_000;

/**
 * Whether a failed dynamic import is worth reloading for: once, then not until the window
 * has passed, since a reload loop is worse than the hung route. In `sessionStorage`: it
 * must survive the reload and not outlive the tab.
 */
export function shouldReloadAfterPreloadError(now: number = Date.now()): boolean {
  // Offline, the chunk is missing from the cache and not from the server: a reload loses the
  // page for "server unreachable", where the route's own error card would say "offline".
  if (!navigator.onLine) return false;
  const stored = readStored(KEY, { session: true });
  const last = Number(stored);
  if (stored !== null && Number.isFinite(last) && now - last < WINDOW_MS) return false;
  // No storage, no way to tell a first failure from a hundredth: no reload.
  return writeStored(KEY, String(now), { session: true });
}

/**
 * `lazy`, but an import that failed is tried again once the network comes back rather than
 * kept for good: offline, a chunk the cache never held is only waiting for it. Not sooner, or
 * React's own retry after an error would ask for the chunk again and again.
 */
export function retryingLazy<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let failed = false;
  const make = () =>
    lazy(() =>
      load().catch((error: unknown) => {
        failed = true;
        throw error;
      }),
    );
  let Page = make();
  globalThis.addEventListener?.('online', () => {
    if (failed) [failed, Page] = [false, make()];
  });
  return (props: ComponentProps<T>) =>
    createElement(Page as ComponentType<ComponentProps<T>>, props);
}
