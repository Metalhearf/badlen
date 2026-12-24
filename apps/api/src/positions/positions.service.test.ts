import { afterEach, describe, it, expect, vi } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import type { Db } from '../prisma/db';
import { PositionsService } from './positions.service';

/** Only `compositionForAsset` reaches the ETF composition service, and nothing here calls it. */
const unusedComposition = null as never;

const USER = 'u1';

interface Line {
  id: string;
  assetId: string;
  quantity: string;
  costBasis: string | null;
  feesTotal?: string | null;
  asset: { name: string; ticker: string; isin: string | null; kind: string; ter?: string | null };
  account: { name: string; type: string };
}

type Price = { assetId: string; price: string; date: Date };

interface Lot {
  assetId: string | null;
  side: string;
  quantity: string;
  amount: string;
  date: Date;
  unitPrice?: string;
  securityName?: string;
  asset?: { name: string } | null;
  account?: { name: string };
}

/**
 * The reader's lines, prices and lots, seeded. Two readers share the lot table: the
 * realized-gain walk and the recent-movements list, which shows each lot with its asset
 * and its account. So a lot that names neither goes on the account of the line holding
 * its asset (else one called `Compte`) and on an asset called `Ligne`, and each test
 * writes only the columns its own assertion is about.
 */
async function makeService(fixtures: { holdings: Line[]; prices: Price[]; trades?: Lot[] }) {
  const { db, seed } = await emptyDatabase();
  const lots = fixtures.trades ?? [];
  const lineAccount = new Map(fixtures.holdings.map((h) => [h.assetId, h.account.name]));
  const accountOf = (t: Lot) =>
    t.account?.name ?? (t.assetId && lineAccount.get(t.assetId)) ?? 'Compte';

  const accounts = new Map(fixtures.holdings.map((h) => [h.account.name, h.account.type]));
  for (const t of lots) if (!accounts.has(accountOf(t))) accounts.set(accountOf(t), 'cto');
  const assets = new Map<string, Record<string, unknown>>(
    fixtures.holdings.map((h) => [h.assetId, { id: h.assetId, ...h.asset }]),
  );
  for (const t of lots) {
    if (t.assetId && !assets.has(t.assetId)) {
      assets.set(t.assetId, { id: t.assetId, name: t.asset?.name ?? 'Ligne', kind: 'etf' });
    }
  }

  await seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await seed(
    'Account',
    [...accounts].map(([name, type]) => ({ id: `acc-${name}`, userId: USER, name, type })),
  );
  await seed(
    'Asset',
    [...assets.values()].map((a) => ({ ...a, userId: USER })),
  );
  await seed(
    'Holding',
    fixtures.holdings.map((h) => ({
      id: h.id,
      accountId: `acc-${h.account.name}`,
      assetId: h.assetId,
      quantity: h.quantity,
      costBasis: h.costBasis,
      feesTotal: h.feesTotal ?? null,
    })),
  );
  await seed('PriceHistory', fixtures.prices);
  await seed(
    'Trade',
    lots.map((t) => ({
      userId: USER,
      accountId: `acc-${accountOf(t)}`,
      assetId: t.assetId,
      side: t.side,
      quantity: t.quantity,
      unitPrice: t.unitPrice ?? '0',
      amount: t.amount,
      date: t.date,
      securityName: t.securityName ?? null,
    })),
  );
  return { svc: new PositionsService(db, unusedComposition) };
}

