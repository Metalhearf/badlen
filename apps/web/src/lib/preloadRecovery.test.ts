import { beforeEach, describe, expect, it } from 'vitest';
import { shouldReloadAfterPreloadError } from './preloadRecovery';

describe('recovering from a failed chunk load', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads on the first failure and not on the second', () => {
    // The state the guard exists for: the server keeps serving an index whose chunks
    // it does not have, so the reload fails exactly the way the first load did.
    const t = 1_700_000_000_000;
    expect(shouldReloadAfterPreloadError(t)).toBe(true);
    expect(shouldReloadAfterPreloadError(t + 400)).toBe(false);
    expect(shouldReloadAfterPreloadError(t + 900)).toBe(false);
  });

  it('reloads again once the failures are far enough apart to be a new deploy', () => {
    const t = 1_700_000_000_000;
    expect(shouldReloadAfterPreloadError(t)).toBe(true);
    expect(shouldReloadAfterPreloadError(t + 30_000)).toBe(true);
  });

  it('stays put offline, where the chunk is missing from the cache and not from the server', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      expect(shouldReloadAfterPreloadError()).toBe(false);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
    expect(shouldReloadAfterPreloadError()).toBe(true);
  });

  it('stays put when nothing can be remembered', () => {
    const stub = () => {
      throw new Error('denied');
    };
    const store = sessionStorage;
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get: stub,
    });
    try {
      expect(shouldReloadAfterPreloadError()).toBe(false);
    } finally {
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: store });
    }
  });
});
