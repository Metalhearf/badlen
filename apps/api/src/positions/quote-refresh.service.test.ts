import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { FakePrisma } from '../common/fake-prisma';
import { runWithLocale } from '../common/request-locale';
import { SourceUnavailableError } from '../integrations/http';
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

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: ALICE, email: 'alice@example.test', role: 'user' }]);
  db.seed('account', [{ id: 'acc', userId: ALICE, name: 'PEA', type: 'pea', currency: 'EUR' }]);
  db.seed('asset', [
    {
      id: 'asset-etf',
      userId: ALICE,
      kind: 'etf',
      isin: 'IE00B4L5Y983',
      ticker: 'IWDA.AS',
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
      isin: 'FR0010135103',
      ticker: null,
      coingeckoId: null,
      name: 'Fonds Multisupport Prudent',
      currency: 'EUR',
    },
  ]);
  db.seed('holding', [
    { id: 'hold-etf', accountId: 'acc', assetId: 'asset-etf', quantity: '10' },
    { id: 'hold-btc', accountId: 'acc', assetId: 'asset-btc', quantity: '0.5' },
    { id: 'hold-fund', accountId: 'acc', assetId: 'asset-fund', quantity: '3' },
  ]);
  return db;
}

function service(
  db: FakePrisma,
  quote: () => Promise<{ price: number; currency: string } | null>,
  crypto: () => Promise<Record<string, number>> = () => Promise.resolve({}),
) {
  const etfPrice = { getQuote: vi.fn(quote) };
  const price = { getCryptoPricesEur: vi.fn(crypto) };
  return {
    svc: new QuoteRefreshService(db.client(), etfPrice as never, price as never),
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
    const db = world();
    const { svc, etfPrice } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));

    const res = await refresh(svc, 'hold-etf');

    expect(etfPrice.getQuote).toHaveBeenCalledWith('IWDA.AS');
    expect(res).toEqual({
      price: 512.4,
      priceDate: '2026-08-01',
      quoteCurrency: null,
      cooldownSeconds: QUOTE_REFRESH_COOLDOWN_MS / 1000,
    });
    expect(db.rows('priceHistory')).toHaveLength(1);
  });

  it('refuses a second click inside the wait, and says how long is left', async () => {
    const db = world();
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
    const db = world();
    const { svc } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));
    await refresh(svc, 'hold-etf');

    vi.advanceTimersByTime(60_000);
    await expect(refresh(svc, 'hold-etf')).rejects.toMatchObject({ status: 429 });
    vi.advanceTimersByTime(60_000);

    // Two minutes after the fetch, not two minutes after the last refusal.
    await expect(refresh(svc, 'hold-etf')).resolves.toMatchObject({ price: 512.4 });
  });

  it('lets the line be refreshed again once the wait is over', async () => {
    const db = world();
    let value = 512.4;
    const { svc } = service(db, () => Promise.resolve({ price: value, currency: 'EUR' }));
    await refresh(svc, 'hold-etf');

    vi.advanceTimersByTime(QUOTE_REFRESH_COOLDOWN_MS);
    value = 519.9;
    await expect(refresh(svc, 'hold-etf')).resolves.toMatchObject({ price: 519.9 });
    // Same day, so the quote is corrected rather than filed twice.
    expect(db.rows('priceHistory')).toHaveLength(1);
  });

  it('holds each security to its own wait', async () => {
    const db = world();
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
    const db = world();
    db.seed('priceHistory', [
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
    const db = world();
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
    const db = world();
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
    const db = world();
    const { svc } = service(db, () => Promise.resolve({ price: 512.4, currency: 'EUR' }));

    await expect(call(svc, 'hold-etf')).resolves.toMatchObject({ wrote: true });
    // A line nothing here can price: no source asked, no row written, nothing to record.
    await expect(call(svc, 'hold-fund')).resolves.toMatchObject({ wrote: false });
  });

  it('counts a foreign quote as written, because the stored row moved', async () => {
    const db = world();
    const { svc } = service(db, () => Promise.resolve({ price: 611.2, currency: 'USD' }));

    // The euro figure of the line is untouched, but the price history and the currency
    // of the asset are not: what the next valuation reads has changed.
    await expect(call(svc, 'hold-etf')).resolves.toMatchObject({ wrote: true });
  });

  it('refuses a line that is not the reader own, before any network call', async () => {
    const db = world();
    db.seed('user', [{ id: 'user-bob', email: 'bob@example.test', role: 'user' }]);
    db.seed('account', [{ id: 'acc-bob', userId: 'user-bob', name: 'PEA', type: 'pea' }]);
    db.seed('holding', [
      { id: 'hold-bob', accountId: 'acc-bob', assetId: 'asset-etf', quantity: '1' },
    ]);
    const { svc, etfPrice } = service(db, () => Promise.resolve({ price: 1, currency: 'EUR' }));

    await expect(refresh(svc, 'hold-bob')).rejects.toBeInstanceOf(NotFoundException);
    expect(etfPrice.getQuote).not.toHaveBeenCalled();
  });
});
