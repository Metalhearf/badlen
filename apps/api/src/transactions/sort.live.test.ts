import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { Decimal } from 'decimal.js';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { TransactionsService, type TransactionPageQuery } from './transactions.service';

/**
 * The list walked page by page in each order, against the comparisons PostgreSQL really
 * makes: the size order merges two reads cut by cursors, which a fake would only agree with.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-sort -e POSTGRES_USER=sort \
 *     -e POSTGRES_PASSWORD=sort -e POSTGRES_DB=sort -p 55486:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://sort:sort@127.0.0.1:55486/sort?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/transactions/sort.live.test.ts
 *
 *   docker rm -fv badlen-db-sort
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

// Sizes that tie on both sides of zero, a zero, and a cent apart, over few days.
const AMOUNTS = ['-50.00', '50.00', '-50.00', '0.00', '-0.01', '1180.00', '-1180.00', '12.30'];

let prisma: PrismaClient;
let transactions: TransactionsService;
let userId = '';

interface Seen {
  id: string;
  date: string;
  amount: string;
}

/** Every row the browser would be shown, page by page, in the order it was shown. */
async function walk(query: TransactionPageQuery, limit: number): Promise<Seen[]> {
  const seen: Seen[] = [];
  let after: string | undefined;
  for (let guard = 0; guard < 200; guard++) {
    const page = await transactions.page(userId, { ...query, limit, after });
    seen.push(...page.rows);
    if (page.rows.length === 0 || seen.length >= page.total) break;
    after = page.rows[page.rows.length - 1]!.id;
  }
  return seen;
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  transactions = new TransactionsService(prisma as unknown as PrismaService);
  const user = await prisma.user.create({
    data: {
      email: `sort-${process.pid}@example.test`,
      passwordHash: 'x',
      username: `s${process.pid}`,
    },
  });
  userId = user.id;
  const account = await prisma.account.create({
    data: { userId, name: 'Compte courant', type: 'checking', currency: 'EUR' },
  });
  // One `createMany`, so every row shares its `createdAt`, as an import writes them.
  await prisma.transaction.createMany({
    data: Array.from({ length: 61 }, (_, i) => ({
      accountId: account.id,
      date: new Date(Date.UTC(2026, 5, 1 + (i % 4))),
      amount: AMOUNTS[i % AMOUNTS.length]!,
      currency: 'EUR',
      label: `Opération ${i}`,
      searchText: `operation ${i}`,
      source: 'manual',
      dedupHash: `sort-${i}`,
    })),
  });
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe.skipIf(!LIVE_DB_URL)('Statement sorting against a real PostgreSQL', () => {
  it.each(['desc', 'asc'] as const)(
    'walks every operation once by size, %s, debit before credit at equal size',
    async (order) => {
      const all = await walk({ sort: 'amount', order }, 61);
      for (const limit of [1, 3, 7]) {
        expect(await walk({ sort: 'amount', order }, limit)).toEqual(all);
      }
      expect(new Set(all.map((r) => r.id)).size).toBe(61);
      const size = (r: Seen) => new Decimal(r.amount).abs();
      for (let i = 1; i < all.length; i++) {
        const [a, b] = [all[i - 1]!, all[i]!];
        const cmp = size(a).cmp(size(b));
        expect(order === 'desc' ? cmp : -cmp).toBeGreaterThanOrEqual(0);
        if (
          cmp === 0 &&
          new Decimal(a.amount).isNegative() !== new Decimal(b.amount).isNegative()
        ) {
          expect(new Decimal(a.amount).isNegative()).toBe(true);
        }
        if (cmp === 0 && a.amount === b.amount) expect(a.date >= b.date).toBe(true);
      }
      expect(all[0]!.amount).toBe(order === 'desc' ? '-1180' : '0');
    },
  );

  it('walks every operation once oldest first', async () => {
    const all = await walk({ sort: 'date', order: 'asc' }, 5);
    expect(all).toHaveLength(61);
    expect(new Set(all.map((r) => r.id)).size).toBe(61);
    expect(all.map((r) => r.date)).toEqual([...all.map((r) => r.date)].sort());
  });

  it('sorts inside the filters rather than around them', async () => {
    const all = await walk({ sort: 'amount', order: 'desc', direction: 'in' }, 4);
    expect(all.length).toBeGreaterThan(0);
    expect(
      all.every((r) => new Decimal(r.amount).isPositive() && !new Decimal(r.amount).isZero()),
    ).toBe(true);
    expect(all[0]!.amount).toBe('1180');
  });
});
