import { afterEach, beforeEach, vi } from 'vitest';
import { resetDoubles } from './src/test/doubles/registry';

/**
 * The seven modules the suite replaces, registered here for every file: under a shared
 * registry, a mock in one file would reach only the files after it, in whatever order
 * the run shared them out. Four delegate to the real module; the transport, download and
 * clipboard are read through `vi.importActual` by the suites testing them.
 */
vi.mock('./src/lib/api', () => import('./src/test/doubles/api'));
vi.mock('./src/lib/achievements', () => import('./src/test/doubles/achievements'));
vi.mock('./src/lib/clipboard', () => import('./src/test/doubles/clipboard'));
vi.mock('./src/lib/download', () => import('./src/test/doubles/download'));
vi.mock('./src/lib/version', () => import('./src/test/doubles/version'));
vi.mock('./src/auth/AuthProvider', () => import('./src/test/doubles/auth'));
vi.mock('./src/i18n', () => import('./src/test/doubles/i18n'));

/**
 * recharts' ResponsiveContainer constructs a `ResizeObserver` on mount and jsdom has none:
 * one stateless stub for every file with a document. What a chart measures is per file
 * (src/test/rect.ts).
 */
if (typeof globalThis.document !== 'undefined') {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as never;
}

/**
 * The timers a test leaves running: `lib/courseProgress` debounces a write by 800 ms, which
 * would land in whichever file runs next. Every handle left at the end of a test is
 * cleared. Wrapped once per worker; fake timers swap these out and back.
 */
declare global {
  var __badlenTimerWatch: Set<ReturnType<typeof setTimeout>> | undefined;
}

const pending: Set<ReturnType<typeof setTimeout>> = (globalThis.__badlenTimerWatch ??= (() => {
  const live = new Set<ReturnType<typeof setTimeout>>();
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id: ReturnType<typeof setTimeout> = realSet(() => {
      live.delete(id);
      fn(...args);
    }, ms);
    live.add(id);
    return id;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    live.delete(id);
    realClear(id);
  }) as typeof clearTimeout;
  return live;
})());

afterEach(() => {
  for (const id of pending) clearTimeout(id);
  pending.clear();
});

/**
 * French, what the application boots in: i18next is one instance per worker, and
 * `lib/format` reads the stored language. A file wanting English says so in its own
 * `beforeEach`, which runs after this one.
 */
async function inFrench() {
  const i18n = globalThis.__badlenI18n;
  if (!i18n) return;
  await i18n.changeLanguage('fr');
}

/**
 * What one test must not leave behind for the next. Registered first, these run before a
 * file's own hooks, so a file still configures its doubles in its own `beforeEach`.
 */
beforeEach(resetDoubles);
beforeEach(inFrench);

// Registered first, so it runs after every teardown a file wrote, with nothing mounted.
afterEach(async () => {
  if (typeof globalThis.document !== 'undefined') {
    // React Testing Library registers its teardown only for the first file of a worker
    // under a shared registry; without this, `getByRole` finds two of everything.
    const { cleanup } = await import('@testing-library/react');
    cleanup();
    // One query client for the app: a cached answer would outlive its file.
    const { queryClient } = await import('./src/lib/queryClient');
    queryClient.clear();
    // The preferences store is seeded once per load.
    const { clearPreferences } = await import('./src/lib/preferences');
    clearPreferences();
    // What RTL left is nobody's: recharts appends a hidden measuring span and never
    // removes it.
    document.body.replaceChildren();
  }
  try {
    localStorage?.clear();
  } catch {
    // One suite makes the property throw on purpose.
  }
  await inFrench();
});
