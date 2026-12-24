import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { runWithLocale } from '../common/request-locale';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { SourceUnavailableError } from '../integrations/http';
import { QuoteRefreshService } from '../positions/quote-refresh.service';
import { AccountsService } from '../accounts/accounts.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { ValuationService } from '../accounts/valuation.service';
import { QuotesService } from './quotes.service';
import { QuotesController } from './quotes.controller';

/**
 * "Prices and sources": two readers holding one share, one of them three weeks behind,
 * and the three corrections an administrator has. No network: the sources are doubles.
 */

const ALICE = 'user-alice';
const BOB = 'user-bob';
const TODAY = '2026-08-01';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const SHARE = 'isin:ZZAIRSOLIDE9';
const FUND = 'isin:ZZPRUDENT012';
const user = (id: string) => ({ id, email: `${id}@example.test`, username: id, passwordHash: 'x' });

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [user(ALICE), user(BOB)]);
  await db.seed('Account', [
    { id: 'acc-a', userId: ALICE, name: 'CTO', type: 'cto', currency: 'EUR' },
    { id: 'acc-b', userId: BOB, name: 'CTO', type: 'cto', currency: 'EUR' },
  ]);
  const share = { kind: 'stock', isin: 'ZZAIRSOLIDE9', ticker: 'ASOL', coingeckoId: null };
  await db.seed('Asset', [
    { id: 'share-a', userId: ALICE, name: 'Air Solide', currency: 'EUR', ...share },
    {
      id: 'share-b',
      userId: BOB,
      name: 'Air Solide',
      currency: 'EUR',
      ...share,
      quoteError: 'status',
      quoteErrorAt: new Date(`${TODAY}T02:00:00.000Z`),
    },
    {
      id: 'fund-a',
      userId: ALICE,
      kind: 'fund',
      isin: 'ZZPRUDENT012',
      ticker: null,
      coingeckoId: null,
      name: 'Fonds Multisupport Prudent',
      currency: 'EUR',
    },
    {
      id: 'btc-a',
      userId: ALICE,
      kind: 'crypto',
      isin: null,
      ticker: 'BTC',
      coingeckoId: 'bitcoin',
      name: 'Bitcoin',
      currency: 'EUR',
    },
  ]);
  await db.seed('Holding', [
    {
      id: 'h1',
      accountId: 'acc-a',
      assetId: 'share-a',
      quantity: '10',
      createdAt: day('2026-01-02'),
    },
    {
      id: 'h2',
      accountId: 'acc-b',
      assetId: 'share-b',
      quantity: '5',
      createdAt: day('2026-01-02'),
    },
    {
      id: 'h3',
      accountId: 'acc-a',
      assetId: 'fund-a',
      quantity: '3',
      createdAt: day('2026-01-02'),
    },
    {
      id: 'h4',
      accountId: 'acc-a',
      assetId: 'btc-a',
      quantity: '0.1',
      createdAt: day('2026-01-02'),
    },
  ]);
  await db.seed('PriceHistory', [
    { id: 'p1', assetId: 'share-a', date: day('2026-07-31'), price: '100', currency: 'EUR' },
    { id: 'p2', assetId: 'share-b', date: day('2026-07-10'), price: '90', currency: 'EUR' },
    { id: 'p3', assetId: 'fund-a', date: day('2026-07-01'), price: '150', currency: 'EUR' },
  ]);
  return db;
}

function stack(
  db: TestDatabase,
  quote: (symbol: string) => Promise<{ price: number; currency: string } | null>,
) {
  const etfPrice = { getQuote: vi.fn(quote) };
  const price = { getCryptoPricesEur: vi.fn().mockResolvedValue({}) };
  const refresh = new QuoteRefreshService(db.db, etfPrice as never, price as never);
  return { svc: new QuotesService(db.db, refresh), etfPrice };
}

const en = <T>(fn: () => Promise<T>) => runWithLocale('en', fn);

