import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { writeFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { accountCategoryOf, TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import type { ConfigService } from '@nestjs/config';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';
import { ValuationService } from '../accounts/valuation.service';
import { AccountPerformanceService } from '../accounts/account-performance.service';
import { DashboardService } from '../accounts/dashboard.service';
import { DemoSeedService } from './demo-seed.service';
import { overWindow } from '../accounts/period-param';

/**
 * What every category page of the demonstration says about its own decomposition, on each
 * of the windows the screen offers.
 *
 * The page draws the category's curve and, under it, one band per account, and it says so
 * in words when the bands miss that curve, naming the worst gap and how many points
 * carry it. That sentence is honest and
 * the image under it is not, and the demonstration is the image the README shows.
 *
 * Measured here rather than on the model, and that is the whole point of the file. The
 * model can be made to add up on paper while the screen still speaks: the bands are
 * recomputed from the balances and the prices by `historyValuer`, the curve is read off
 * the stored points, and the two only meet inside `DashboardService.build`. So the
 * database is one `DemoSeedService` really seeded, the question is asked of
 * `build(..., composition = true)`, and the answer read is the payload's own
 * `stackMismatch`.
 *
 * Every window the screen offers, and not a sample of them: the worst image of all sits
 * on a short window. A window is cheap to ask, and a window nobody asks is where the bad
 * figure waits.
 *
 * What it caught, on 8 September 2026, before the two livrets and the two loans were given
 * a run deep enough and read often enough (`STATED_EVERY_MONTHS` carries the decision):
 *
 *   livret  24h  654.55 EUR on 1/2 points      passif  1m   2 294.24 EUR on 23/32 points
 *   livret  7d   670.85 EUR on 7/8             passif  3m   2 294.24 EUR on 23/93
 *   livret  1m   692.60 EUR on 31/32           passif  ytd  2 294.24 EUR on 23/126
 *   livret  3m   692.60 EUR on 75/93           passif  1y   2 294.24 EUR on 23/129
 *   livret  ytd  1 178.49 EUR on 105/126
 *   livret  1y   1 178.49 EUR on 108/129
 *   livret  all  14 983.48 EUR on 288/309
 *
 * Against a real PostgreSQL, because the seeding writes through Prisma and the two sources
 * this compares are the two real ones. Skipped unless `LIVE_DB_URL` is set: it needs a
 * database of its own that it is allowed to fill. From the repository root, with a spare
 * port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-demo-stack -e POSTGRES_USER=ds -e POSTGRES_PASSWORD=ds \
 *     -e POSTGRES_DB=ds -p 56731:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://ds:ds@127.0.0.1:56731/ds?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/demo/demo-stack-windows.live.test.ts
 *
 *   docker rm -fv badlen-db-demo-stack
 *
 * `MEASURE_OUT=<path>` writes the whole table out, which is what a report is made of.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
let dashboard: DashboardService;
let userId = '';

/** Enough of the two collaborators `DemoSeedService` has besides Prisma. */
function seeder(client: PrismaClient): DemoSeedService {
  const flags = new Map<string, boolean>();
  const settings = {
    getBool: (key: string, fallback: boolean) => Promise.resolve(flags.get(key) ?? fallback),
    setBool: (key: string, value: boolean) => {
      flags.set(key, value);
      return Promise.resolve();
    },
  } as unknown as SettingsService;
  // Held in memory rather than in the settings table, so this file leaves the database it
  // was given exactly as it found it: no demo user and no admin setting behind it.
  const config = {
    get: (key: keyof AppConfig) => (key === 'DEMO_SEED_LOCALE' ? 'fr' : false),
  } as unknown as ConfigService<AppConfig, true>;
  return new DemoSeedService(client as unknown as PrismaService, config, settings);
}

describe.skipIf(!LIVE_DB_URL)('the demonstration, taken apart by account', () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    const stale = await prisma.user.findFirst({ where: { isDemo: true } });
    if (stale) await prisma.user.delete({ where: { id: stale.id } });
    await seeder(prisma).setEnabled(true);
    const demo = await prisma.user.findFirst({ where: { isDemo: true } });
    expect(demo, 'the seeding wrote no demo user').not.toBeNull();
    userId = demo!.id;
    dashboard = new DashboardService(
      new ValuationService(prisma as unknown as PrismaService),
      prisma as unknown as PrismaService,
      new AccountPerformanceService(prisma as unknown as PrismaService),
    );
  }, 1_800_000);

  afterAll(async () => {
    // The suites share one database when they are run the way CI runs them, so the demo
    // account goes back out with this file rather than waiting for the next one to find it.
    if (userId) await prisma?.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma?.$disconnect();
  });

  it('never says its bands miss their curve, on any category, at any window', async () => {
    const valuation = await new ValuationService(prisma as unknown as PrismaService).computeForUser(
      userId,
    );
    const categories = [...new Set(valuation.accounts.map((a) => accountCategoryOf(a)))].sort();
    const rows: string[] = [];
    const speaking: string[] = [];
    let decomposed = 0;
    for (const category of categories) {
      for (const window of TIME_WINDOWS as readonly TimeWindow[]) {
        const built = await dashboard.build(userId, overWindow(window), [category], true);
        const bands = built.stackAccounts?.length ?? 0;
        if (bands > 0) decomposed++;
        const verdict = built.stackMismatch
          ? `PHRASE jusqu'à ${built.stackMismatch.worstEur} EUR sur ${built.stackMismatch.points}/${built.stackMismatch.of} points`
          : bands === 0
            ? 'pas de bascule'
            : 'silencieux';
        if (built.stackMismatch) speaking.push(`${category} ${window}: ${verdict}`);
        rows.push(
          `${category.padEnd(15)} ${window.padEnd(5)} ${String(built.series.length).padStart(4)} pts | ${bands} bandes | ${verdict}`,
        );
      }
    }
    if (process.env.MEASURE_OUT) writeFileSync(process.env.MEASURE_OUT, rows.join('\n') + '\n');
    expect(speaking, speaking.join('\n')).toEqual([]);
    // Not an empty guard. A demonstration whose categories all held one account would draw
    // no band at all and pass the line above without ever asking the question: the four
    // categories that hold two accounts or more, over every window the screen offers, and
    // every one of those answers has to be a decomposition that adds up. Counted from the
    // shared list, so a window added to it is a window this file measures.
    expect(decomposed).toBe(4 * TIME_WINDOWS.length);
  }, 1_800_000);
});