describe('PositionsService.computeForUser', () => {
  // Two lines: an ETF (with cost basis) and a crypto (without).
  function fixtures(): { holdings: Line[]; prices: Price[] } {
    const holdings = [
      {
        id: 'h-etf',
        assetId: 'a-etf',
        quantity: '10',
        costBasis: '1000',
        asset: { name: 'Mappemonde Actions', ticker: 'CW8', isin: 'ZZTESTETF018', kind: 'etf' },
        account: { name: 'PEA', type: 'pea' },
      },
      {
        id: 'h-btc',
        assetId: 'a-btc',
        quantity: '0.5',
        costBasis: null,
        asset: { name: 'Bitcoin', ticker: 'BTC', isin: null, kind: 'crypto' },
        account: { name: 'Portefeuille BTC', type: 'crypto_wallet' },
      },
    ];
    // The newest price of an asset is its current price.
    const prices = [
      { assetId: 'a-etf', price: '150', date: new Date('2026-07-20') },
      { assetId: 'a-etf', price: '140', date: new Date('2026-07-19') },
      { assetId: 'a-btc', price: '2000', date: new Date('2026-07-20') },
    ];
    return { holdings, prices };
  }

  it('computes the value, unit cost and gain of each line', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');

    const etf = res.positions.find((p) => p.id === 'h-etf')!;
    // 10 x 150 = 1500, cost basis 1000 -> +500 (+50%), unit cost = 1000/10 = 100.
    expect(etf.value).toBe('1500.00');
    expect(etf.price).toBe('150');
    expect(etf.costBasisUnit).toBe('100.00');
    expect(etf.gainAbs).toBe('500.00');
    expect(etf.gainPct).toBeCloseTo(50, 6);
    // Sparkline: qty x price, from oldest to newest.
    expect(etf.spark).toEqual(['1400.00', '1500.00']);

    const btc = res.positions.find((p) => p.id === 'h-btc')!;
    // 0.5 x 2000 = 1000, no cost basis.
    expect(btc.value).toBe('1000.00');
    expect(btc.costBasisUnit).toBeNull();
    expect(btc.gainAbs).toBeNull();
    expect(btc.gainPct).toBeNull();
  });

  it('samples the curve down to forty points over a long history', async () => {
    // 200 daily prices, and the row still carries 40 points: the first and the last are
    // kept, and every point is the quantity times the price of the day it was picked.
    // The rows are picked before being valued rather than after, so this pins the two
    // orders together: 40 numbers, the same 40 numbers.
    const prices = [];
    for (let d = 0; d < 200; d++) {
      prices.push({
        assetId: 'a-etf',
        price: String(100 + d),
        date: new Date(2026, 0, 1 + d),
      });
    }
    const { svc } = await makeService({
      holdings: [
        {
          id: 'h-etf',
          assetId: 'a-etf',
          quantity: '2',
          costBasis: null,
          asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf' },
          account: { name: 'PEA', type: 'pea' },
        },
      ],
      prices,
    });
    const res = await svc.computeForUser('u1');
    const spark = res.positions[0]!.spark;
    expect(spark).toHaveLength(40);
    // Oldest first: 2 x 100. Newest last: 2 x 299.
    expect(spark[0]).toBe('200.00');
    expect(spark.at(-1)).toBe('598.00');
    // Evenly spaced over the 200 days, so every point is a day's price doubled.
    for (const [i, value] of spark.entries()) {
      const picked = Math.round((i * 199) / 39);
      expect(value).toBe((2 * (100 + picked)).toFixed(2));
    }
  });

  it('serves the stored values for the correction form, not the displayed ones', async () => {
    // A crypto quantity with eighteen decimals and a cost basis that does not divide:
    // the PRU the row shows is a division rounded to the cent, so the correction form
    // starts from the stored strings.
    const { svc } = await makeService({
      holdings: [
        {
          id: 'h-btc',
          assetId: 'a-btc',
          quantity: '0.123456789012345678',
          costBasis: '1000.01',
          feesTotal: '12.30',
          asset: { name: 'Bitcoin', ticker: 'BTC', isin: null, kind: 'crypto', ter: null },
          account: { name: 'Portefeuille', type: 'crypto_wallet' },
        },
      ],
      prices: [{ assetId: 'a-btc', price: '90000', date: new Date('2026-07-20') }],
    });
    const row = (await svc.computeForUser('u1')).positions[0]!;
    expect(row.editable).toEqual({
      quantity: '0.123456789012345678',
      costBasis: '1000.01',
      feesTotal: '12.3',
      ter: null,
      entryDate: null,
    });
    // The quantity itself comes back whole, to its eighteenth decimal: it is a decimal
    // string and never a JSON number, which is a double by the time anything reads it
    // and drops the last three digits of this very figure.
    expect(row.quantity).toBe('0.123456789012345678');
    // The displayed PRU is a rounded division of the two: saving it back as the cost
    // basis would move the line by a few cents on every visit.
    expect(row.costBasisUnit).toBe('8100.08');
  });

  it("carries the fund's TER among the correctable values", async () => {
    const { svc } = await makeService({
      holdings: [
        {
          id: 'h-etf',
          assetId: 'a-etf',
          quantity: '10',
          costBasis: null,
          asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf', ter: '0.38' },
          account: { name: 'PEA', type: 'pea' },
        },
      ],
      prices: [],
    });
    const row = (await svc.computeForUser('u1')).positions[0]!;
    expect(row.editable).toEqual({
      quantity: '10',
      costBasis: null,
      feesTotal: null,
      ter: '0.38',
      entryDate: null,
    });
  });

  it('sums the latent gain, and leaves the realized one unknown with no dated lot', async () => {
    // Nothing in the product writes a dated lot, so a reader who typed their lines
    // by hand has none. Answering 0 would tell them they sold nothing at a gain.
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    expect(res.summary.unrealized).toBe('500.00');
    expect(res.summary.realized).toBeNull();
    expect(res.summary.total).toBeNull();
  });

  it('computes weights that add up to about 100 %', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    // 1500 + 1000 = 2500 -> 60% / 40%.
    // A valued book weighs every line: a null here is the defect, not a zero.
    for (const p of res.positions) expect(p.weight, p.id).not.toBeNull();
    const total = res.positions.reduce((s, p) => s + p.weight!, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(res.positions.find((p) => p.id === 'h-etf')!.weight).toBeCloseTo(60, 6);
    expect(res.positions.find((p) => p.id === 'h-btc')!.weight).toBeCloseTo(40, 6);
  });

  it('sorts the positions by descending value', async () => {
    const { svc } = await makeService(fixtures());
    const res = await svc.computeForUser('u1');
    expect(res.positions.map((p) => p.id)).toEqual(['h-etf', 'h-btc']);
  });

  it('answers a summary of zeros with no position', async () => {
    const { svc } = await makeService({ holdings: [], prices: [] });
    const res = await svc.computeForUser('u1');
    expect(res.positions).toHaveLength(0);
    expect(res.summary).toEqual({ unrealized: '0.00', realized: null, total: null });
  });

  it('computes the realized gain at average cost (buy, buy, sell)', async () => {
    // Buy 10 @ 1000, buy 10 @ 1400 -> qty 20, cost 2400, avg cost 120.
    // Sell 10 @ 1500 -> realized = 1500 - 120*10 = 300.
    const trades = [
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: '10',
        amount: '1000',
        date: new Date('2020-01-01'),
      },
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: '10',
        amount: '1400',
        date: new Date('2021-01-01'),
      },
      {
        assetId: 'a-etf',
        side: 'sell',
        quantity: '10',
        amount: '1500',
        date: new Date('2023-01-01'),
      },
    ];
    const { svc } = await makeService({ holdings: [], prices: [], trades });
    const res = await svc.computeForUser('u1');
    expect(res.summary.realized).toBe('300.00');
    // No holdings -> unrealized 0, total = realized.
    expect(res.summary.unrealized).toBe('0.00');
    expect(res.summary.total).toBe('300.00');
  });

  it('ignores sales with no prior buy', async () => {
    const trades = [
      {
        assetId: 'a-btc',
        side: 'sell',
        quantity: '1',
        amount: '500',
        date: new Date('2022-01-01'),
      },
    ];
    const { svc } = await makeService({ holdings: [], prices: [], trades });
    const res = await svc.computeForUser('u1');
    expect(res.summary.realized).toBe('0.00');
    expect(res.summary.total).toBe('0.00');
  });

  it('tells a realized zero from an unknown realized gain', async () => {
    // Lots on file but never a sell: zero is what the lots say, and it is stated.
    const buyOnly = [
      {
        assetId: 'a-etf',
        side: 'buy',
        quantity: '10',
        amount: '1000',
        date: new Date('2020-01-01'),
      },
    ];
    const held = await (
      await makeService({ ...fixtures(), trades: buyOnly })
    ).svc.computeForUser('u1');
    expect(held.summary.realized).toBe('0.00');
    expect(held.summary.total).toBe('500.00');

    // Same portfolio, no lot at all: the figure is not zero, it is unknown.
    const typed = await (await makeService(fixtures())).svc.computeForUser('u1');
    expect(typed.summary.realized).toBeNull();
    expect(typed.summary.total).toBeNull();
  });

  /**
   * The list under the table. A movement here is a dated order on a security, the
   * same row the lot history of a position shows; a deposit or a withdrawal is a
   * Transaction and is not read by this service at all.
   */
  it('serves the last ten orders, newest first', async () => {
    // Twelve monthly buys, oldest first: the answer must be the ten newest, and
    // it must be turned round. `take` is asserted through the count, so a service
    // that fetched everything and sliced in JavaScript would still pass. The cost of
    // that shape is what page-cost.test.ts holds, not this file.
    const trades = Array.from({ length: 12 }, (_, i) => ({
      assetId: 'a-etf',
      side: 'buy',
      quantity: '1',
      unitPrice: `${100 + i}`,
      amount: `${100 + i}`,
      date: new Date(`2026-${String(i + 1).padStart(2, '0')}-01`),
      asset: { name: 'Mappemonde Actions' },
      account: { name: 'PEA' },
    }));
    const { svc } = await makeService({ holdings: [], prices: [], trades });
    const res = await svc.computeForUser('u1');

    expect(res.movements).toHaveLength(10);
    expect(res.movements[0]).toEqual({
      date: '2026-12-01',
      side: 'buy',
      name: 'Mappemonde Actions',
      accountName: 'PEA',
      quantity: '1',
      unitPrice: '111',
      amount: '111.00',
    });
    expect(res.movements.at(-1)?.date).toBe('2026-03-01');
  });

  it('names a lot by its stored label when it points at no asset', async () => {
    // A restored file can carry a lot whose security never resolved. It is still a
    // movement, and dropping it would make the list disagree with the realized gain
    // walked from the same table.
    const { svc } = await makeService({
      holdings: [],
      prices: [],
      trades: [
        {
          assetId: null,
          side: 'sell',
          quantity: '2',
          unitPrice: '50',
          amount: '100',
          date: new Date('2026-05-04'),
          asset: null,
          securityName: 'ORPEA',
          account: { name: 'CTO' },
        },
      ],
    });
    const res = await svc.computeForUser('u1');
    expect(res.movements).toEqual([
      {
        date: '2026-05-04',
        side: 'sell',
        name: 'ORPEA',
        accountName: 'CTO',
        quantity: '2',
        unitPrice: '50',
        amount: '100.00',
      },
    ]);
  });

  it('serves an empty list when no lot is recorded', async () => {
    // The state most readers are in: nothing in the product writes a Trade.
    const res = await (await makeService(fixtures())).svc.computeForUser('u1');
    expect(res.movements).toEqual([]);
  });
});

