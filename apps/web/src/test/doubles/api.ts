import { vi } from 'vitest';
import { ApiError as RealApiError } from '../../lib/apiError';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/api`, reset before each test: under `isolate: false` the first
 * file served a module keeps it for the worker.
 *
 * `ApiError` is the real class, pinned here: components ask `err instanceof ApiError`,
 * and a second import after `vi.resetModules()` would be a second class. Never
 * `vi.importActual('lib/api')` inside this factory: it evaluated `lib/preferences` there,
 * and vitest then bypassed the mock for that module.
 */
type Verb = ReturnType<typeof makeVerb>;

/** Each verb resolves `undefined` until a test says otherwise. */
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
 * On `globalThis`: suites stage page loads (`reloadModuleGraph()`), which empty the
 * registry, and a second copy of this module would leave the test holding untouched spies.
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
 * The body as a rest argument, never an explicit `undefined`: `toHaveBeenCalledWith` counts
 * arguments.
 */
type Rest = [body?: unknown];

export const api = {
  get: <T>(path: string) => get(path) as Promise<T>,
  post: <T>(path: string, ...rest: Rest) => post(path, ...rest) as Promise<T>,
  put: <T>(path: string, ...rest: Rest) => put(path, ...rest) as Promise<T>,
  patch: <T>(path: string, ...rest: Rest) => patch(path, ...rest) as Promise<T>,
  del: <T>(path: string, ...rest: Rest) => del(path, ...rest) as Promise<T>,
  // Through `post`: what differs is how the answer is read, which the double never does.
  postForFile: (path: string, body: unknown) => post(path, body) as Promise<Blob>,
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
