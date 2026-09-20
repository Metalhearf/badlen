import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { SOURCE_TIMEOUT_MS, SourceUnavailableError } from './http';
import { PriceService } from './price.service';
import { EtfPriceService } from './etf-price.service';
import { OpenFigiService } from './openfigi.service';
import { EtfCompositionService } from './etf-composition.service';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsService } from '../accounts/accounts.service';

/**
 * Ce qui se passe quand les trois sources externes tombent.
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

describe('CoinGecko injoignable, lent, ou repondant n importe quoi', () => {
  it('dit que la source est tombee plutot que de rendre une carte de prix vide', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.source).toBe('CoinGecko');
    expect(outage.reason).toBe('network');
  });

  it('dit la meme chose devant une page HTML servie en 200', async () => {
    vi.stubGlobal('fetch', answersHtml());
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.reason).toBe('malformed');
  });

  it('dit la meme chose devant un 429', async () => {
    vi.stubGlobal('fetch', answers({}, { ok: false, status: 429 }));
    const outage = await outageOf(coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(outage.reason).toBe('status');
  });

  it('abandonne au bout du delai maximal et pas plus tard', async () => {
    const waited = await waitedFor(() => coinGecko().getCryptoPricesEur(['bitcoin']));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('ecarte un zero, un nul, une chaine et un negatif au lieu de les prendre pour des prix', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        bitcoin: { eur: 0 },
        ethereum: { eur: null },
        solana: { eur: '142.5' },
        cardano: { eur: -1 },
        ripple: {},
        polkadot: { eur: 4.2 },
      }),
    );
    // Only the one real number survives: a zero written to price history is a
    // zero in the total, and nothing tells it apart from an asset worth nothing.
    expect(await coinGecko().getCryptoPricesEur(['bitcoin'])).toEqual({ polkadot: 4.2 });
  });

  it('ecarte les memes valeurs dans un historique', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        prices: [
          [Date.UTC(2026, 0, 1), 0],
          [Date.UTC(2026, 0, 2), null],
          [Date.UTC(2026, 0, 3), '5'],
          [Date.UTC(2026, 0, 4), 42],
        ],
      }),
    );
    expect(await coinGecko().getMarketChartEur('bitcoin')).toEqual([
      { date: '2026-01-04', price: 42 },
    ]);
  });

  it('ne confond pas un historique vide avec une source tombee', async () => {
    vi.stubGlobal('fetch', refuses());
    await outageOf(coinGecko().getMarketChartEur('bitcoin'));
    vi.stubGlobal('fetch', answers({ prices: [] }));
    expect(await coinGecko().getMarketChartEur('bitcoin')).toEqual([]);
  });
});

describe('Binance, source longue haleine, ne s attarde jamais', () => {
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

  it('s arrete quand son budget est depense, sans parcourir ses quarante pages', async () => {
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

  it('garde les pages obtenues quand une page tombe, et ecarte les cloture inutilisables', async () => {
    const good = [
      [Date.UTC(2019, 0, 1), '1', '1', '1', '100'],
      [Date.UTC(2019, 0, 2), '1', '1', '1', '0'],
      [Date.UTC(2019, 0, 3), '1', '1', '1', 'nope'],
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
  it('separe « Binance n a rien pour cette paire » de « Binance est tombe »', async () => {
    vi.stubGlobal('fetch', answers([]));
    expect(await coinGecko().getBinanceDailyEur('XYZEUR')).toEqual({ points: [], outage: null });

    vi.stubGlobal('fetch', refuses());
    const down = await coinGecko().getBinanceDailyEur('BTCEUR');
    expect(down.points).toEqual([]);
    expect(down.outage?.source).toBe('Binance');
    expect(down.outage?.reason).toBe('network');
  });

  it('rend les pages obtenues avant la coupure, et nomme la coupure', async () => {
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

describe('Yahoo injoignable, lent, ou repondant n importe quoi', () => {
  const chart = (meta: unknown) => ({ chart: { result: [{ meta }] } });

  it('separe « Yahoo est tombe » de « Yahoo ne connait pas ce symbole »', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(yahoo().getQuote('CW8.PA'));
    expect(outage.source).toBe('Yahoo Finance');

    // Yahoo answered, and has nothing: that is not an outage, it is an answer.
    vi.stubGlobal('fetch', answers({ chart: { result: [] } }));
    expect(await yahoo().getQuote('ZZZZ.PA')).toBeNull();
  });

  it('abandonne au bout du delai maximal et pas plus tard', async () => {
    const waited = await waitedFor(() => yahoo().getQuote('CW8.PA'));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('refuse un cours a zero, negatif, ou ecrit en chaine', async () => {
    for (const price of [0, -3, '512.4', null, undefined]) {
      vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: price, currency: 'EUR' })));
      expect(await yahoo().getQuote('CW8.PA')).toBeNull();
    }
  });

  it('refuse un cours dont Yahoo ne dit pas la devise plutot que de le supposer en euros', async () => {
    vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: 512.4 })));
    expect(await yahoo().getQuote('BSSL')).toBeNull();
  });

  it('rend la devise exactement comme Yahoo l ecrit, pence compris', async () => {
    vi.stubGlobal('fetch', answers(chart({ regularMarketPrice: 8123, currency: 'GBp' })));
    // "GBp" is pence. Upper-casing it to "GBP" would multiply the line by a hundred.
    expect(await yahoo().getQuote('BSSL.L')).toEqual({ price: 8123, currency: 'GBp' });
  });

  it('rend un historique sans devise vide, et le dit par ce vide', async () => {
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

  it('ecarte les cloture nulles ou a zero d un historique par ailleurs bon', async () => {
    vi.stubGlobal(
      'fetch',
      answers({
        chart: {
          result: [
            {
              meta: { currency: 'EUR' },
              timestamp: [1_767_225_600, 1_767_312_000, 1_767_398_400],
              indicators: { quote: [{ close: [100, null, 0] }] },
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

describe('OpenFIGI injoignable, lent, ou repondant n importe quoi', () => {
  it('separe « OpenFIGI est tombe » de « cet ISIN ne designe rien »', async () => {
    vi.stubGlobal('fetch', refuses());
    const outage = await outageOf(openFigi().resolveIsin('ZZTESTETF018'));
    expect(outage.source).toBe('OpenFIGI');

    vi.stubGlobal('fetch', answers([{ data: [] }]));
    await expect(openFigi().resolveIsin('ZZTESTETF018')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('abandonne au bout du delai maximal et pas plus tard', async () => {
    const waited = await waitedFor(() => openFigi().resolveIsin('ZZTESTETF018'));
    expect(waited).toBe(SOURCE_TIMEOUT_MS);
  });

  it('refuse une cotation sans ticker au lieu de fabriquer un symbole a partir de l ISIN', async () => {
    // The ISIN was used as the Yahoo symbol when OpenFIGI gave no ticker, which
    // creates a line Yahoo will never price, with nothing saying why.
    vi.stubGlobal('fetch', answers([{ data: [{ exchCode: 'FP', name: 'Un fonds' }] }]));
    await expect(openFigi().resolveIsin('ZZTESTETF018')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('choisit la cotation qui porte un ticker quand une autre n en a pas', async () => {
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

describe('La bibliotheque Yahoo, celle qui n avait aucun delai', () => {
  it('borne une composition que Yahoo accepte puis laisse en plan', async () => {
    // yahoo-finance2 ships its request timeout commented out of its defaults, and
    // this call is on a page load. Without a deadline of ours it never returns.
    const waited = await waitedFor(() => new EtfCompositionService().fetchExpenseRatio('CW8.PA'));
    expect(waited).toBeLessThanOrEqual(SOURCE_TIMEOUT_MS);
  });
});

/** A reader clicking in the interface, over a Prisma double and a dead network. */
function reader() {
  const db = new FakePrisma();
  db.seed('user', [{ id: 'u1', email: 'a@b.test', role: 'user' }]);
  db.seed('account', [{ id: 'acc', userId: 'u1', name: 'PEA', type: 'pea', currency: 'EUR' }]);
  const composition = { fetchExpenseRatio: async () => null, fetch: async () => null };
  const service = new AccountsService(
    db.client(),
    { decrypt: (v: string) => v } as never,
    undefined as never,
    undefined as never,
    coinGecko(),
    openFigi(),
    yahoo(),
    composition as never,
  );
  return { db, service };
}

