/**
 * The version this page was compiled from, and the one the server serves now: when they
 * differ, the interface has been replaced. One marker, the committed `VERSION` file, which
 * vite compiles into `__APP_VERSION__` and the API serves at `GET /version`.
 */
import { readStored, writeStored } from './storage';

/** What this page is. Fixed at build time, so it never changes under the reader. */
export const APP_VERSION = __APP_VERSION__;

/** The version whose notice the reader has already waved away. */
const DISMISSED_KEY = 'badlen:update:dismissed';

/**
 * What the server is serving, or null when the answer cannot be trusted (silence, then).
 * A plain `fetch`: no session, and a react-query query would let `ServerOutageBanner`
 * count this background check's failures. `no-store`: the question is right now.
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

/** How long to wait for the new service worker; it only matters when none is coming. */
const CLAIM_TIMEOUT_MS = 5000;

/**
 * Reloads onto the build the server serves now, not the one this browser cached: the
 * service worker's precache would answer a plain reload with the previous build.
 *
 * `update()` resolves when the install starts, before the new worker (which calls
 * `skipWaiting`) owns the page; `controllerchange` is that moment, listened for before
 * `update()`. No wait when nothing is installing or waiting. Failures are swallowed: the
 * reader asked to reload.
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

/** A refused store only lets the notice come back on the next load. */
export function rememberDismissedVersion(version: string): void {
  writeStored(DISMISSED_KEY, version);
}