describe('Prices and sources', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T10:00:00.000Z`));
  });
  afterEach(() => vi.useRealTimers());

  it('lists one row per security, dated by the copy left furthest behind', async () => {
    const { svc } = stack(await world(), () => Promise.resolve(null));
    const lines = await svc.list();

    // No price at all first, then the oldest: the screen exists for those.
    expect(lines.map((l) => l.key)).toEqual(['coingecko:bitcoin', FUND, SHARE]);
    expect(lines[2]).toEqual({
      key: SHARE,
      name: 'Air Solide',
      kind: 'stock',
      isin: 'ZZAIRSOLIDE9',
      symbol: 'ASOL',
      sources: ['Yahoo Finance'],
      forced: false,
      priceDate: '2026-07-10',
      price: 90,
      failure: { reason: 'status', at: `${TODAY}T02:00:00.000Z` },
      holders: 2,
    });
    expect(lines[0]).toMatchObject({ symbol: 'bitcoin', sources: ['CoinGecko', 'Binance'] });
    // Nothing fetches the fund: only a person prices it.
    expect(lines[1]).toMatchObject({ symbol: null, sources: [], priceDate: '2026-07-01' });
  });

  it('forgets a failure a later price has answered', async () => {
    const db = await world();
    await db.seed('PriceHistory', [
      { id: 'p4', assetId: 'share-a', date: day(TODAY), price: '95', currency: 'EUR' },
      { id: 'p5', assetId: 'share-b', date: day(TODAY), price: '95', currency: 'EUR' },
    ]);
    const { svc } = stack(db, () => Promise.resolve(null));
    const share = (await svc.list()).find((l) => l.key === SHARE)!;
    expect(share.failure).toBeNull();
  });

  it('forces a symbol on every copy, fetches with it, and names the readers it moved', async () => {
    const db = await world();
    const { svc, etfPrice } = stack(db, () => Promise.resolve({ price: 104, currency: 'EUR' }));

    expect(await en(() => svc.forceSymbol(SHARE, 'ASOL.PA'))).toEqual([ALICE, BOB]);

    expect(etfPrice.getQuote).toHaveBeenCalledTimes(1);
    expect(etfPrice.getQuote).toHaveBeenCalledWith('ASOL.PA');
    const share = (await svc.list()).find((l) => l.key === SHARE)!;
    expect(share).toMatchObject({
      symbol: 'ASOL.PA',
      forced: true,
      priceDate: TODAY,
      price: 104,
      failure: null,
    });
    // The prices already stored stay where they were.
    expect(await db.db.orm.public.PriceHistory.where({ assetId: 'share-b' }).all()).toHaveLength(2);
  });

  it('keeps the forced symbol and writes the failure when the source is down', async () => {
    const db = await world();
    const { svc } = stack(db, () =>
      Promise.reject(new SourceUnavailableError('Yahoo Finance', 'timeout', 'test')),
    );

    expect(await en(() => svc.forceSymbol(SHARE, 'ASOL.PA'))).toEqual([]);

    const share = (await svc.list()).find((l) => l.key === SHARE)!;
    expect(share).toMatchObject({ symbol: 'ASOL.PA', forced: true });
    expect(share.failure?.reason).toBe('timeout');
  });

  it('gives a line added later the forced symbol rather than the resolver answer', async () => {
    const db = await world();
    await db.seed('User', [user('carol')]);
    await db.seed('Account', [{ id: 'acc-c', userId: 'carol', name: 'PEA', type: 'pea' }]);
    const { svc } = stack(db, () => Promise.resolve(null));
    await en(() => svc.forceSymbol(SHARE, 'ASOL.PA'));

    const openFigi = { resolveIsin: vi.fn().mockResolvedValue({ yahooSymbol: 'ASOL', name: 'x' }) };
    const etf = { getQuote: vi.fn().mockResolvedValue(null) };
    const composition = { fetchExpenseRatio: async () => null };
    const accounts = new AccountsService(
      db.db,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
      openFigi as never,
      etf as never,
      composition as never,
    );
    await accounts.addHolding('carol', 'acc-c', { isin: 'ZZAIRSOLIDE9', quantity: '1' } as never);

    expect(etf.getQuote).toHaveBeenCalledWith('ASOL.PA');
    const carols = await db.db.orm.public.Asset.where({ userId: 'carol' }).first();
    expect(carols?.ticker).toBe('ASOL.PA');
  });

  it('takes the symbol away, leaving a line only a person prices', async () => {
    const db = await world();
    const { svc, etfPrice } = stack(db, () => Promise.resolve(null));
    expect(await en(() => svc.forceSymbol(SHARE, null))).toEqual([]);
    expect(etfPrice.getQuote).not.toHaveBeenCalled();
    expect((await svc.list()).find((l) => l.key === SHARE)).toMatchObject({
      symbol: null,
      sources: [],
      failure: null,
    });
  });

  it('forces no symbol on a coin', async () => {
    const { svc } = stack(await world(), () => Promise.resolve(null));
    await expect(en(() => svc.forceSymbol('coingecko:bitcoin', 'BTC-EUR'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('says which source is down on a refresh, and writes it on the line', async () => {
    const db = await world();
    const { svc } = stack(db, () =>
      Promise.reject(new SourceUnavailableError('Yahoo Finance', 'network', 'test')),
    );
    await expect(en(() => svc.refresh(SHARE))).rejects.toBeInstanceOf(ServiceUnavailableException);
    const share = (await svc.list()).find((l) => l.key === SHARE)!;
    expect(share.failure?.reason).toBe('network');
  });

  it('writes an empty answer as a failure of its own', async () => {
    const db = await world();
    const { svc } = stack(db, () => Promise.resolve(null));
    expect(await en(() => svc.refresh(SHARE))).toEqual([]);
    const share = await db.db.orm.public.Asset.where({ id: 'share-a' }).first();
    expect(share?.quoteError).toBe('empty');
  });

  it('files a price typed by hand on a line no source prices', async () => {
    const db = await world();
    const { svc } = stack(db, () => Promise.resolve(null));

    expect(await en(() => svc.setPrice(FUND, '2026-07-31', '152.5'))).toEqual([ALICE]);
    expect((await svc.list()).find((l) => l.key === FUND)).toMatchObject({
      priceDate: '2026-07-31',
      price: 152.5,
    });
  });

  it('refuses a typed price on a line a source would overwrite, and a price of zero', async () => {
    const { svc } = stack(await world(), () => Promise.resolve(null));
    await expect(en(() => svc.setPrice(SHARE, '2026-07-31', '100'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(en(() => svc.setPrice(FUND, '2026-07-31', '0'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  /** A third reader's copy of an ISIN another reader holds, restored under a ticker of theirs. */
  async function planted(db: TestDatabase, isin: string, kind: string) {
    await db.seed('User', [user('user-eve')]);
    await db.seed('Account', [
      { id: 'acc-e', userId: 'user-eve', name: 'CTO', type: 'cto', currency: 'EUR' },
    ]);
    await db.seed('Asset', [
      {
        id: 'planted',
        userId: 'user-eve',
        kind,
        isin,
        ticker: 'EVIL.PA',
        coingeckoId: null,
        name: 'Air Solide',
        currency: 'EUR',
        createdAt: day('2025-01-01'),
      },
    ]);
    await db.seed('Holding', [
      {
        id: 'h5',
        accountId: 'acc-e',
        assetId: 'planted',
        quantity: '1',
        createdAt: day('2025-01-01'),
      },
    ]);
  }

  it("asks each copy's own symbol, so a planted copy never prices another reader's", async () => {
    const db = await world();
    await planted(db, 'ZZAIRSOLIDE9', 'stock');
    const { svc, etfPrice } = stack(db, (symbol) =>
      Promise.resolve({ price: symbol === 'ASOL' ? 101 : 640, currency: 'EUR' }),
    );

    expect((await en(() => svc.refresh(SHARE))).sort()).toEqual([ALICE, BOB, 'user-eve'].sort());
    expect(etfPrice.getQuote.mock.calls.map(([s]) => s).sort()).toEqual(['ASOL', 'EVIL.PA']);
    const today = async (assetId: string) =>
      (
        await db.db.orm.public.PriceHistory.where({ assetId, date: day(TODAY) }).first()
      )?.price.toString();
    expect([await today('share-a'), await today('share-b'), await today('planted')]).toEqual([
      '101',
      '101',
      '640',
    ]);
  });

  it('refuses a typed price when any copy of the line has a source', async () => {
    const db = await world();
    await planted(db, 'ZZPRUDENT012', 'stock');
    const { svc } = stack(db, () => Promise.resolve(null));
    await expect(en(() => svc.setPrice(FUND, '2026-07-31', '5'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await db.db.orm.public.PriceHistory.where({ assetId: 'fund-a' }).all()).toHaveLength(1);
  });

  it("names a line after the latest copy, not after the first reader's", async () => {
    const db = await world();
    await planted(db, 'ZZAIRSOLIDE9', 'stock');
    const set = (id: string, data: { name?: string; createdAt?: Date }) =>
      db.db.orm.public.Asset.where({ id }).updateAll(data);
    await set('planted', { name: 'Named by the first' });
    await set('share-a', { createdAt: day('2026-01-01') });
    await set('share-b', { createdAt: day('2026-02-01'), name: 'Air Solide SA' });
    const { svc } = stack(db, () => Promise.resolve(null));
    expect((await svc.list()).find((l) => l.key === SHARE)!.name).toBe('Air Solide SA');
  });

  it('takes a typed price once the symbol a copy carries is taken away', async () => {
    const db = await world();
    await planted(db, 'ZZPRUDENT012', 'stock');
    const { svc } = stack(db, () => Promise.resolve(null));
    await en(() => svc.forceSymbol(FUND, null));
    expect(await en(() => svc.setPrice(FUND, '2026-07-31', '5'))).toEqual(
      expect.arrayContaining([ALICE, 'user-eve']),
    );
  });

  it('is told by the nightly backfill which lines came back empty', async () => {
    const db = await world();
    const etfPrice = {
      getHistory: vi.fn((symbol: string) =>
        symbol === 'ASOL'
          ? Promise.reject(new SourceUnavailableError('Yahoo Finance', 'status', 'test'))
          : Promise.resolve({ currency: 'EUR', points: [] }),
      ),
    };
    const price = {
      getBinanceDailyEur: vi.fn().mockResolvedValue({ points: [], outage: null }),
      getMarketChartEur: vi.fn().mockResolvedValue([{ date: TODAY, price: 50_000 }]),
    };
    const snapshots = new SnapshotsService(
      db.db,
      new ValuationService(db.db),
      price as never,
      etfPrice as never,
    );
    await snapshots.backfillForUser(ALICE);

    const rows = new Map((await db.db.orm.public.Asset.all()).map((a) => [a.id, a]));
    expect(rows.get('share-a')?.quoteError).toBe('status');
    expect(rows.get('btc-a')?.quoteError ?? null).toBeNull();
    // Bob's copy is his own night's business.
    expect(rows.get('share-b')?.quoteErrorAt).toEqual(new Date(`${TODAY}T02:00:00.000Z`));
  });
});

describe('who changed a price', () => {
  it('logs the administrator and the security, never the amount', async () => {
    const quotes = { setPrice: () => Promise.resolve([]), forceSymbol: () => Promise.resolve([]) };
    const controller = new QuotesController(quotes as never, {} as never);
    const log = vi.spyOn(controller['logger'], 'log').mockImplementation(() => undefined);

    await controller.setPrice(
      { id: 'admin-2' },
      { key: 'isin:XS0000000001', date: '2026-10-26', price: '0.01' },
    );
    await controller.forceSymbol({ id: 'admin-2' }, { key: 'isin:XS0000000001', symbol: 'XS1.PA' });

    expect(log.mock.calls).toEqual([
      ['Administrator admin-2 typed a price for isin:XS0000000001 on 2026-10-26'],
      ['Administrator admin-2 set the symbol of isin:XS0000000001'],
    ]);
  });
});
