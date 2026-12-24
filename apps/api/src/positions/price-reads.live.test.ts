import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import { PositionsService } from './positions.service';
import { latestPriceMap } from '../accounts/counted-cost';

/**
 * The two bounded price reads, against a PostgreSQL server: the unit suites run the same
 * SQL on the in-process one, and this is the engine production runs it on.
 *
 * Skipped while `LIVE_DB_URL` is unset; `pnpm live` runs it, or by hand with a container
 * of your own as in accounts/decimal-columns.live.test.ts.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const DAY = 86_400_000;
const START = Date.UTC(2020, 0, 1);

let db: Db;
let userId = '';
let otherId = '';

/** `downsample` and `sparklineOf` written out a second time, over every stored row. */
function expectedSpark(prices: { t: number; price: Decimal }[], qtyAt: (t: number) => Decimal) {
  const P = 40;
  const pick =
    prices.length <= P
      ? prices
      : Array.from(
          { length: P },
          (_, i) => prices[Math.round((i * (prices.length - 1)) / (P - 1))]!,
        );
  return pick.map((r) => qtyAt(r.t).mul(r.price).toFixed(2));
}

/** `count` daily EUR closes from START + `from` days, and a dollar row on each day. */
async function seriesOf(assetId: string, count: number, from = 0) {
  const prices = Array.from({ length: count }, (_, i) => ({
    t: START + (from + i) * DAY,
    price: new Decimal(100 + i).div(7).toDecimalPlaces(8),
  }));
  await db.orm.public.PriceHistory.createAndCount(
    prices.flatMap((p) => [
      { assetId, date: new Date(p.t), price: toBig(p.price), currency: 'EUR' },
      { assetId, date: new Date(p.t), price: toBig('999999'), currency: 'USD' },
    ]),
  );
  return prices;
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  db = openDatabase(LIVE_DB_URL);
  const stamp = Date.now();
  userId = (
    await db.orm.public.User.create({
      email: `reads-${stamp}@example.test`,
      passwordHash: 'x',
      username: `reads-${stamp}`,
    })
  ).id;
  otherId = (
    await db.orm.public.User.create({
      email: `other-${stamp}@example.test`,
      passwordHash: 'x',
      username: `other-${stamp}`,
    })
  ).id;
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await db.orm.public.User.where((u) => u.id.in([userId, otherId])).deleteAndCount();
  await db.close();
});

describe.skipIf(!LIVE_DB_URL)('the bounded price reads', () => {
  it('draws the sparkline sparklineOf would draw out of the whole series', async () => {
    const account = (name: string) =>
      db.orm.public.Account.create({ userId, name, type: 'cto', currency: 'EUR' });
    const asset = (name: string) =>
      db.orm.public.Asset.create({ userId, kind: 'etf', name, currency: 'EUR' });
    const [long, short, stale] = await Promise.all([asset('Long'), asset('Court'), asset('Figé')]);
    const longPrices = await seriesOf(long.id, 1000);
    const shortPrices = await seriesOf(short.id, 30);
    const stalePrices = await seriesOf(stale.id, 100);

    const bought = await account('Avec lot');
    const held = await account('Sans lot');
    const late = await account('Lot après le dernier cours');
    const lot = async (accountId: string, assetId: string, t: number) =>
      db.orm.public.Trade.create({
        userId,
        accountId,
        assetId,
        date: new Date(t),
        side: 'buy',
        quantity: toBig('3'),
        unitPrice: toBig('10'),
        amount: toBig('30'),
      });
    const lotDay = START + 300 * DAY;
    const lateDay = START + 500 * DAY;
    await lot(bought.id, long.id, lotDay);
    await lot(late.id, stale.id, lateDay);
    const holding = (accountId: string, assetId: string) =>
      db.orm.public.Holding.create({ accountId, assetId, quantity: toBig('2') });
    const lines = {
      sinceLot: await holding(bought.id, long.id),
      wholeSeries: await holding(held.id, long.id),
      fewRows: await holding(held.id, short.id),
      fallback: await holding(late.id, stale.id),
    };

    // A result is read once, so the rows are taken on their way to the service.
    const query = db.query.bind(db);
    const crossed: object[] = [];
    const spy = vi.spyOn(db, 'query').mockImplementation((async (
      plan: Parameters<Db['query']>[0],
    ) => {
      const rows = await query(plan);
      crossed.push(...(rows as object[]));
      return rows;
    }) as never);
    const res = await new PositionsService(db, null as never)
      .computeForUser(userId)
      .finally(() => spy.mockRestore());
    // The bound itself: forty rows a line at most cross the wire, out of 1 000 + 1 000 + 100.
    expect(crossed.filter((r) => 'holdingId' in r)).toHaveLength(40 + 40 + 30 + 40);
    const spark = (id: string) => res.positions.find((p) => p.id === id)!.spark;
    const three = (from: number) => (t: number) => new Decimal(t >= from ? 3 : 0);
    const two = () => new Decimal(2);

    expect(spark(lines.sinceLot.id)).toEqual(
      expectedSpark(
        longPrices.filter((p) => p.t >= lotDay),
        three(lotDay),
      ),
    );
    expect(spark(lines.wholeSeries.id)).toEqual(expectedSpark(longPrices, two));
    expect(spark(lines.fewRows.id)).toEqual(expectedSpark(shortPrices, two));
    // No close on or after the lot: the whole series, as sparklineOf falls back to.
    expect(spark(lines.fallback.id)).toEqual(expectedSpark(stalePrices, three(lateDay)));
    // And each line is priced at its newest euro close, never the dollar row beside it.
    expect(res.positions.find((p) => p.id === lines.wholeSeries.id)!.price).toBe(
      longPrices.at(-1)!.price.toFixed(),
    );
  });

  it('answers the newest euro close of each of the reader’s own securities', async () => {
    const mine = await db.orm.public.Asset.create({
      userId,
      kind: 'etf',
      name: 'À moi',
      currency: 'EUR',
    });
    const theirs = await db.orm.public.Asset.create({
      userId: otherId,
      kind: 'etf',
      name: 'À un autre',
      currency: 'EUR',
    });
    const prices = await seriesOf(mine.id, 50);
    await seriesOf(theirs.id, 5);
    // A dollar close newer than every euro one is not the answer.
    await db.orm.public.PriceHistory.create({
      assetId: mine.id,
      date: new Date(START + 400 * DAY),
      price: toBig('1'),
      currency: 'USD',
    });

    const map = await latestPriceMap(db, userId);

    expect(map.get(mine.id)!.price.toFixed()).toBe(prices.at(-1)!.price.toFixed());
    expect(map.get(mine.id)!.date).toEqual(new Date(prices.at(-1)!.t));
    expect(map.has(theirs.id)).toBe(false);
  });
});
