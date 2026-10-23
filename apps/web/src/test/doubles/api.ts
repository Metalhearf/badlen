import { vi } from 'vitest';
import { ApiError as RealApiError } from '../../lib/apiError';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/api`, shared by every suite that replaces the transport.
 *
 * A double per file, each closing over its own `vi.fn()`s, cannot work under
 * `isolate: false`: the first file served a module keeps it for the whole worker, so
 * whichever suite runs first imposes its doubles on everyone after it, and which suite
 * that is depends on how the files were shared out between workers. One double, put back
 * to its starting state before each test, answers the same way whatever the order.
 *
 * `ApiError` is the real class rather than a copy: five components ask
 * `err instanceof ApiError` before reading a status, and a look-alike thrown by a test
 * takes the other branch. It is pinned beside the verbs for the same reason, a second
 * import after `vi.resetModules()` hands back a second class, and the component would
 * then be comparing against one the test never threw.
 *
 * Never through `vi.importActual('lib/api')`: run inside this mock's factory, it evaluated
 * `lib/preferences` there, and vitest then bypasses the mock for that module's `import()`.
 */
type Verb = ReturnType<typeof makeVerb>;

/**
 * Each verb answers `undefined` until a test says otherwise, which is what a bare
 * `vi.fn()` did in the suites this replaces; it is a promise, so a call site that
 * chains onto the answer does not fall over on the way to the assertion.
 */
const makeVerb = () => vi.fn(async (_path: string, _body?: unknown): Promise<unknown> => undefined);

interface Store {
  ApiError: typeof RealApiError;
  get: Verb;
  post: Verb;
  put: Verb;
  patch: Verb;
  del: Verb;
  expiry: Set<() => void>;
}

declare global {
  var __badlenApiDouble: Store | undefined;
}

/**
 * Held on `globalThis` rather than in module scope, because ten suites stage a page
 * load between tests (`reloadModuleGraph()`). That empties the registry this module
 * lives in too, so a second copy of it would be handed to the code under test while the
 * test kept its handles on the first, and every assertion on a call would read an
 * untouched spy.
 */
const store: Store = (globalThis.__badlenApiDouble ??= {
  ApiError: RealApiError,
  get: makeVerb(),
  post: makeVerb(),
  put: makeVerb(),
  patch: makeVerb(),
  del: makeVerb(),
  expiry: new Set(),
});

export const { ApiError, get, post, put, patch, del } = store;

/**
 * The body is forwarded as a rest argument, never as an explicit `undefined`: a suite
 * asserting `toHaveBeenCalledWith('/accounts/acc-1')` on a delete counts the arguments,
 * and a second one the call site never wrote fails it.
 */
type Rest = [body?: unknown];

export const api = {
  get: <T>(path: string) => get(path) as Promise<T>,
  post: <T>(path: string, ...rest: Rest) => post(path, ...rest) as Promise<T>,
  put: <T>(path: string, ...rest: Rest) => put(path, ...rest) as Promise<T>,
  patch: <T>(path: string, ...rest: Rest) => patch(path, ...rest) as Promise<T>,
  del: <T>(path: string, ...rest: Rest) => del(path, ...rest) as Promise<T>,
};

/** The provider subscribes on mount; nothing in the suite fires it. */
export function onSessionExpired(fn: () => void): () => void {
  store.expiry.add(fn);
  return () => void store.expiry.delete(fn);
}

onDoubleReset(() => {
  for (const fn of [get, post, put, patch, del]) fn.mockReset();
  store.expiry.clear();
});
