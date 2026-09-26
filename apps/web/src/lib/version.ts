/**
 * The version of Badlen this page was compiled from, and the one the server is serving
 * now. When they differ, the browser is showing an interface that has been replaced.
 *
 * One marker for both, the committed `VERSION` file at the root: vite compiles it into
 * `__APP_VERSION__` and the API serves the same file at `GET /version`. A second notion of
 * version would only have to be forgotten once to make the comparison lie.
 */
import { readStored, writeStored } from './storage';

/** What this page is. Fixed at build time, so it never changes under the reader. */
export const APP_VERSION = __APP_VERSION__;

/** The version whose notice the reader has already waved away. */
const DISMISSED_KEY = 'badlen:update:dismissed';

/**
 * What the server is serving, or null when the answer cannot be trusted. Silence is the
 * only safe reading of null, the alternative being to announce an update on the strength
 * of a failed request.
 *
 * A plain `fetch` rather than `api.get` or a react-query query: there is no session
 * involved, and a query would enter the cache, where `ServerOutageBanner` counts failures
 * -- a background check nobody asked for could then put an outage banner over a working app.
 *
 * `no-store` because the whole question is what is being served right now.
 */
export async function fetchServedVersion(): Promise<string | null> {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown };
    return typeof body.version === 'string' && body.version !== '' ? body.version : null;
  } catch {
    return null;
  }
}

export function readDismissedVersion(): string | null {
  return readStored(DISMISSED_KEY);
}

/**
 * How long to give the new service worker to take this page over. The cap only matters
 * when no new worker is coming at all, and then it is five seconds between a click and a
 * reload that was going to happen anyway.
 */
const CLAIM_TIMEOUT_MS = 5000;

/**
 * Reloads onto the build the server is serving now, rather than onto the one this browser
 * has cached.
 *
 * A plain reload is not enough: Badlen registers a service worker, so a load after an
 * update is answered out of the browser's own precache and is still the previous build.
 *
 * `update()` fetches the new `sw.js`, and the worker this app ships calls `skipWaiting`,
 * so it claims this page without being asked. What it does not do is happen in time:
 * `update()` resolves as soon as the install has started, and reloading there is reloading
 * through the old worker. `controllerchange` is the moment the new worker owns this page,
 * and the listener goes on before `update()` so a fast claim cannot be missed.
 *
 * The wait is skipped when nothing is installing or waiting, there being no new worker to
 * arrive. Failures are swallowed: the reader asked to reload and the reload has to happen.
 */
export async function reloadToLatest(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      const claimed = new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        });
      });
      await registration.update();
      if (registration.installing ?? registration.waiting) {
        await Promise.race([
          claimed,
          new Promise((resolve) => setTimeout(resolve, CLAIM_TIMEOUT_MS)),
        ]);
      }
    }
  } catch {
    // No worker, or it refused to update. Reload anyway.
  }
  window.location.reload();
}

/**
 * A refused store means the notice is gone for this page's life and may come back on the
 * next load, which is the mild half of a choice with no third option.
 */
export function rememberDismissedVersion(version: string): void {
  writeStored(DISMISSED_KEY, version);
}
