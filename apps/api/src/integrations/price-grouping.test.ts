import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { clearSourceRefusals, SourceUnavailableError } from './http';
import { PriceService } from './price.service';

/**
 * Asks for crypto prices that overlap in time, and the one request they become.
 *
 * `simple/price` takes a list of coins, which is why grouping is available here at all
 * and why the hand-made refresh of a row no longer spends a request of its own. What
 * these pin is that the saving costs nothing in truth: a caller is answered about the
 * coins it asked for and about no others, and a call that failed fails for everyone who
 * was riding on it.
 */

const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;

/** Answers every coin the url named, so the reply is only ever as wide as the ask. */
function fakeCoinGecko(sent: string[]) {
  return vi.fn(async (url: string) => {
    sent.push(url);
    const ids = new URL(url).searchParams.get('ids')?.split(',') ?? [];
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => Object.fromEntries(ids.map((id, i) => [id, { eur: 100 + i }])),
    };
  });
}

/** Hold the gate open until the test says so, so the second ask has to queue. */
function heldCoinGecko(sent: string[]) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  const fetchMock = vi.fn(async (url: string) => {
    sent.push(url);
    if (first) {
      first = false;
      await held;
    }
    const ids = new URL(url).searchParams.get('ids')?.split(',') ?? [];
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => Object.fromEntries(ids.map((id, i) => [id, { eur: 100 + i }])),
    };
  });
  return { fetchMock, release: () => release() };
}

beforeEach(() => clearSourceRefusals());
afterEach(() => {
  vi.unstubAllGlobals();
  clearSourceRefusals();
});

describe('crypto price asks that overlap', () => {
  it('sends one request for the coins asked while another was out', async () => {
    const sent: string[] = [];
    const { fetchMock, release } = heldCoinGecko(sent);
    vi.stubGlobal('fetch', fetchMock);
    const price = new PriceService(keyless);

    const first = price.getCryptoPricesEur(['bitcoin']);
    const second = price.getCryptoPricesEur(['ethereum']);
    const third = price.getCryptoPricesEur(['solana']);
    release();

    await Promise.all([first, second, third]);

    expect(sent).toEqual([
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur',
      'https://api.coingecko.com/api/v3/simple/price?ids=ethereum,solana&vs_currencies=eur',
    ]);
  });

  it("keeps a restored id inside the ids parameter, where it cannot set another reader's terms", async () => {
    const sent: string[] = [];
    const { fetchMock, release } = heldCoinGecko(sent);
    vi.stubGlobal('fetch', fetchMock);
    release();
    const price = new PriceService(keyless);

    await price.getCryptoPricesEur(['x&precision=0#', 'bitcoin']);

    const url = new URL(sent[0]!);
    expect(url.searchParams.get('ids')).toBe('x&precision=0#,bitcoin');
    expect(url.searchParams.get('precision')).toBeNull();
    expect(url.searchParams.get('vs_currencies')).toBe('eur');
  });

  it('answers each caller about its own coins and no others', async () => {
    const sent: string[] = [];
    const { fetchMock, release } = heldCoinGecko(sent);
    vi.stubGlobal('fetch', fetchMock);
    const price = new PriceService(keyless);

    const first = price.getCryptoPricesEur(['bitcoin']);
    const second = price.getCryptoPricesEur(['ethereum']);
    const third = price.getCryptoPricesEur(['solana']);
    release();

    // Two and three shared a request, so the answer carried both coins. Neither may
    // come back holding the other: a caller storing it would file a price under a coin
    // it never asked about.
    expect(Object.keys(await second)).toEqual(['ethereum']);
    expect(Object.keys(await third)).toEqual(['solana']);
    expect(Object.keys(await first)).toEqual(['bitcoin']);
  });

  it('fails every caller of a batch that failed, not just the one that opened it', async () => {
    const sent: string[] = [];
    let first = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        sent.push(url);
        if (first) {
          first = false;
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) };
        }
        throw new Error('fetch failed');
      }),
    );
    const price = new PriceService(keyless);

    await price.getCryptoPricesEur(['bitcoin']);
    const riders = [price.getCryptoPricesEur(['ethereum']), price.getCryptoPricesEur(['solana'])];

    for (const rider of riders) {
      await expect(rider).rejects.toBeInstanceOf(SourceUnavailableError);
    }
  });

  it('keeps asking once the request it queued behind came back', async () => {
    const sent: string[] = [];
    vi.stubGlobal('fetch', fakeCoinGecko(sent));
    const price = new PriceService(keyless);

    await price.getCryptoPricesEur(['bitcoin']);
    await expect(price.getCryptoPricesEur(['ethereum'])).resolves.toEqual({ ethereum: 100 });
    expect(sent).toHaveLength(2);
  });
});
