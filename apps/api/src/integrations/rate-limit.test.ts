import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { clearSourceRefusals, fetchJson, SourceUnavailableError } from './http';
import { PriceService } from './price.service';

/**
 * What a source refusing for a minute costs, and what waiting it out buys.
 *
 * Measured against the real CoinGecko from this machine on 27 September 2026, with no
 * key configured: the sixth distinct request inside one minute comes back 429 with a
 * `Retry-After`, and every request made before that minute is out comes back 429 too.
 * The nightly backfill asks CoinGecko for one coin at a time, so a portfolio holding
 * six coins Binance does not cover spent its whole walk inside that refusal: the sixth
 * coin got no price history at all, and a longer portfolio lost every coin after the
 * fifth.
 *
 * `fakeCoinGecko` below is that rule and nothing more. The tests run it on a fake
 * clock so the minute costs no wall time.
 */

/** The measured free-tier rule: five distinct calls a minute, then the rest of it back. */
const WINDOW_MS = 60_000;
const CALLS_PER_WINDOW = 5;

function fakeCoinGecko() {
  let windowStart: number | null = null;
  let used = 0;
  return vi.fn(async () => {
    const now = Date.now();
    if (windowStart === null || now - windowStart >= WINDOW_MS) {
      windowStart = now;
      used = 0;
    }
    if (used >= CALLS_PER_WINDOW) {
      const left = Math.ceil((windowStart + WINDOW_MS - now) / 1000);
      return {
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name === 'retry-after' ? String(left) : null) },
        json: async () => ({}),
      };
    }
    used++;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ prices: [[Date.UTC(2026, 0, 1), 1.5]] }),
    };
  });
}

const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;

beforeEach(() => {
  clearSourceRefusals();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearSourceRefusals();
});

describe('A source that states when to come back', () => {
  it('carries the delay it stated on the refusal', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const price = new PriceService(keyless as never);
    for (let i = 0; i < CALLS_PER_WINDOW; i++) await price.getMarketChartEur(`c${i}`);

    const refused = await price.getMarketChartEur('c5').catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(SourceUnavailableError);
    expect((refused as SourceUnavailableError).source).toBe('CoinGecko');
    expect((refused as SourceUnavailableError).retryAfterMs).toBe(WINDOW_MS);
  });

  it('sends nothing else at it until the delay is out', async () => {
    const source = fakeCoinGecko();
    vi.stubGlobal('fetch', source);
    const price = new PriceService(keyless as never);
    for (let i = 0; i < CALLS_PER_WINDOW + 1; i++) {
      await price.getMarketChartEur(`c${i}`).catch(() => null);
    }
    const sent = source.mock.calls.length;

    await expect(price.getMarketChartEur('c7')).rejects.toBeInstanceOf(SourceUnavailableError);
    expect(source.mock.calls.length).toBe(sent);
  });

  it('answers the coin that met the refusal once the caller may wait', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const price = new PriceService(keyless as never);
    for (let i = 0; i < CALLS_PER_WINDOW; i++) await price.getMarketChartEur(`c${i}`);

    const pending = price.getMarketChartEur('c5', 365, 2 * WINDOW_MS);
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    await expect(pending).resolves.toEqual([{ date: '2026-01-01', price: 1.5 }]);
  });

  it('reports rather than waits past the budget it was given', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const price = new PriceService(keyless as never);
    for (let i = 0; i < CALLS_PER_WINDOW; i++) await price.getMarketChartEur(`c${i}`);

    await expect(price.getMarketChartEur('c5', 365, WINDOW_MS / 2)).rejects.toBeInstanceOf(
      SourceUnavailableError,
    );
  });

  it('reads a delay stated as an HTTP date', async () => {
    const at = new Date(Date.now() + 30_000).toUTCString();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name === 'retry-after' ? at : null) },
        json: async () => ({}),
      })),
    );
    const refused = await fetchJson('https://example.tld/x', { source: 'S' }).catch(
      (err: unknown) => err,
    );
    expect((refused as SourceUnavailableError).retryAfterMs).toBeGreaterThan(25_000);
    expect((refused as SourceUnavailableError).retryAfterMs).toBeLessThanOrEqual(30_000);
  });

  it('treats a source asking for an hour as an outage rather than a wait', async () => {
    const source = vi.fn(async () => ({
      ok: false,
      status: 429,
      headers: { get: (name: string) => (name === 'retry-after' ? '3600' : null) },
      json: async () => ({}),
    }));
    vi.stubGlobal('fetch', source);
    const refused = await fetchJson('https://example.tld/x', {
      source: 'S',
      retryBudgetMs: 4 * 3_600_000,
    }).catch((err: unknown) => err);
    expect((refused as SourceUnavailableError).retryAfterMs).toBeNull();
    expect(source.mock.calls.length).toBe(1);
  });
});
