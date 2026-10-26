import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { Decimal } from 'decimal.js';
import { TRANSACTIONS_MAX_PAGE_SIZE, windowStart, type TimeWindow } from '@badlen/shared';
import type { ConfigService } from '@nestjs/config';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SettingsService } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';
import { DemoSeedService } from '../demo/demo-seed.service';
import { CategoriesService } from '../categories/categories.service';
import { TransactionsService } from './transactions.service';

/**
 * Every slice of the dashboard's spending ring, opened on the operations list the way the
 * card links it, adds up to the figure the slice showed, on the seeded demonstration.
 *
 * Skipped unless `LIVE_DB_URL` is set, on a database of its own. From the repository root,
 * with a spare port and a container name of your own:
 *
 *   docker run -d --name badlen-db-spending-link -e POSTGRES_USER=sl -e POSTGRES_PASSWORD=sl \
 *     -e POSTGRES_DB=sl -p 56732:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://sl:sl@127.0.0.1:56732/sl?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/transactions/spending-link.live.test.ts
 *
 *   docker rm -fv badlen-db-spending-link
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const DAY = 86_400_000;

let prisma: PrismaClient;
let userId = '';

function seeder(client: PrismaClient): DemoSeedService {
  const flags = new Map<string, boolean>();
  const settings = {
    getBool: (key: string, fallback: boolean) => Promise.resolve(flags.get(key) ?? fallback),
    setBool: (key: string, value: boolean) => {
      flags.set(key, value);
      return Promise.resolve();
    },
  } as unknown as SettingsService;
  const config = {
    get: (key: keyof AppConfig) => (key === 'DEMO_SEED_LOCALE' ? 'fr' : false),
  } as unknown as ConfigService<AppConfig, true>;
  return new DemoSeedService(client as unknown as PrismaService, config, settings);
}

describe.skipIf(!LIVE_DB_URL)('a spending slice, opened on its operations', () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
    const stale = await prisma.user.findFirst({ where: { isDemo: true } });
    if (stale) await prisma.user.delete({ where: { id: stale.id } });
    await seeder(prisma).setEnabled(true);
    userId = (await prisma.user.findFirstOrThrow({ where: { isDemo: true } })).id;
  }, 1_800_000);

  afterAll(async () => {
    if (userId) await prisma?.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma?.$disconnect();
  });

  it.each<TimeWindow>(['1m', '1y', 'all'])(
    'adds up to the figure on the card, over %s',
    async (w) => {
      const db = prisma as unknown as PrismaService;
      const now = new Date();
      const start = windowStart(now, w);
      const card = await new CategoriesService(db).summary(userId, start?.toISOString());
      expect(card.length, 'the demonstration spends something').toBeGreaterThan(0);
      // The card's own link: the first whole day from the ring's instant.
      const from = start
        ? new Date(Math.ceil(start.getTime() / DAY) * DAY).toISOString().slice(0, 10)
        : undefined;
      const transactions = new TransactionsService(db);

      const listed = async (spending: string) => {
        let sum = new Decimal(0);
        let after: string | undefined;
        for (;;) {
          const page = await transactions.page(userId, {
            spending,
            from,
            limit: TRANSACTIONS_MAX_PAGE_SIZE,
            after,
          });
          for (const r of page.rows) sum = sum.plus(new Decimal(r.amount).abs());
          if (page.rows.length < TRANSACTIONS_MAX_PAGE_SIZE) return sum.toFixed(2);
          after = page.rows[page.rows.length - 1]!.id;
        }
      };

      for (const row of card) {
        expect(await listed(row.categoryId ?? 'none'), row.name).toBe(row.total);
      }
      // Every slice at once, which is what "Autres" asks for when it folds the tail.
      const whole = card.reduce((s, r) => s.plus(r.total), new Decimal(0)).toFixed(2);
      expect(await listed(card.map((r) => r.categoryId ?? 'none').join(','))).toBe(whole);
    },
  );
});
