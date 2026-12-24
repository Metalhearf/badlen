import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { SOURCE_TIMEOUT_MS, SourceUnavailableError } from './http';
import { PriceService } from './price.service';
import { EtfPriceService } from './etf-price.service';
import { OpenFigiService } from './openfigi.service';
import { EtfCompositionService } from './etf-composition.service';
import { emptyDatabase } from '../common/test-db';
import { AccountsService } from '../accounts/accounts.service';
import { SnapshotsService } from '../accounts/snapshots.service';

/**
 * What happens when the three external sources go down.
 *
 * Badlen reads prices from Yahoo Finance, CoinGecko and OpenFIGI, and its crypto
 * history from Binance, which is a fourth network dependency and held to the same
 * rules here. A self-hosted instance on a domestic line loses all four regularly, so
 * each of them is exercised here in the three ways a source actually fails: it
 * refuses the connection, it accepts it and then says nothing, or it answers 200 with
 * something that is not what was asked for (a rate-limit page, a null, a zero, a
 * number written as a string).
 *
 * Two properties are asserted throughout, and they are the whole point:
 *
 *   - the wait is bounded. Nothing here may hang; the deadline is
 *     SOURCE_TIMEOUT_MS and the tests move a fake clock past it.
 *   - the failure is honest. A source that is down never becomes a price of
 *     zero, an unknown ticker, or an empty history indistinguishable from a real
 *     one. A price that entered a total wrongly is worse than a price absent,
 *     because a total is read as a fact.
 */

/** A source that answers, with whatever body the test hands it. */
function answers(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const ok = init.ok ?? true;
  return vi.fn().mockResolvedValue({
    ok,
    status: init.status ?? (ok ? 200 : 500),
    json: async () => body,
  });
}

/** A source that answers 200 with an HTML page: the shape of a rate-limit wall. */
function answersHtml() {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('Unexpected token < in JSON at position 0');
    },
  });
}

/** A source whose host does not resolve, or refuses the connection. */
function refuses() {
  return vi.fn().mockRejectedValue(new TypeError('fetch failed'));
}

/** A source that accepts the connection and then never says anything. */
function neverAnswers() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          const err = new Error('This operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  );
}

/** The outage a call reported, or a failure saying it reported something else. */
async function outageOf(p: Promise<unknown>): Promise<SourceUnavailableError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof SourceUnavailableError) return err;
    throw err;
  }
  throw new Error('expected a SourceUnavailableError, the call resolved');
}

/**
 * Runs a call against a source that never answers, and returns how long the
 * caller waited on a clock the test controls. A missing deadline never returns.
 */
async function waitedFor(start: () => Promise<unknown>): Promise<number> {
  vi.useFakeTimers();
  try {
    vi.stubGlobal('fetch', neverAnswers());
    const begin = Date.now();
    const settled = start().then(
      () => Date.now() - begin,
      () => Date.now() - begin,
    );
    // Well past any acceptable deadline: what is asserted is when it gave up.
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    return await settled;
  } finally {
    vi.useRealTimers();
  }
}

