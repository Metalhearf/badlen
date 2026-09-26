import { afterAll } from 'vitest';

/**
 * An in-memory Storage for tests.
 *
 * The jsdom environment vitest sets up exposes a window but no `localStorage`, so
 * anything reading a preference (language, date format, default window) has to be
 * given one. Production code never imports this.
 */
export function installLocalStorage(): Storage {
  const map = new Map<string, string>();
  const store: Storage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: store,
    configurable: true,
    writable: true,
  });
  return store;
}

/**
 * A browser that refuses site data.
 *
 * Not a Storage that throws on `getItem`: Chrome with cookies blocked throws on the
 * `localStorage` property itself, before any method of it is reached, which is why a
 * `typeof localStorage === 'undefined'` guard is not a guard but the throw. Both stores
 * are replaced, because a module may reach for either.
 */
export function refuseStorage(): void {
  const names = ['localStorage', 'sessionStorage'];
  const before = names.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
      configurable: true,
    });
  }
  // Put back at the end of the file. The environment is shared with the files that run
  // after this one, and a store that throws on the property itself is not a browser any
  // of them asked for: a file reading a preference as it loads would die on the import.
  afterAll(() => {
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  });
}
