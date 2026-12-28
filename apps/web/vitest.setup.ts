import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, expect, vi } from 'vitest';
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
 * jsdom reports an English browser, and the app now follows the browser's language until a
 * language is chosen; the suites are written against the French default, and the files
 * covering the browser's language set `navigator.languages` themselves.
 */
if (typeof globalThis.navigator !== 'undefined') {
  Object.defineProperty(navigator, 'languages', { value: ['fr-FR', 'fr'], configurable: true });
}

/**
 * jsdom has a `<dialog>` but no top layer: `showModal` and `close` open and shut it, and
 * `close` hands the focus back to what held it, as a browser does.
 */
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  const openers = new WeakMap<HTMLDialogElement, Element | null>();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    openers.set(this, document.activeElement);
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    const opener = openers.get(this);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    this.dispatchEvent(new Event('close'));
  };
}

/**
 * jsdom 31 implements pointer capture and refuses any pointer id it never saw go down. The
 * suite fires pointer events by hand, so there is no pointer to capture: the methods do
 * nothing, as they did when jsdom 30 did not have them.
 */
if (typeof Element !== 'undefined' && Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}

// Nor a popover, which its stylesheet hides for good: shown, it is put back in the flow.
if (typeof HTMLElement !== 'undefined' && !HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function (this: HTMLElement) {
    this.style.display = 'block';
  };
  HTMLElement.prototype.hidePopover = function (this: HTMLElement) {
    this.style.display = '';
  };
}

/**
 * jsdom 31 runs its animation frames off one timer that it keeps for the window. The watch
 * below clears that timer between tests, and jsdom is never told, so it believes a frame is
 * still due and no frame fires again in the worker. jsdom 30 ran them off an interval the
 * watch does not see, so the frames are kept that way here.
 */
if (typeof globalThis.document !== 'undefined') {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  let clock: ReturnType<typeof setInterval> | null = null;
  const requestFrame = (callback: FrameRequestCallback): number => {
    const handle = nextFrame++;
    frames.set(handle, callback);
    clock ??= setInterval(() => {
      const now = performance.now();
      for (const [handle, callback] of [...frames]) {
        frames.delete(handle);
        callback(now);
      }
      if (frames.size === 0 && clock !== null) {
        clearInterval(clock);
        clock = null;
      }
    }, 1000 / 60);
    return handle;
  };
  const cancelFrame = (handle: number) => {
    frames.delete(handle);
  };
  globalThis.requestAnimationFrame = requestFrame;
  globalThis.cancelAnimationFrame = cancelFrame;
  if (typeof window !== 'undefined') {
    window.requestAnimationFrame = requestFrame;
    window.cancelAnimationFrame = cancelFrame;
  }
  // Closing a window dropped its frames; a file's frames must not outlive the file either.
  afterEach(() => {
    frames.clear();
    if (clock !== null) clearInterval(clock);
    clock = null;
  });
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

/**
 * React closes an act scope by restoring the depth it saw on entry, not by subtracting: an act
 * outliving its test (a timeout) that overlaps the next test's act leaves the scope open for
 * good, and every later render in the worker stays an empty `<div />`. Each act is counted until
 * React resolves it; the timers it waits on are not cleared, nor the next test started, before.
 * Installed before Testing Library first loads, which keeps the `act` it finds.
 */
type ActCount = { open: number; openedBy?: string; gaveUp?: boolean };
declare global {
  var __badlenActs: ActCount | undefined;
}

const acts = (globalThis.__badlenActs ??= (() => {
  const state: ActCount = { open: 0 };
  const react = createRequire(import.meta.url)('react') as {
    act: (cb: () => unknown) => PromiseLike<unknown>;
  };
  const realAct = react.act;
  react.act = (cb) => {
    const result = realAct(cb);
    return {
      then(resolve?: (value: unknown) => unknown, reject?: (error: unknown) => unknown) {
        state.open++;
        state.openedBy = expect.getState().currentTestName;
        result.then(
          (value) => {
            state.open--;
            resolve?.(value);
          },
          (error) => {
            state.open--;
            reject?.(error);
          },
        );
      },
    } as PromiseLike<unknown>;
  };
  return state;
})());

async function actsSettled(): Promise<boolean> {
  for (let waited = 0; acts.open > 0 && !acts.gaveUp && waited < 5000; waited += 20)
    await sleep(20);
  acts.gaveUp = acts.open > 0;
  return !acts.gaveUp;
}

// Registered last, so it runs before the teardown above and before the timers are cleared.
afterEach(async () => {
  await actsSettled();
});

beforeEach(async () => {
  if (!(await actsSettled()))
    throw new Error(
      `An act() awaited by "${acts.openedBy}" has not finished; a test started now would render nothing.`,
    );
});
