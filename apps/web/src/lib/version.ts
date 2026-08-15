/**
 * The version of Badlen this page was compiled from, and the one the server is serving
 * now. When they differ, the browser is showing an interface that has been replaced.
 *
 * There is one marker for both, the committed `VERSION` file at the root of the
 * repository: vite compiles its contents into `__APP_VERSION__` (see vite.config.ts) and
 * the API serves the same file at `GET /version` (see apps/api/src/version). A second
 * notion of version would only have to be forgotten once to make the comparison lie.
 */

/** What this page is. Fixed at build time, so it never changes under the reader. */
export const APP_VERSION = __APP_VERSION__;

/** The version whose notice the reader has already waved away. */
const DISMISSED_KEY = 'badlen:update:dismissed';

/**
 * What the server is serving, or null when the answer cannot be trusted: the request
 * failed, the instance is behind an outage, or it could not read its own version file.
 * Silence is the only safe reading of null, since the alternative is telling somebody an
 * update landed on the strength of a failed request.
 *
 * A plain `fetch` rather than `api.get` or a react-query query, and both halves are
 * deliberate. There is no session involved, so none of the wrapper's renewal machinery
 * applies. And a query would enter the cache, where `ServerOutageBanner` counts failures
 * to decide whether the figures on screen are stale: a background check nobody asked for
 * would then be able to put an outage banner over a working app.
 *
 * `no-store` because the whole question is what is being served right now, and a cached
 * answer is by definition the one from before the update.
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

/**
 * Reading and writing what has already been dismissed, tolerating a browser that denies
 * storage the way lib/prefs.ts does: a locked-down profile must lose the memory of a
 * dismissal, not the interface.
 */
export function readDismissedVersion(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

/**
 * How long to give the new service worker to take this page over. Measured at 98 ms in
 * the container, against the 5 s allowed here; the cap only matters when no new worker is
 * coming at all, and then it is five seconds between a click and a reload that was going
 * to happen anyway.
 */
const CLAIM_TIMEOUT_MS = 5000;

/**
 * Reloads onto the build the server is serving now, rather than onto the one this browser
 * has cached.
 *
 * A plain reload is not enough, and the reason is in docs/self-hosting.md: Badlen
 * registers a service worker, so a load after an update is answered out of the browser's
 * own precache and is still the previous build. An offer to reload that lands on the same
 * interface, and puts the same notice straight back up, is worse than no offer at all.
 *
 * `update()` is what fetches the new `sw.js`, and the worker this app ships calls
 * `skipWaiting` (`registerType: 'autoUpdate'` in vite.config.ts), so it activates and
 * claims this page without being asked. What it does not do is happen in time:
 * `update()` resolves as soon as the update job has started the install, measured at
 * 39 ms with the new worker still `installing`, and reloading there is reloading through
 * the old worker. That is the defect this waits out. `controllerchange` is the moment the
 * new worker owns this page, and the listener goes on before `update()` so a fast claim
 * cannot be missed.
 *
 * The wait is skipped when nothing is installing or waiting, because then there is no new
 * worker to arrive and no reason to make the reader watch a cap expire.
 *
 * Failures are swallowed on purpose: whatever went wrong with the worker, the reader
 * asked to reload and the reload has to happen.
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

export function rememberDismissedVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_KEY, version);
  } catch {
    // Storage unavailable: the notice is gone for this page's life and may come back on
    // the next load, which is the mild half of a choice with no third option.
  }
}