/**
 * The row carries two fee figures and they measure two different things. `feesTotal` is
 * the cumulative brokerage cost the reader typed on the line, in euros; `ter` is the
 * fund's ongoing charges, an annual percentage stored on the Asset. The comment on
 * `feesTotal` called it "cumulative cost of ownership (TER + fees)", which told a reader
 * the euro figure already carried the charges, and the fees page reads the two off this
 * same row as disjoint quantities. These pin the disjunction from the side that produces
 * the row: one line where both are set, with values chosen so any folding of one into the
 * other lands on a number no assertion here allows.
 */
describe('the two fee figures of a position row', () => {
  const withBoth = () => ({
    holdings: [
      {
        id: 'h-etf',
        assetId: 'a-etf',
        quantity: '200',
        costBasis: '28000',
        feesTotal: '12.00',
        asset: { name: 'ETF', ticker: 'E', isin: null, kind: 'etf', ter: '0.2' },
        account: { name: 'PEA', type: 'pea' },
      },
    ],
    prices: [{ assetId: 'a-etf', price: '150', date: new Date('2026-07-20') }],
  });

  it('reports the typed fees and the fund charges as two separate figures', async () => {
    const { svc } = await makeService(withBoth());
    const row = (await svc.computeForUser('u1')).positions[0]!;

    // 200 x 150 = 30 000 of value, 0.2% of which is 60 a year of charges nobody typed.
    expect(row.value).toBe('30000.00');
    expect(row.feesTotal).toBe('12.00');
    expect(row.ter).toBe(0.2);
    // What a row that really carried "TER + fees" would have answered: the charges of one
    // year on top of the typed fees, or the charges alone on a line with nothing typed.
    expect(row.feesTotal).not.toBe('72.00');
    expect(row.feesTotal).not.toBe('60.00');
    // The correction form prefills two fields from two columns, and neither is derived
    // from the other: 12 stays a euro amount and 0.2 stays a percentage.
    expect(row.editable.feesTotal).toBe('12');
    expect(row.editable.ter).toBe('0.2');
  });

  it('leaves the euro figure null on a line whose only fee fact is the fund charge', async () => {
    const f = withBoth();
    const holding = { ...f.holdings[0]!, feesTotal: null };
    const { svc } = await makeService({ ...f, holdings: [holding] });
    const row = (await svc.computeForUser('u1')).positions[0]!;

    // Null, not 60, and not 0 either: the reader typed no brokerage fee, and the 0.2%
    // the fund charges has never been turned into euros already paid anywhere.
    expect(row.feesTotal).toBeNull();
    expect(row.ter).toBe(0.2);
    expect(row.value).toBe('30000.00');
  });
});

