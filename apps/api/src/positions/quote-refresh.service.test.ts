import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { runWithLocale } from '../common/request-locale';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { clearSourceRefusals, SourceUnavailableError } from '../integrations/http';
import { PriceService } from '../integrations/price.service';
import { QuoteRefreshService, QUOTE_REFRESH_COOLDOWN_MS } from './quote-refresh.service';

/**
 * Refreshing one price from its own row, and the wait that keeps that door from being a
 * way to hit a rate limit.
 *
 * The two facts that matter to a reader are asserted here rather than described: a
 * second click inside the wait changes nothing and says how long is left, and a click
 * after the wait works again. Time is moved with fake timers rather than slept through,
 * so the wait is tested at its real length and the suite still finishes.
 */

const ALICE = 'user-alice';
const alice = { id: ALICE, email: 'alice@example.test', username: 'alice', passwordHash: 'x' };

const priceRows = (db: TestDatabase) => db.db.orm.public.PriceHistory.all();

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [alice]);
  await db.seed('Account', [
    { id: 'acc', userId: ALICE, name: 'PEA', type: 'pea', currency: 'EUR' },
  ]);
  await db.seed('Asset', [
    {
      id: 'asset-etf',
      userId: ALICE,
      kind: 'etf',
      isin: 'ZZMAPMONDE17',
      ticker: 'MAPM.ZZ',
      coingeckoId: null,
      name: 'MSCI World',
      currency: 'EUR',
    },
    {
      id: 'asset-btc',
      userId: ALICE,
      kind: 'crypto',
      isin: null,
      ticker: 'BTC',
      coingeckoId: 'bitcoin',
      name: 'Bitcoin',
      currency: 'EUR',
    },
    // A line nothing here can price: a fund held by its ISIN alone, with no ticker to
    // ask Yahoo for. The demo data ships exactly this one, and its row is where the
    // refresh button appears next to "no price".
    {
      id: 'asset-fund',
      userId: ALICE,
      kind: 'fund',
      isin: 'ZZPRUDENT012',
      ticker: null,
      coingeckoId: null,
      name: 'Fonds Multisupport Prudent',
      currency: 'EUR',
    },
  ]);
  await db.seed('Holding', [
    { id: 'hold-etf', accountId: 'acc', assetId: 'asset-etf', quantity: '10' },
    { id: 'hold-btc', accountId: 'acc', assetId: 'asset-btc', quantity: '0.5' },
    { id: 'hold-fund', accountId: 'acc', assetId: 'asset-fund', quantity: '3' },
  ]);
  return db;
}

function service(
  db: TestDatabase,
  quote: () => Promise<{ price: number; currency: string } | null>,
  crypto: () => Promise<Record<string, number>> = () => Promise.resolve({}),
) {
  const etfPrice = { getQuote: vi.fn(quote) };
  const price = { getCryptoPricesEur: vi.fn(crypto) };
  return {
    svc: new QuoteRefreshService(db.db, etfPrice as never, price as never),
    etfPrice,
    price,
  };
}

const call = (svc: QuoteRefreshService, id: string) =>
  runWithLocale('en', () => svc.refreshForHolding(ALICE, id));

/** What the row reads, which is all these cases are about; `wrote` has its own below. */
const refresh = (svc: QuoteRefreshService, id: string) => call(svc, id).then((r) => r.result);

