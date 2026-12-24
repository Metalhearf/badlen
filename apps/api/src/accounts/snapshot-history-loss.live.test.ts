import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import type { PriceService } from '../integrations/price.service';
import type { EtfPriceService } from '../integrations/etf-price.service';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import { utcToday } from '../common/date-utc';

/**
 * A stored point survives the rewrites that follow it. Each rewrite used to drop every
 * rebuilt point and walk only the priced days plus its own: a past balance followed by any
 * write of today emptied the history in between, and the nightly run did the same to the
 * weekend days of a reader holding a fund.
 *
 * Skipped unless `LIVE_DB_URL` is set. From the repository root, with a spare port and a
 * container name of your own:
 *
 *   docker run -d --name badlen-db-loss -e POSTGRES_USER=hl -e POSTGRES_PASSWORD=hl \
 *     -e POSTGRES_DB=hl -p 55472:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://hl:hl@127.0.0.1:55472/hl?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma7 migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/snapshot-history-loss.live.test.ts
 *
 *   docker rm -fv badlen-db-loss
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const DAY_MS = 24 * 60 * 60 * 1000;
const ago = (n: number) => new Date(utcToday().getTime() - n * DAY_MS);

let db: Db;
let snapshots: SnapshotsService;

/** A reader with one savings account and sixty live points, one per night, as the cron leaves them. */
async function reader(name: string): Promise<{ userId: string; accountId: string }> {
  await db.orm.public.User.where({ username: name }).deleteAndCount();
  const { id: userId } = await db.orm.public.User.create({
    email: `${name}@example.test`,
    username: name,
    passwordHash: 'x',
  });
  const { id: accountId } = await db.orm.public.Account.create({
    userId,
    name: 'Savings',
    type: 'savings',
  });
  await db.orm.public.ManualBalance.create({
    accountId,
    date: ago(60),
    balance: toBig('1000.00'),
  });
  for (let n = 60; n >= 1; n--) {
    await db.orm.public.NetWorthSnapshot.create({
      userId,
      date: ago(n),
      gross: toBig('1000.00'),
      liabilities: toBig('0.00'),
      net: toBig('1000.00'),
      breakdown: { byCat: { epargne: '1000.00' } },
    });
  }
  return { userId, accountId };
}

/** What a balance route does: write the balance, rewrite from its day, take today's point. */
async function writeBalance(userId: string, accountId: string, date: Date, balance: string) {
  await db.orm.public.ManualBalance.upsert({
    create: { accountId, date, balance: toBig(balance) },
    update: { balance: toBig(balance) },
    conflictOn: ['accountId', 'date'],
  });
  await snapshots.rewriteFrom(userId, date);
  await snapshots.runForUser(userId);
}

const pointsBetween = async (userId: string, from: Date, to: Date) =>
  (
    await db.orm.public.NetWorthSnapshot.where({ userId })
      .where((s) => s.date.gte(from))
      .where((s) => s.date.lte(to))
      .aggregate((a) => ({ n: a.count() }))
  ).n;

const nightly = (userId: string) => snapshots.backfillForUser(userId);

describe.skipIf(!LIVE_DB_URL)('a rewritten point survives the next rewrite', () => {
  beforeAll(() => {
    db = openDatabase(LIVE_DB_URL!);
    const valuation = new ValuationService(db);
    snapshots = new SnapshotsService(db, valuation, {} as PriceService, {} as EtfPriceService);
  });

  afterAll(async () => {
    await db?.close();
  });

  it('keeps the history of balances alone through a past balance, then one of today', async () => {
    const { userId, accountId } = await reader('loss-balances');
    await writeBalance(userId, accountId, ago(40), '1500.00');
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);

    await writeBalance(userId, accountId, utcToday(), '1600.00');
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
    await nightly(userId);
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
    const corrected = await db.orm.public.NetWorthSnapshot.where({ userId, date: ago(1) }).first();
    expect(corrected?.net.toFixed(2)).toBe('1500.00');
  }, 60_000);

  it('keeps the weekend points of a fund priced on weekdays through the nightly run', async () => {
    const { userId, accountId } = await reader('loss-weekends');
    const pea = await db.orm.public.Account.create({ userId, name: 'PEA', type: 'pea' });
    const fund = await db.orm.public.Asset.create({
      userId,
      kind: 'fund',
      name: 'Fund',
      isin: 'ZZTESTFUND01',
    });
    const holding = await db.orm.public.Holding.create({
      accountId: pea.id,
      assetId: fund.id,
      quantity: toBig('10'),
    });
    await db.orm.public.Holding.where({ id: holding.id }).updateFirst({ entryDate: ago(90) });
    const weekdays = Array.from({ length: 90 }, (_, i) => ago(90 - i)).filter(
      (d) => d.getUTCDay() % 6 !== 0,
    );
    await db.orm.public.PriceHistory.createAndCount(
      weekdays.map((date) => ({ assetId: fund.id, date, price: toBig('100'), currency: 'EUR' })),
    );

    await writeBalance(userId, accountId, ago(40), '1500.00');
    await nightly(userId);
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
  }, 60_000);

  it('gives back, at night, the days already lost between the first point and the last', async () => {
    const { userId } = await reader('loss-restore');
    await db.orm.public.NetWorthSnapshot.where({ userId })
      .where((s) => s.date.gte(ago(40)))
      .where((s) => s.date.lte(ago(2)))
      .deleteAndCount();
    await nightly(userId);
    expect(await pointsBetween(userId, ago(60), ago(1))).toBe(60);
    const refilled = await db.orm.public.NetWorthSnapshot.where({ userId, date: ago(20) }).first();
    expect(refilled?.net.toFixed(2)).toBe('1000.00');
  }, 60_000);
});
