import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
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
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/snapshot-history-loss.live.test.ts
 *
 *   docker rm -fv badlen-db-loss
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const DAY_MS = 24 * 60 * 60 * 1000;
const ago = (n: number) => new Date(utcToday().getTime() - n * DAY_MS);

let prisma: PrismaClient;
let snapshots: SnapshotsService;

/** A reader with one savings account and sixty live points, one per night, as the cron leaves them. */
async function reader(name: string): Promise<{ userId: string; accountId: string }> {
  await prisma.user.deleteMany({ where: { username: name } });
  const { id: userId } = await prisma.user.create({
    data: { email: `${name}@example.test`, username: name, passwordHash: 'x' },
  });
  const { id: accountId } = await prisma.account.create({
    data: { userId, name: 'Savings', type: 'savings' },
  });
  await prisma.manualBalance.create({ data: { accountId, date: ago(60), balance: '1000.00' } });
  for (let n = 60; n >= 1; n--) {
    await prisma.netWorthSnapshot.create({
      data: {
        userId,
        date: ago(n),
        gross: '1000.00',
        liabilities: '0.00',
        net: '1000.00',
        breakdown: { byCat: { epargne: '1000.00' } },
      },
    });
  }
  return { userId, accountId };
}

/** What a balance route does: write the balance, rewrite from its day, take today's point. */
async function writeBalance(userId: string, accountId: string, date: Date, balance: string) {
  await prisma.manualBalance.upsert({
    where: { accountId_date: { accountId, date } },
    create: { accountId, date, balance },
    update: { balance },
  });
  await snapshots.rewriteFrom(userId, date);
  await snapshots.runForUser(userId);
}

const pointsBetween = (userId: string, from: Date, to: Date) =>
  prisma.netWorthSnapshot.count({ where: { userId, date: { gte: from, lte: to } } });

const nightly = (userId: string) => snapshots.backfillForUser(userId);

describe.skipIf(!LIVE_DB_URL)('a rewritten point survives the next rewrite', () => {
  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    const valuation = new ValuationService(prisma as unknown as PrismaService);
    snapshots = new SnapshotsService(
      prisma as unknown as PrismaService,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('keeps the history of balances alone through a past balance, then one of today', async () => {
    const { userId, accountId } = await reader('loss-balances');
    await writeBalance(userId, accountId, ago(40), '1500.00');
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);

    await writeBalance(userId, accountId, utcToday(), '1600.00');
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
    await nightly(userId);
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
    const corrected = await prisma.netWorthSnapshot.findFirst({ where: { userId, date: ago(1) } });
    expect(corrected?.net.toFixed(2)).toBe('1500.00');
  }, 60_000);

  it('keeps the weekend points of a fund priced on weekdays through the nightly run', async () => {
    const { userId, accountId } = await reader('loss-weekends');
    const pea = await prisma.account.create({ data: { userId, name: 'PEA', type: 'pea' } });
    const fund = await prisma.asset.create({
      data: { userId, kind: 'fund', name: 'Fund', isin: 'ZZTESTFUND01' },
    });
    const holding = await prisma.holding.create({
      data: { accountId: pea.id, assetId: fund.id, quantity: '10' },
    });
    await prisma.holding.update({ where: { id: holding.id }, data: { entryDate: ago(90) } });
    const weekdays = Array.from({ length: 90 }, (_, i) => ago(90 - i)).filter(
      (d) => d.getUTCDay() % 6 !== 0,
    );
    await prisma.priceHistory.createMany({
      data: weekdays.map((date) => ({ assetId: fund.id, date, price: '100', currency: 'EUR' })),
    });

    await writeBalance(userId, accountId, ago(40), '1500.00');
    await nightly(userId);
    expect(await pointsBetween(userId, ago(40), ago(1))).toBe(40);
  }, 60_000);

  it('gives back, at night, the days already lost between the first point and the last', async () => {
    const { userId } = await reader('loss-restore');
    await prisma.netWorthSnapshot.deleteMany({
      where: { userId, date: { gte: ago(40), lte: ago(2) } },
    });
    await nightly(userId);
    expect(await pointsBetween(userId, ago(60), ago(1))).toBe(60);
    const refilled = await prisma.netWorthSnapshot.findFirst({ where: { userId, date: ago(20) } });
    expect(refilled?.net.toFixed(2)).toBe('1000.00');
  }, 60_000);
});
