/**
 * A `window.matchMedia` for tests.
 *
 * The jsdom environment vitest sets up exposes a window but no `matchMedia`, so
 * anything that asks the operating system for its appearance — `ThemeProvider`, which
 * reads `prefers-color-scheme` and subscribes to it — throws on mount without this.
 * Production code never imports it.
 *
 * `matches` is fixed at the value given, and the listener is real: `emit` flips it and
 * notifies, which is how a test drives a change of system appearance.
 */
export function installMatchMedia(matches = false): { emit: (next: boolean) => void } {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  let current = matches;

  const list = (query: string): MediaQueryList =>
    ({
      get matches() {
        return current;
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => void listeners.add(fn),
      removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) =>
        void listeners.delete(fn),
      // Deprecated pair, kept because a library may still reach for it.
      addListener: (fn: (e: MediaQueryListEvent) => void) => void listeners.add(fn),
      removeListener: (fn: (e: MediaQueryListEvent) => void) => void listeners.delete(fn),
      dispatchEvent: () => true,
    }) as unknown as MediaQueryList;

  Object.defineProperty(globalThis, 'matchMedia', {
    value: list,
    configurable: true,
    writable: true,
  });

  return {
    emit: (next: boolean) => {
      current = next;
      for (const fn of listeners) fn({ matches: next } as MediaQueryListEvent);
    },
  };
}