/** What an asset's row holds of its composition, as the next reader of it sees it. */
function storedComposition(db: Db, assetId: string) {
  return db.orm.public.Asset.where({ id: assetId })
    .select('composition', 'compositionFetchedAt')
    .first();
}

/**
 * The one refresh this product performs while serving a GET, and the account it may not
 * perform it for: `GET /positions/:id/composition`, `GET /analysis/category/:key` and
 * `GET /analysis/account/:id` all land here and, on a cache older than a week, would call
 * the price provider from the online demo, which has no network.
 */
describe('PositionsService.compositionForAsset, on the demonstration account', () => {
  const FETCHED = { sectors: [{ key: 'tech', pct: 40 }], holdings: [], source: 'yahoo' };

  async function makeComposition(isDemo: boolean, cached?: { at: Date }) {
    const composition = { fetch: vi.fn().mockResolvedValue(FETCHED) };
    const asset = {
      id: 'a-etf',
      userId: isDemo ? 'demo-user' : 'u1',
      kind: 'etf',
      ticker: 'CW8',
      composition: cached
        ? { sectors: [{ key: 'sante', pct: 10 }], holdings: [], source: 'y' }
        : null,
      compositionFetchedAt: cached?.at ?? null,
    };
    const { db, seed } = await emptyDatabase();
    await seed('User', [
      { id: asset.userId, email: 'a@example.test', username: 'a', passwordHash: 'x', isDemo },
    ]);
    await seed('Asset', [{ ...asset, name: 'Mappemonde Actions' }]);
    return {
      svc: new PositionsService(db, composition as never),
      stored: () => storedComposition(db, asset.id),
      composition,
      asset,
    };
  }

  /** Older than the week the cache lasts, so the refresh is the branch under test. */
  const lastYear = () => ({ at: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) });

  it('writes nothing and asks no provider for it', async () => {
    const { svc, stored, composition, asset } = await makeComposition(true, lastYear());

    const answer = await svc.compositionForAsset(asset);

    expect(await stored()).toEqual({
      composition: asset.composition,
      compositionFetchedAt: asset.compositionFetchedAt,
    });
    expect(composition.fetch).not.toHaveBeenCalled();
    // And the screen keeps showing what the row holds, unrefreshed, rather than nothing.
    expect(answer!.sectors).toEqual([{ key: 'sante', pct: 10 }]);
  });

  it('answers nothing at all when that account has no cache to show', async () => {
    const { svc, stored, asset } = await makeComposition(true);

    expect(await svc.compositionForAsset(asset)).toBeNull();
    expect(await stored()).toEqual({ composition: null, compositionFetchedAt: null });
  });

  it('still refreshes it for an ordinary reader, which is what the cache is for', async () => {
    const { svc, stored, composition, asset } = await makeComposition(false, lastYear());

    const answer = await svc.compositionForAsset(asset);

    expect(composition.fetch).toHaveBeenCalledWith('CW8');
    expect(await stored()).toEqual({
      composition: FETCHED,
      compositionFetchedAt: new Date(answer!.fetchedAt),
    });
    expect(answer!.sectors).toEqual(FETCHED.sectors);
  });
});

describe('PositionsService.compositionForAsset, when the source has nothing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks again only once the hour is up', async () => {
    const { db, seed } = await emptyDatabase();
    vi.useFakeTimers();
    const composition = { fetch: vi.fn().mockResolvedValue(null) };
    const svc = new PositionsService(db, composition as never);
    const asset = {
      id: 'a-stock',
      userId: 'u1',
      kind: 'stock',
      ticker: 'AIR.PA',
      composition: null,
      compositionFetchedAt: null,
    };
    await seed('User', [{ id: 'u1', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
    await seed('Asset', [{ ...asset, name: 'Airbus' }]);

    expect(await svc.compositionForAsset(asset)).toBeNull();
    expect(await svc.compositionForAsset(asset)).toBeNull();
    expect(composition.fetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60 * 60 * 1000);
    await svc.compositionForAsset(asset);
    expect(composition.fetch).toHaveBeenCalledTimes(2);
    expect(await storedComposition(db, asset.id)).toEqual({
      composition: null,
      compositionFetchedAt: null,
    });
  });
});