const noKeys = { get: () => undefined } as unknown as ConfigService;
const coinGecko = () => new PriceService(noKeys as never);
const yahoo = () => new EtfPriceService();
const openFigi = () => new OpenFigiService(noKeys as never);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CoinGecko unreachable, slow, or answering anything at all', () => {
  it('says the source is down rather than serving an empty price map', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.source).toBe('CoinGecko');
    expect(outage.reason).toBe('network');
  });

  it('says the same in front of an HTML page served with a 200', async () => {
    vi.stubGlobal('fetch', answersHtml());
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.reason).toBe('malformed');
  });

  it('says the same in front of a 429', async () => {
    vi.stubGlobal('fetch', answers({}, { ok: false, status: 429 }));
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.reason).toBe('status');
  });

  it('says the same in front of a bare null or number served with a 200', async () => {
    for (const body of [null, 0, 'ok']) {
      vi.stubGlobal('fetch', answers(body));
      expect((await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']))).reason).toBe(
        'malformed',
      );
      expect((await outageOf(coinGecko().getMarketChartEur('bitcoin'))).reason).toBe('malformed');
    }
  });

  it('gives up at the timeout and not later', async () => {
    const waited = await waitedFor(() => coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('drops a zero, a null, a string and a negative instead of taking them for prices', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        bitcoin: { eur: 0 },
        ethereum: { eur: null },
        solana: { eur: '142.5' },
        cardano: { eur: -1 },
        ripple: {},
        tron: { eur: 1e31 },
        polkadot: { eur: 4.2 },
      }),
    );
    // Only the one real number survives: a zero written to price history is a
    // zero in the total, and nothing tells it apart from an asset worth nothing.
    const asked = ['bitcoin', 'ethereum', 'solana', 'cardano', 'ripple', 'tron', 'polkadot'];
    expect(await coinGecko().getCryptoPricesEur(asked)).toEqual({ polkadot: 4.2 });
  });

  it('drops the same values inside a history', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        prices: [
          [Date.UTC(2026, 0, 1), 0],
          [Date.UTC(2026, 0, 2), null],
          [Date.UTC(2026, 0, 3), '5'],
          [Date.UTC(2026, 0, 5), 1e31],
          [1e20, 7],
          [Date.UTC(2026, 0, 4), 42],
        ],
      }),
    );
    expect(await coinGecko().getMarketChartEur('bitcoin')).toEqual([
      { date: '2026-01-04', price: 42 },
    ]);
  });

  it('keeps a restored id inside the coin it names', async () => {
    const fetch = answers({ prices: [] });
    vi.stubGlobal('fetch', fetch);
    await coinGecko().getMarketChartEur('../../simple/price?ids=bitcoin#');
    expect(String(fetch.mock.calls[0][0])).toMatch(
      /^https:\/\/api\.coingecko\.com\/api\/v3\/coins\/[^/?#]+\/market_chart\?/,
    );
  });

  it('does not mistake an empty history for a source that is down', async () => {
    vi.stubGlobal('fetch', refuses());
    await outageOf(coinGecko().getMarketChartEur('bitcoin'));
    vi.stubGlobal('fetch', answers({ prices: [] }));
    expect(await coinGecko().getMarketChartEur('bitcoin')).toEqual([]);
    // Its answer for an id it does not list.
    vi.stubGlobal('fetch', answers({ error: 'coin not found' }, { ok: false, status: 404 }));
    expect(await coinGecko().getMarketChartEur('no-such-coin')).toEqual([]);
  });
});

describe('Binance, the deep source, never lingers', () => {
  /** One kline page of `n` rows, dated day by day from 2019. */
  function page(n: number) {
    return Array.from({ length: n }, (_, i) => [
      Date.UTC(2019, 0, 1) + i * 86_400_000,
      '1',
      '1',
      '1',
      '100',
    ]);
  }

  it('stops when its budget is spent, without walking every page', async () => {
    vi.useFakeTimers();
    try {
      const full = page(1000);
      // Each page answers in eight seconds: under the per-request deadline, so
      // the pages succeed, and the walk is stopped by its own overall budget.
      const slowPages = vi.fn(
        () => new Promise((resolve) => setTimeout(() => resolve(answered(full)), 8_000)),
      );
      vi.stubGlobal('fetch', slowPages);
      const run = coinGecko().getBinanceDailyEur('BTCEUR');
      await vi.advanceTimersByTimeAsync(20 * 60_000);
      const got = await run;
      // Forty pages at eight seconds each would be five minutes and twenty
      // seconds on one coin, and the nightly backfill walks every coin in turn.
      expect(slowPages.mock.calls.length).toBeGreaterThan(1);
      expect(slowPages.mock.calls.length).toBeLessThan(40);
      // Cut short, so it says so: the days it did get are worth keeping, and the
      // depth they stop at is not the depth Binance has.
      expect(got.outage?.source).toBe('Binance');
      expect(got.points.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the pages it got when one fails, and drops the unusable closes', async () => {
    const good = [
      [Date.UTC(2019, 0, 1), '1', '1', '1', '100'],
      [Date.UTC(2019, 0, 2), '1', '1', '1', '0'],
      [Date.UTC(2019, 0, 3), '1', '1', '1', 'nope'],
      ['2019-01-04', '1', '1', '1', '100'],
      [1e20, '1', '1', '1', '100'],
    ];
    vi.stubGlobal('fetch', answers(good));
    expect(await coinGecko().getBinanceDailyEur('BTCEUR')).toEqual({
      points: [{ date: '2019-01-01', price: 100 }],
      outage: null,
    });
  });

  /**
   * The distinction section 7 exists for, applied to the fourth source: a pair
   * Binance has nothing for and a Binance that is down both come back as a short
   * list, and only one of the two is an answer.
   */
  it('tells "Binance has nothing for this pair" from "Binance is down"', async () => {
    vi.stubGlobal('fetch', answers([]));
    expect(await coinGecko().getBinanceDailyEur('XYZEUR')).toEqual({ points: [], outage: null });

    vi.stubGlobal('fetch', refuses());
    const down = await coinGecko().getBinanceDailyEur('BTCEUR');
    expect(down.points).toEqual([]);
    expect(down.outage?.source).toBe('Binance');
    expect(down.outage?.reason).toBe('network');
  });

  it('names a page that is not a list of klines as the cut, so the history falls back', async () => {
    for (const body of [{ code: -1003, msg: 'Too much request weight used' }, [null, 'x']]) {
      vi.stubGlobal('fetch', answers(body));
      const got = await coinGecko().getBinanceDailyEur('BTCEUR');
      expect(got.points).toEqual([]);
      if (!Array.isArray(body)) expect(got.outage?.reason).toBe('malformed');
    }
  });

  it('serves the pages it got before the cut, and names the cut', async () => {
    const first = page(1000);
    let call = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        call++;
        return call === 1 ? Promise.resolve(answered(first)) : Promise.reject(new Error('reset'));
      }),
    );
    const got = await coinGecko().getBinanceDailyEur('BTCEUR');
    expect(got.points).toHaveLength(1000);
    expect(got.points[0]!.date).toBe('2019-01-01');
    expect(got.outage?.source).toBe('Binance');
  });
});

