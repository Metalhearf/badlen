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
 * Every category page of the demonstration, on every window the screen offers, must not
 * say its account bands miss its curve: the demonstration is the image the README shows.
 *
 * Measured on a really seeded database through `DashboardService.build(..., true)` and its
 * `stackMismatch`, not on the model: the bands come from `historyValuer`, the curve from
 * the stored points, and the two only meet there. Every window, since the worst image sat
 * on a short one.
 *
 * Skipped unless `LIVE_DB_URL` is set, on a database of its own. From the repository root,
 * with a spare port and a container name of your own:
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
  // In memory, so the database is left with no admin setting behind.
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
    // CI runs the suites on one shared database.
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
    // A demonstration whose categories each held one account would pass above without
    // asking anything: four categories hold two or more, on every window.
    expect(decomposed).toBe(4 * TIME_WINDOWS.length);
  }, 1_800_000);
});
