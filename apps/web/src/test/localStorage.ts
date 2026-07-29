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