describe('Ce que le lecteur lit quand une source est tombee', () => {
  it('repond 503 en nommant OpenFIGI, et non 500, quand un ISIN ne peut pas etre resolu', async () => {
    const { service } = reader();
    vi.stubGlobal('fetch', refuses());
    await expect(
      service.addHolding('u1', 'acc', { isin: 'ZZTESTETF018', quantity: '1' } as never),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('ne dit pas « ticker inconnu » quand c est Yahoo qui est tombe', async () => {
    const { service } = reader();
    vi.stubGlobal('fetch', refuses());
    const failure = await service
      .addCryptoHolding('u1', 'acc', { symbol: 'SOL', quantity: 2 } as never)
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect(String((failure as Error).message)).toContain('Yahoo Finance');
  });

  it('dit encore « ticker inconnu » quand Yahoo repond et ne connait pas le ticker', async () => {
    const { service } = reader();
    vi.stubGlobal('fetch', answers({ chart: { result: [] } }));
    await expect(
      service.addCryptoHolding('u1', 'acc', { symbol: 'ZZZ', quantity: 2 } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('n ecrit aucun cours quand la source est tombee, et laisse le dernier connu en place', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      { id: 'a1', userId: 'u1', kind: 'etf', ticker: 'CW8.PA', name: 'World', currency: 'EUR' },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    db.seed('priceHistory', [
      { id: 'p1', assetId: 'a1', date: new Date('2026-01-01'), price: '500', currency: 'EUR' },
    ]);
    vi.stubGlobal('fetch', refuses());

    await expect(service.refresh('u1', 'acc')).rejects.toBeInstanceOf(ServiceUnavailableException);
    // The last known price is untouched: no zero, no row added, nothing invented.
    expect(db.rows('priceHistory')).toHaveLength(1);
    expect(db.rows('priceHistory')[0]!.price).toBe('500');
  });

  it('compte les lignes restees sur leur ancien cours quand Yahoo repond sans cours', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      { id: 'a1', userId: 'u1', kind: 'etf', ticker: 'CW8.PA', name: 'World', currency: 'EUR' },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', answers({ chart: { result: [{ meta: { regularMarketPrice: 0 } }] } }));
    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 0,
      unpriced: 1,
      foreignCurrency: 0,
    });
    expect(db.rows('priceHistory')).toHaveLength(0);
  });
});
