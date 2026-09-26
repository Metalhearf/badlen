import { afterEach, beforeEach, vi } from 'vitest';
import { resetDoubles } from './src/test/doubles/registry';

/**
 * The seven modules the suite replaces, registered here rather than file by file.
 *
 * It has to be here. Under a shared module registry the first file to be served a
 * module fixes it for the whole worker, so a mock written in one file reaches every
 * file after it and reaches none of the files before it -- and which is which depends
 * on how the run shared the files out. Registered for every file, the answer is the
 * same whatever the order.
 *
 * Four of the seven are the real module with one export standing in, so a suite that
 * wanted the real thing still has it: see each double. The three that are replaced
 * outright -- the transport, the download and the clipboard -- are read through
 * `vi.importActual` by the three suites that test those modules themselves.
 */
vi.mock('./src/lib/api', () => import('./src/test/doubles/api'));
vi.mock('./src/lib/achievements', () => import('./src/test/doubles/achievements'));
vi.mock('./src/lib/clipboard', () => import('./src/test/doubles/clipboard'));
vi.mock('./src/lib/download', () => import('./src/test/doubles/download'));
vi.mock('./src/lib/version', () => import('./src/test/doubles/version'));
vi.mock('./src/auth/AuthProvider', () => import('./src/test/doubles/auth'));
vi.mock('./src/i18n', () => import('./src/test/doubles/i18n'));

/**
 * recharts' ResponsiveContainer constructs a `ResizeObserver` on mount and jsdom has
 * none, so eighteen suites each declared the same do-nothing stub. It carries no state
 * and every copy was identical, so it is installed once here for every file that has a
 * document. What a chart is *measured* as is a different matter and stays per file:
 * see src/test/rect.ts.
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
 * The timers a test leaves running.
 *
 * `lib/courseProgress` debounces its write to the server by 800 ms, and a page under
 * test that ticks a section goes on to fire it long after that file has finished: under
 * a shared environment the request lands in whichever file is running by then, and a
 * suite asserting that it sent nothing reads its neighbour's. Every handle taken out
 * here is one nobody is waiting for any more -- the test that asked for it is over.
 *
 * Wrapped once per worker, and left in place: `vi.useFakeTimers()` swaps these out for
 * its own and `vi.useRealTimers()` puts them back, which is this pair either way.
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
 * French, which is what the application boots in with nothing stored.
 *
 * `lib/format` reads the stored language rather than i18next's, so a suite that never
 * mentions a language can still be handed English figures; and a suite that switched to
 * English inside a test leaves the next one reading its own keys. Unconditional rather
 * than guarded on `i18n.language`: what a reader sees comes off the resources, and those
 * are what a switch left mid-flight puts back.
 *
 * A file that wants English says so in its own `beforeEach`, which runs after this one.
 */
async function inFrench() {
  const i18n = globalThis.__badlenI18n;
  if (!i18n) return;
  await i18n.changeLanguage('fr');
  // And one macrotask past it. `changeLanguage` resolves as the resources land, but what
  // it queues behind that -- the `languageChanged` subscribers, and the React work they
  // schedule -- runs after, and a test that renders inside the same tick reads the
  // language it was switched away from.
  await new Promise((r) => setTimeout(r, 0));
}

/**
 * What one test must not leave behind for the next, nor one file for the file after it.
 *
 * The suite shares a module registry across the files a worker runs (see `isolate` in
 * vite.config.ts), so anything a module holds in its own scope outlives the file that
 * put it there. These hooks are where that is undone. They are also the only ones that
 * run before a test file's own, which is what lets a file still configure its doubles in
 * its own `beforeEach`.
 */
beforeEach(resetDoubles);
beforeEach(inFrench);

// One hook, registered first, so it runs after every teardown a test file wrote: the
// language is put back with nothing left mounted, and a component re-rendered by the
// switch cannot find its session already taken away.
afterEach(async () => {
  if (typeof globalThis.document !== 'undefined') {
    // React Testing Library registers its own teardown as it is first imported, which
    // under a shared registry means for the first file of a worker and no other. Every
    // file after that one would hand the next a body still holding its last render, and
    // a `getByRole` there finds two of everything.
    const { cleanup } = await import('@testing-library/react');
    cleanup();
    // The app's query client is one object for the whole application, so a cached answer
    // outlives the file that asked for it. A suite that renders at module scope -- before
    // any hook has run -- would otherwise be served its predecessor's data.
    const { queryClient } = await import('./src/lib/queryClient');
    queryClient.clear();
    // What is left in the body once React Testing Library has taken its own containers
    // back is, by definition, something nobody owns: recharts appends a hidden span at
    // `top: -20000px` to measure text in and never removes it, and a suite reading
    // `document.querySelector` finds a neighbour's before its own.
    document.body.replaceChildren();
  }
  try {
    localStorage?.clear();
  } catch {
    // A browser refusing site data throws on the property itself, which one suite makes
    // it do on purpose. There is nothing stored to clear there.
  }
  await inFrench();
});