function answered(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

/** What Yahoo's chart endpoint answers, with a 404, for a symbol it does not list. */
const yahooUnknown = {
  chart: {
    result: null,
    error: { code: 'Not Found', description: 'No data found, symbol may be delisted' },
  },
};

describe('Yahoo unreachable, slow, or answering anything at all', () => {
  const chart = (meta: unknown) => ({ chart: { result: [{ meta }] } });

  it('tells "Yahoo is down" from "Yahoo does not know this symbol"', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(yahoo().getQuote('CW8.PA'));
    expect(outage.source).toBe('Yahoo Finance');

    // Yahoo answered, and has nothing: that is not an outage, it is an answer.
    vi.stubGlobal('fetch', answers({ chart: { result: [] } }));
    expect(await yahoo().getQuote('ZZZZ.PA')).toBeNull();

    // Which it says with a 404 in practice.
    vi.stubGlobal('fetch', answers(yahooUnknown, { ok: false, status: 404 }));
    expect(await yahoo().getQuote('ZZZZ.PA')).toBeNull();
    expect(await yahoo().getHistory('ZZZZ.PA')).toEqual({ currency: null, points: [] });
  });

  it('gives up at the timeout and not later', async () => {
    const waited = await waitedFor(() => yahoo().getQuote('CW8.PA'));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('refuses a quote of zero, a negative one, or one written as a string', async () => {
    for (const price of [0, -3, '512.4', null, undefined]) {
      vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: price, currency: 'EUR' })));
      expect(await yahoo().getQuote('CW8.PA')).toBeNull();
    }
  });

  it('refuses a quote Yahoo states no currency for rather than assuming euros', async () => {
    vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: 512.4 })));
    expect(await yahoo().getQuote('BSSL')).toBeNull();
  });

  it('serves the currency exactly as Yahoo writes it, pence included', async () => {
    vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: 8123, currency: 'GBp' })));
    // "GBp" is pence. Upper-casing it to "GBP" would multiply the line by a hundred.
    expect(await yahoo().getQuote('BSSL.L')).toEqual({ price: 8123, currency: 'GBp' });
  });

  it('serves a history with no currency empty, and says so by that emptiness', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        chart: {
          result: [
            {
              meta: {},
              timestamp: [1_767_225_600],
              indicators: { quote: [{ close: [100] }] },
            },
          ],
        },
      }),
    );
    expect(await yahoo().getHistory('BSSL')).toEqual({ currency: null, points: [] });
  });

  it('drops the null or zero closes of an otherwise good history', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        chart: {
          result: [
            {
              meta: { currency: 'EUR' },
              timestamp: [1_767_225_600, 1_767_312_000, 1_767_398_400, 1e20, 1_767_484_800],
              indicators: { quote: [{ close: [100, null, 0, 90, 1e31] }] },
            },
          ],
        },
      }),
    );
    const history = await yahoo().getHistory('CW8.PA');
    expect(history.currency).toBe('EUR');
    expect(history.points).toEqual([{ date: '2026-01-01', close: 100 }]);
  });
});