describe('refreshing one price from its row', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T10:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('stores today quote and answers what the row will show', async () => {
    const db = await world();
    const { svc, etfPrice } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));

    const res = await refresh(svc, 'hold-etf');

    expect(etfPrice.getQuote).toHaveBeenCalledWith('MAPM.ZZ');
    expect(res).toEqual({
      price: 512.4,
      priceDate: '2026-08-01',
      quoteCurrency: null,
      cooldownSeconds: QUOTE_REFRESH_COOLDOWN_MS / 1000,
    });
    expect(await priceRows(db)).toHaveLength(1);
  });

  it('refuses a second click inside the wait, and says how long is left', async () => {
    const db = await world();
    const { svc, etfPrice } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));
    await refresh(svc, 'hold-etf');

    vi.advanceTimersByTime(30_000);
    await expect(refresh(svc, 'hold-etf')).rejects.toMatchObject({
      status: 429,
      // The remaining wait is the message: a click that changed nothing has to say
      // when one will. Phrased by `formatRetryDelay`, the same function the rate
      // limiter uses, so the two waits of this application read alike, and carried as
      // a number too so a browser that forgot the wait can pick the countdown back up.
      response: {
        message: 'This price was just refreshed. Try again in 2 minutes.',
        retryAfterSeconds: 90,
      },
    });
    // And the refusal cost nothing: no second call to Yahoo.
    expect(etfPrice.getQuote).toHaveBeenCalledTimes(1);

    // The wait counts down for real rather than reading the same sentence throughout.
    vi.advanceTimersByTime(89_000);
    await expect(refresh(svc, 'hold-etf')).rejects.toMatchObject({
      response: {
        message: 'This price was just refreshed. Try again in 1 second.',
        retryAfterSeconds: 1,
      },
    });
  });

  it('does not push its own deadline further away when it refuses', async () => {
    const db = await world();
    const { svc } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));
    await refresh(svc, 'hold-etf');

    vi.advanceTimersByTime(60_000);
    await expect(refresh(svc, 'hold-etf')).rejects.toMatchObject({ status: 429 });
    vi.advanceTimersByTime(60_000);

    // Two minutes after the fetch, not two minutes after the last refusal.
    await expect(refresh(svc, 'hold-etf')).resolves.toMatchObject({ price: 512.4 });
  });

  it('lets the line be refreshed again once the wait is over', async () => {
    const db = await world();
    let value = 512.4;
    const { svc } = service(db, () => Promise.resolve({ price: value, currency: 'EUR' }));
    await refresh(svc, 'hold-etf');

    vi.advanceTimersByTime(QUOTE_REFRESH_COOLDOWN_MS);
    value = 519.9;
    await expect(refresh(svc, 'hold-etf')).resolves.toMatchObject({ price: 519.9 });
    // Same day, so the quote is corrected rather than filed twice.
    expect(await priceRows(db)).toHaveLength(1);
  });

  it('holds each security to its own wait', async () => {
    const db = await world();
    const { svc } = service(
      db,
      () => Promise.resolve({ price: 512.4, currency: 'EUR' }),
      () => Promise.resolve({ bitcoin: 58_000 }),
    );
    await refresh(svc, 'hold-etf');

    // A wait on one line is not a wait on the next: the two go to different sources.
    await expect(refresh(svc, 'hold-btc')).resolves.toMatchObject({ price: 58_000 });
    await expect(refresh(svc, 'hold-etf')).rejects.toMatchObject({ status: 429 });
  });

  it('names a foreign quote instead of pretending the line was repriced', async () => {
    const db = await world();
    await db.seed('PriceHistory', [
      {
        id: 'px-old',
        assetId: 'asset-etf',
        date: new Date('2026-07-20T00:00:00.000Z'),
        price: '480',
        currency: 'EUR',
      },
    ]);
    const { svc } = service(db, () => Promise.resolve({ price: 611.2, currency: 'USD' }));

    const res = await refresh(svc, 'hold-etf');

    // The dollar close is filed, and the euro figure the row reads is the old one:
    // nothing here converts money, so saying otherwise would be a wrong number.
    expect(res.quoteCurrency).toBe('USD');
    expect(res.price).toBe(480);
    expect(res.priceDate).toBe('2026-07-20');
  });

  it('starts no wait when the source was the thing that failed', async () => {
    const db = await world();
    let down = true;
    const { svc } = service(db, () => {
      if (down) throw new SourceUnavailableError('Yahoo Finance', 'network', 'fetch failed');
      return Promise.resolve({ price: 512.4, currency: 'EUR' });
    });

    await expect(refresh(svc, 'hold-etf')).rejects.toBeInstanceOf(ServiceUnavailableException);
    down = false;
    // Nothing was fetched, so there is nothing to wait for: the reader may click again.
    await expect(refresh(svc, 'hold-etf')).resolves.toMatchObject({ price: 512.4 });
  });

  it('starts no wait on a line no source can price, and says so', async () => {
    const db = await world();
    const { svc, etfPrice, price } = service(db, () =>
      Promise.resolve({ price: 512.4, currency: 'EUR' }),
    );

    const res = await refresh(svc, 'hold-fund');

    // Nothing was asked of anybody: no ticker to give Yahoo, no CoinGecko id.
    expect(etfPrice.getQuote).not.toHaveBeenCalled();
    expect(price.getCryptoPricesEur).not.toHaveBeenCalled();
    // So there is no wait, and the answer says zero rather than sending the browser
    // into a two-minute countdown for a call that never left the process.
    expect(res.cooldownSeconds).toBe(0);

    // And the next click is not refused. A 429 "This price was just refreshed" here
    // would be untrue twice over: nothing was refreshed and nothing was hit.
    await expect(refresh(svc, 'hold-fund')).resolves.toMatchObject({ cooldownSeconds: 0 });
  });

  /**
   * The point of the day rests on the quote, so the route takes one and has to be told
   * whether there is anything to take it for. Three answers, and only the first wrote.
   */
  it('says whether a quote was written, which is what the point of the day rests on', async () => {
    const db = await world();
    const { svc } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));

    await expect(call(svc, 'hold-etf')).resolves.toMatchObject({ wrote: true });
    // A line nothing here can price: no source asked, no row written, nothing to record.
    await expect(call(svc, 'hold-fund')).resolves.toMatchObject({ wrote: false });
  });

  it('counts a foreign quote as written, because the stored row moved', async () => {
    const db = await world();
    const { svc } = service(db, () => Promise.resolve({ price: 611.2, currency: 'USD' }));

    // The euro figure of the line is untouched, but the price history and the currency
    // of the asset are not: what the next valuation reads has changed.
    await expect(call(svc, 'hold-etf')).resolves.toMatchObject({ wrote: true });
  });

  it('writes no price its column would store as zero, so the line stays unquoted', async () => {
    const db = await world();
    const { svc } = service(db, () => Promise.resolve({ price: 0.000000004, currency: 'EUR' }));
    await expect(call(svc, 'hold-etf')).resolves.toMatchObject({ wrote: false });
    expect(await priceRows(db)).toHaveLength(0);
  });

  it('refuses a line that is not the reader own, before any network call', async () => {
    const db = await world();
    await db.seed('User', [
      { id: 'user-bob', email: 'bob@example.test', username: 'bob', passwordHash: 'x' },
    ]);
    await db.seed('Account', [{ id: 'acc-bob', userId: 'user-bob', name: 'PEA', type: 'pea' }]);
    await db.seed('Holding', [
      { id: 'hold-bob', accountId: 'acc-bob', assetId: 'asset-etf', quantity: '1' },
    ]);
    const { svc, etfPrice } = service(db, () => Promise.resolve({ price: 1, currency: 'EUR' }));

    await expect(refresh(svc, 'hold-bob')).rejects.toBeInstanceOf(NotFoundException);
    expect(etfPrice.getQuote).not.toHaveBeenCalled();
  });
});

