import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { Decimal } from 'decimal.js';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from './valuation.service';
import { DashboardService } from './dashboard.service';
import { SnapshotsService } from './snapshots.service';
import type { PriceService } from '../integrations/price.service';
import type { EtfPriceService } from '../integrations/etf-price.service';
import { overWindow } from './period-param';

/** `build` reaches the performance service only under a category filter, and none of these reads sends one. */
const unusedPerformance = null as never;

/**
 * The bound on the rebuilt history, measured on the case below.
 *
 * One line, 30 units of a fund, entered in June 2026. Yahoo answers `max`, so the
 * price history reaches back to 1 January 2019, when the unit was worth 200 EUR
 * against 550 today. Unbounded, the reconstruction valued today's 30 units at every
 * one of those days: 2 769 points, a first point of 6 000 EUR on a day the reader
 * owned nothing, and a change pill reading +175 % over the whole window against a
 * real gain of 10 % in two months.
 *
 * The two curves are built here from the same rows, against a real PostgreSQL,
 * because the numbers this decision is judged on are the ones a reader sees:
 *
 *   - the migrant's curve, entry date declared on the first day of the history,
 *     which is exactly what the unbounded reconstruction produced for everybody;
 *   - the bounded curve, nothing declared, which begins the day the line was created.
 *
 * Skipped unless `LIVE_DB_URL` is set: it needs a database of its own that it is
 * allowed to fill. From the repository root, with a spare port and a container name
 * of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-bound -e POSTGRES_USER=bd -e POSTGRES_PASSWORD=bd \
 *     -e POSTGRES_DB=bd -p 55471:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://bd:bd@127.0.0.1:55471/bd?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/reconstruction-bound.live.test.ts
 *
 *   docker rm -fv badlen-db-bound
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** Section 23's dataset, to the day. */
const HISTORY_START = new Date('2019-01-01T00:00:00.000Z');
const TODAY = new Date('2026-07-31T00:00:00.000Z');
const ENTERED = new Date('2026-06-01T00:00:00.000Z');
const UNITS = new Decimal('30');
const FIRST_PRICE = new Decimal('200');
const LAST_PRICE = new Decimal('550');
const DAY_MS = 24 * 60 * 60 * 1000;

interface Curve {
  points: number;
  firstDate: string;
  firstNet: string;
  lastNet: string;
  changePct: number | undefined;
}

let prisma: PrismaClient;
let snapshots: SnapshotsService;
let dashboard: DashboardService;
let userId = '';
let holdingId = '';

/** Rebuilds the whole history from scratch and reports what the reader would see. */
async function rebuild(): Promise<Curve> {
  await prisma.netWorthSnapshot.deleteMany({ where: { userId } });
  const reconstruct = (
    snapshots as unknown as { reconstruct: (u: string) => Promise<{ points: number }> }
  ).reconstruct.bind(snapshots);
  const { points } = await reconstruct(userId);
  const built = await dashboard.build(userId, overWindow('all'), null);
  const first = built.series[0]!;
  const last = built.series[built.series.length - 1]!;
  return {
    points,
    firstDate: first.date,
    firstNet: first.net,
    lastNet: last.net,
    changePct: built.change?.pct,
  };
}

describe.skipIf(!LIVE_DB_URL)('the rebuilt history of a line with no dated lot', () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    await prisma.user.deleteMany({ where: { username: 'bound' } });
    const user = await prisma.user.create({
      data: { email: 'bound@example.test', username: 'bound', passwordHash: 'x' },
    });
    userId = user.id;
    const account = await prisma.account.create({
      data: { userId, name: 'PEA', type: 'pea' },
    });
    const asset = await prisma.asset.create({
      data: { userId, kind: 'etf', name: 'Monde', ticker: 'CW8.PA', isin: 'ZZTESTETF018' },
    });
    const holding = await prisma.holding.create({
      data: { accountId: account.id, assetId: asset.id, quantity: UNITS.toFixed(8) },
    });
    holdingId = holding.id;
    // `createdAt` defaults to now, and the case is a line entered in June 2026.
    await prisma.$executeRawUnsafe(
      'UPDATE "Holding" SET "createdAt" = $1 WHERE id = $2',
      ENTERED,
      holdingId,
    );

    // One daily close per calendar day, straight from 200 to 550, which is what the
    // nightly backfill stores for a fund whose history is asked for as `max`.
    const days = Math.round((TODAY.getTime() - HISTORY_START.getTime()) / DAY_MS);
    const step = LAST_PRICE.minus(FIRST_PRICE).div(days);
    const rows = [];
    for (let d = 0; d <= days; d++) {
      rows.push({
        assetId: asset.id,
        date: new Date(HISTORY_START.getTime() + d * DAY_MS),
        price: FIRST_PRICE.plus(step.mul(d)).toFixed(8),
        currency: 'EUR',
      });
    }
    for (let c = 0; c < rows.length; c += 2000) {
      await prisma.priceHistory.createMany({ data: rows.slice(c, c + 2000) });
    }

    const valuation = new ValuationService(prisma as unknown as PrismaService);
    dashboard = new DashboardService(
      valuation,
      prisma as unknown as PrismaService,
      unusedPerformance,
    );
    snapshots = new SnapshotsService(
      prisma as unknown as PrismaService,
      valuation,
      {} as PriceService,
      {} as EtfPriceService,
    );
  }, 600_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('begins the day the line was created, not the day the fund did', async () => {
    await prisma.holding.update({ where: { id: holdingId }, data: { entryDate: null } });
    const bounded = await rebuild();

    // Declaring the entry date on the first day of the price history rebuilds exactly
    // the curve the unbounded reconstruction produced for every reader.
    await prisma.holding.update({ where: { id: holdingId }, data: { entryDate: HISTORY_START } });
    const unbounded = await rebuild();

    process.stdout.write(
      `\nRebuilt history of one line, 30 units entered ${ENTERED.toISOString().slice(0, 10)}:\n` +
        `  unbounded  ${String(unbounded.points).padStart(5)} points  from ${unbounded.firstDate}` +
        `  first ${unbounded.firstNet.padStart(10)}  last ${unbounded.lastNet.padStart(10)}` +
        `  pill ${String(unbounded.changePct).padStart(8)} %\n` +
        `  bounded    ${String(bounded.points).padStart(5)} points  from ${bounded.firstDate}` +
        `  first ${bounded.firstNet.padStart(10)}  last ${bounded.lastNet.padStart(10)}` +
        `  pill ${String(bounded.changePct).padStart(8)} %\n`,
    );

    // What an unbounded walk shows: a portfolio on 1 January 2019, and a rise of the
    // whole price appreciation of the fund since.
    expect(unbounded.firstDate).toBe('2019-01-01');
    // Through `Decimal.toString()`, which is how the dashboard hands the column over.
    expect(new Decimal(unbounded.firstNet)).toEqual(UNITS.mul(FIRST_PRICE));
    expect(unbounded.changePct).toBeGreaterThan(150);

    // What the bound shows: a curve that starts when the line did.
    expect(bounded.firstDate).toBe(ENTERED.toISOString().slice(0, 10));
    expect(bounded.points).toBeLessThan(unbounded.points / 10);
    // The last point is the same figure either way: the bound moves the left end of
    // the curve, never what the portfolio is worth today.
    expect(bounded.lastNet).toBe(unbounded.lastNet);
    // And the pill now measures a real two months instead of seven and a half years.
    expect(bounded.changePct!).toBeLessThan(unbounded.changePct!);
  }, 600_000);
});