describe('OpenFIGI unreachable, slow, or answering anything at all', () => {
  it('tells "OpenFIGI is down" from "this ISIN names nothing"', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(openFigi().resolveIsin('ZZTESTETF018'));
    expect(outage.source).toBe('OpenFIGI');

    vi.stubGlobal('fetch', answers([{ data: [] }]));
    await expect(openFigi().resolveIsin('ZZTESTETF018')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('gives up at the timeout and not later', async () => {
    const waited = await waitedFor(() => openFigi().resolveIsin('ZZTESTETF018'));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('refuses a listing with no ticker instead of building a symbol out of the ISIN', async () => {
    // The ISIN was used as the Yahoo symbol when OpenFIGI gave no ticker, which
    // creates a line Yahoo will never price, with nothing saying why.
    vi.stubGlobal('fetch', answers([{ data: [{ exchCode: 'FP', name: 'Un fonds' }] }]));
    await expect(openFigi().resolveIsin('ZZTESTETF018')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('picks the listing carrying a ticker when another has none', async () => {
    vi.stubGlobal(
      'fetch',
      answers([
        {
          data: [
            { exchCode: 'FP', name: 'Sans ticker' },
            { ticker: 'MAPM', exchCode: 'GY' },
          ],
        },
      ]),
    );
    expect((await openFigi().resolveIsin('ZZTESTETF018')).yahooSymbol).toBe('MAPM.DE');
  });
});

describe('The Yahoo library, the one with no timeout of its own', () => {
  it('bounds a composition Yahoo accepts and then leaves hanging', async () => {
    // yahoo-finance2 ships its request timeout commented out of its defaults, and
    // this call is on a page load. Without a deadline of ours it never returns.
    const waited = await waitedFor(() => new EtfCompositionService().fetchExpenseRatio('CW8.PA'));
    expect(waited).toBeLessThanOrEqual(SOURCE_TIMEOUT_MS);
  });

  it('drops a weight no fund can have', async () => {
    const composition = new EtfCompositionService();
    Object.assign(composition, {
      yf: {
        quoteSummary: async () => ({
          topHoldings: {
            sectorWeightings: [{ technology: 0.3 }, { energy: NaN }, { realestate: 4 }],
            holdings: [
              { holdingName: 'Real', holdingPercent: 0.05 },
              { holdingName: 'Below', holdingPercent: -0.02 },
              { holdingName: 'Missing', holdingPercent: NaN },
              { holdingName: 'Whole', holdingPercent: 12 },
            ],
          },
        }),
      },
    });
    expect(await composition.fetch('CW8.PA')).toEqual({
      sectors: [{ key: 'technology', pct: 30 }],
      holdings: [{ name: 'Real', pct: 5 }],
      source: 'yahoo',
    });
  });
});

/** A reader clicking in the interface, over a dead network. */
async function reader() {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: 'u1', email: 'a@b.test', username: 'a', role: 'user', passwordHash: 'x' },
  ]);
  await db.seed('Account', [
    { id: 'acc', userId: 'u1', name: 'PEA', type: 'pea', currency: 'EUR' },
  ]);
  const composition = { fetchExpenseRatio: vi.fn(async () => null), fetch: async () => null };
  const service = new AccountsService(
    db.db,
    { decrypt: (v: string) => v } as never,
    undefined as never,
    undefined as never,
    coinGecko(),
    openFigi(),
    yahoo(),
    composition as never,
  );
  return { db, service, composition };
}

describe('What the reader reads when a source is down', () => {
  it('answers 503 naming OpenFIGI, and not 500, when an ISIN cannot be resolved', async () => {
    const { service } = await reader();
    vi.stubGlobal('fetch', refuses());
    await expect(
      service.addHolding('u1', 'acc', { isin: 'ZZTESTETF018', quantity: '1' } as never),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not say "unknown ticker" when it is Yahoo that is down', async () => {
    const { service } = await reader();
    vi.stubGlobal('fetch', refuses());
    const failure = await service
      .addCryptoHolding('u1', 'acc', { symbol: 'SOL', quantity: 2 } as never)
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect(String((failure as Error).message)).toContain('Yahoo Finance');
  });

  it('still says "unknown ticker" when Yahoo answers and does not know it', async () => {
    for (const unknown of [
      answers({ chart: { result: [] } }),
      answers(yahooUnknown, { ok: false, status: 404 }),
    ]) {
      const { service } = await reader();
      vi.stubGlobal('fetch', unknown);
      await expect(
        service.addCryptoHolding('u1', 'acc', { symbol: 'ZZZ', quantity: 2 } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('writes no quote when the source is down, and leaves the last known one in place', async () => {
    const { db, service } = await reader();
    await db.seed('Asset', [
      { id: 'a1', userId: 'u1', kind: 'etf', ticker: 'CW8.PA', name: 'World', currency: 'EUR' },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    await db.seed('PriceHistory', [
      { id: 'p1', assetId: 'a1', date: new Date('2026-01-01'), price: '500', currency: 'EUR' },
    ]);
    vi.stubGlobal('fetch', refuses());

    await expect(service.refresh('u1', 'acc')).rejects.toBeInstanceOf(ServiceUnavailableException);
    // The last known price is untouched: no zero, no row added, nothing invented.
    const prices = await db.db.orm.public.PriceHistory.all();
    expect(prices).toHaveLength(1);
    expect(prices[0]!.price.toFixed()).toBe('500');
  });

  it('waits out a silent Yahoo once per refresh, not once per line', async () => {
    const { db, service, composition } = await reader();
    const ids = ['a1', 'a2', 'a3'];
    await db.seed(
      'Asset',
      ids.map((id) => ({ id, userId: 'u1', kind: 'etf', ticker: `${id}.PA`, name: id })),
    );
    await db.seed(
      'Holding',
      ids.map((id) => ({ id: `h-${id}`, accountId: 'acc', assetId: id, quantity: '1' })),
    );
    const waited = await waitedFor(() => service.refresh('u1', 'acc'));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
    // Nor asked for the fund's charge, which waits on the same Yahoo.
    expect(composition.fetchExpenseRatio).not.toHaveBeenCalled();
  });

  it('waits out each silent source once per history backfill, and says so on every line', async () => {
    const { db } = await reader();
    const lines = [
      { id: 'e1', kind: 'etf', ticker: 'E1.PA' },
      { id: 'e2', kind: 'etf', ticker: 'E2.PA' },
      { id: 'c1', kind: 'crypto', coingeckoId: 'cardano' },
      { id: 'c2', kind: 'crypto', coingeckoId: 'polkadot' },
    ];
    await db.seed(
      'Asset',
      lines.map((a) => ({ ...a, userId: 'u1', name: a.id })),
    );
    await db.seed(
      'Holding',
      lines.map(({ id }) => ({
        id: `h-${id}`,
        accountId: 'acc',
        assetId: id,
        quantity: '1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      })),
    );
    const snapshots = new SnapshotsService(db.db, null as never, coinGecko(), yahoo());
    const waited = await waitedFor(() => snapshots.backfillForUser('u1'));
    expect(waited).toBe(2 * SOURCE_TIMEOUT_MS);
    const assets = await db.db.orm.public.Asset.orderBy((a) => a.id.asc()).all();
    expect(assets.map((a) => [a.id, a.quoteError])).toEqual(
      lines.map((a) => [a.id, 'timeout']).sort(),
    );
  });

  it('counts the lines left on their old quote when Yahoo answers without one', async () => {
    const { db, service } = await reader();
    await db.seed('Asset', [
      { id: 'a1', userId: 'u1', kind: 'etf', ticker: 'CW8.PA', name: 'World', currency: 'EUR' },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', answers({ chart: { result: [{ meta: { regularMarketPrice: 0 } }] } }));
    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 0,
      unpriced: 1,
      foreignCurrency: 0,
    });
    expect(await db.db.orm.public.PriceHistory.all()).toHaveLength(0);
  });
});