/**
 * The wait above is per security, and that is deliberate: two lines are two prices, and
 * a reader watching one of them must not be locked out by having just looked at the
 * other. What a line cannot know is which provider it shares with its neighbours, and
 * six crypto rows all go to CoinGecko, which serves a keyless caller five distinct
 * requests a minute.
 *
 * Six clicks down the column sent one request each would reprice five rows and tell the
 * sixth the source is down, after which the stated refusal covers every coin for the rest
 * of the minute. Six clicks are plausible use, not an attack.
 *
 * Two facts are pinned below. Asks that overlap travel in one request, because the
 * endpoint takes a list and grouping costs a row nothing while pacing would have cost
 * it the seconds the reader is watching. And once the source has stated when to come
 * back, the clicks made inside that delay never leave the machine: the reader is told
 * which source is down instead of watching row after row fail.
 */
describe('a column of crypto rows clicked down', () => {
  const COINS = ['cardano', 'polkadot', 'chainlink', 'dogecoin', 'stellar', 'monero', 'tron'];

  beforeEach(() => clearSourceRefusals());
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSourceRefusals();
  });

  async function column() {
    const db = await emptyDatabase();
    await db.seed('User', [alice]);
    await db.seed('Account', [{ id: 'acc', userId: ALICE, name: 'Wallet', type: 'crypto_wallet' }]);
    await db.seed(
      'Asset',
      COINS.map((coin, i) => ({
        id: `asset-${i}`,
        userId: ALICE,
        kind: 'crypto',
        isin: null,
        ticker: null,
        coingeckoId: coin,
        name: coin,
        currency: 'EUR',
      })),
    );
    await db.seed(
      'Holding',
      COINS.map((_, i) => ({
        id: `hold-${i}`,
        accountId: 'acc',
        assetId: `asset-${i}`,
        quantity: '1',
      })),
    );
    return db;
  }

  /** A keyless CoinGecko: five distinct requests a minute, then the rest of it back. */
  function fakeCoinGecko(sent: string[], allAsked: () => Promise<unknown>) {
    let served = 0;
    return vi.fn(async (url: string) => {
      sent.push(url);
      await allAsked();
      if (++served > 5) {
        return {
          ok: false,
          status: 429,
          headers: { get: (name: string) => (name === 'retry-after' ? '60' : null) },
          json: async () => ({}),
        };
      }
      const ids = new URL(url).searchParams.get('ids')?.split(',') ?? [];
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => Object.fromEntries(ids.map((id, i) => [id, { eur: 10 + i }])),
      };
    });
  }

  /**
   * Six clicks overlap because a call to CoinGecko outlasts six reads of the database. A
   * stub answers at once and the reads take their turn on the one connection, so the
   * source here answers only once all six rows have asked.
   */
  async function column6() {
    const db = await column();
    const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;
    const price = new PriceService(keyless);
    const asks = vi.fn((ids: string[]) => price.getCryptoPricesEur(ids));
    const svc = new QuoteRefreshService(db.db, {} as never, { getCryptoPricesEur: asks } as never);
    const allAsked = () => vi.waitFor(() => expect(asks).toHaveBeenCalledTimes(6));
    return { svc, allAsked };
  }

  it('prices six rows clicked together without spending six of the minute', async () => {
    const sent: string[] = [];
    const { svc, allAsked } = await column6();
    vi.stubGlobal('fetch', fakeCoinGecko(sent, allAsked));

    const prices = await Promise.all(
      COINS.slice(0, 6).map((_, i) => refresh(svc, `hold-${i}`).then((r) => r.price)),
    );

    // Every row repriced, none of them left to fail: before the asks were grouped the
    // sixth met the refusal and the five others lost the rest of the minute with it.
    expect(prices.every((price) => price !== null)).toBe(true);
    expect(sent.length).toBeLessThanOrEqual(2);
    // And the six coins were asked for, not five of them plus a row answered from a
    // neighbour's quote: each name appears once across what left the machine.
    const asked = sent.flatMap((url) => new URL(url).searchParams.get('ids')!.split(','));
    expect([...asked].sort()).toEqual([...COINS.slice(0, 6)].sort());
  });

  it('tells every row of a failed batch, rather than leaving one silent', async () => {
    const { svc, allAsked } = await column6();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await allAsked();
        throw new Error('fetch failed');
      }),
    );

    const outcomes = await Promise.all(
      COINS.slice(0, 6).map((_, i) =>
        call(svc, `hold-${i}`).then(
          () => 'ok',
          (err: unknown) => (err instanceof ServiceUnavailableException ? 'source down' : 'other'),
        ),
      ),
    );

    expect(outcomes).toEqual(Array<string>(6).fill('source down'));
  });

  it('stops reaching the source once it has stated when to come back', async () => {
    let served = 0;
    const source = vi.fn(async () => {
      if (++served <= 5) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) };
      }
      return {
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name === 'retry-after' ? '60' : null) },
        json: async () => ({}),
      };
    });
    vi.stubGlobal('fetch', source);
    const db = await column();
    const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;
    const svc = new QuoteRefreshService(db.db, {} as never, new PriceService(keyless));

    const outcomes: string[] = [];
    for (const [i] of COINS.entries()) {
      outcomes.push(
        await call(svc, `hold-${i}`).then(
          () => 'ok',
          (err: unknown) => (err instanceof ServiceUnavailableException ? 'source down' : 'other'),
        ),
      );
    }

    expect(outcomes).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'source down', 'source down']);
    // Five answers and the one refusal: the seventh click sent nothing.
    expect(source.mock.calls.length).toBe(6);
  });
});
