// @vitest-environment node
// Nothing here renders; the two globals it touches are stubbed outright.
import { afterEach, describe, expect, it, vi } from 'vitest';
// Past the double the setup file installs for every other suite: the reload is what
// is under test here, not something to be stood in for.
const { fetchServedVersion, reloadToLatest } =
  await vi.importActual<typeof import('./version')>('./version');

/**
 * The two halves the notice rests on: what counts as an answer about the served build,
 * and what a reload has to do before it can land on that build.
 *
 * Neither is obvious from the call site. An instance that cannot read its own version
 * file answers `{ version: null }`, which is a broken deployment and not a new one, and
 * has to read as "no answer" here. And a plain reload after an update is served out of
 * the service worker's own precache, so it shows the build the reader already had: the
 * worker is asked to update first, which is the difference between offering a reload and
 * offering a reload that works.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A fetch answering one body, and the request it was given. */
function answering(body: unknown, { ok = true } = {}) {
  const fetched = vi.fn(async () => ({ ok, json: async () => body }));
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

describe('asking the server which build it serves', () => {
  it('reads the version out of the answer, and never out of a cache', async () => {
    const fetched = answering({ version: '1.4.0' });
    expect(await fetchServedVersion()).toBe('1.4.0');
    expect(fetched).toHaveBeenCalledWith('/api/version', { cache: 'no-store' });
  });

  it('treats anything but a version as no answer', async () => {
    answering({ version: null });
    expect(await fetchServedVersion()).toBeNull();
    answering({ version: '' });
    expect(await fetchServedVersion()).toBeNull();
    answering({});
    expect(await fetchServedVersion()).toBeNull();
    answering({ version: '1.4.0' }, { ok: false });
    expect(await fetchServedVersion()).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    expect(await fetchServedVersion()).toBeNull();
  });
});

/**
 * A service worker container whose `update()` leaves a worker installing, and which can
 * be told to hand this page over.
 */
function workerThatUpdates({ installs = true } = {}) {
  const listeners = new Set<() => void>();
  const registration = { installing: null as unknown, update: vi.fn(async () => {}) };
  registration.update = vi.fn(async () => {
    if (installs) registration.installing = {};
  });
  const container = {
    getRegistration: async () => registration,
    addEventListener: (type: string, fn: () => void) => {
      if (type === 'controllerchange') listeners.add(fn);
    },
  };
  vi.stubGlobal('navigator', { serviceWorker: container });
  return { registration, claim: () => listeners.forEach((fn) => fn()) };
}

describe('reloading onto the build that is being served', () => {
  it('waits for the new worker to take the page over before navigating', async () => {
    // The defect this closes: `update()` resolves while the new worker is still
    // installing (measured at 39 ms, with the claim 98 ms later), so a reload fired there
    // is answered by the old worker's precache and comes back on the same build, with the
    // same notice on it.
    const reload = vi.fn();
    const { registration, claim } = workerThatUpdates();
    vi.stubGlobal('window', { location: { reload } });

    const done = reloadToLatest();
    await vi.waitFor(() => expect(registration.update).toHaveBeenCalledOnce());
    expect(reload).not.toHaveBeenCalled();

    claim();
    await done;
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not make the reader wait when no new worker is coming', async () => {
    const reload = vi.fn();
    workerThatUpdates({ installs: false });
    vi.stubGlobal('window', { location: { reload } });

    await reloadToLatest();

    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads anyway when there is no worker, or when it refuses', async () => {
    const reload = vi.fn();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('window', { location: { reload } });
    await reloadToLatest();
    expect(reload).toHaveBeenCalledOnce();

    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: async () => {
          throw new Error('denied');
        },
      },
    });
    await reloadToLatest();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
