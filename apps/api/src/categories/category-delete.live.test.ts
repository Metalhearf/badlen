import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { CategoriesService } from './categories.service';

/**
 * Deleting a category against a real PostgreSQL: the relation filter that scopes the move
 * to the reader's own operations, and the foreign keys a fake does not have. Run it like
 * `seed-keys.live.test.ts`, or through `pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
let categories: CategoriesService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  categories = new CategoriesService(prisma as unknown as PrismaService);
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  for (const id of users) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function reader() {
  const n = `${process.pid}-${users.length}`;
  const user = await prisma.user.create({
    data: { email: `cd-${n}@example.test`, passwordHash: 'x', username: `cd${n}` },
  });
  users.push(user.id);
  const cat = (name: string, parentId: string | null = null) =>
    prisma.category.create({ data: { userId: user.id, name, parentId } });
  const food = await cat('Alimentation');
  const shop = await cat('Courses', food.id);
  const home = await cat('Logement');
  const account = await prisma.account.create({
    data: { userId: user.id, name: 'Compte courant', type: 'checking', currency: 'EUR' },
  });
  for (const [i, categoryId] of [food.id, shop.id, home.id].entries()) {
    await prisma.transaction.create({
      data: {
        accountId: account.id,
        date: new Date(Date.UTC(2026, 0, 5 + i)),
        amount: '-12.00',
        label: `OP ${i}`,
        searchText: transactionSearchText(`OP ${i}`),
        dedupHash: `cd-${n}-${i}`,
        categoryId,
      },
    });
  }
  await prisma.categoryRule.create({
    data: { userId: user.id, pattern: 'marche', categoryId: shop.id },
  });
  return { userId: user.id, food, shop, home, account };
}

const filedUnder = async (accountId: string) =>
  (
    await prisma.transaction.findMany({
      where: { accountId },
      orderBy: { date: 'asc' },
      select: { categoryId: true },
    })
  ).map((t) => t.categoryId);

describe.skipIf(!LIVE_DB_URL)('deleting a category', () => {
  it('moves the branch to its destination and deletes the branch, in one go', async () => {
    const r = await reader();
    await categories.remove(r.userId, r.food.id, r.home.id);

    expect(await filedUnder(r.account.id)).toEqual([r.home.id, r.home.id, r.home.id]);
    const rule = await prisma.categoryRule.findFirstOrThrow({ where: { userId: r.userId } });
    expect(rule.categoryId).toBe(r.home.id);
    const left = await prisma.category.findMany({ where: { userId: r.userId } });
    expect(left.map((c) => c.name)).toEqual(['Logement']);
  });

  it('leaves the operations unfiled without a destination', async () => {
    const r = await reader();
    await categories.remove(r.userId, r.shop.id);

    expect(await filedUnder(r.account.id)).toEqual([r.food.id, null, r.home.id]);
    expect(await prisma.categoryRule.count({ where: { userId: r.userId } })).toBe(0);
  });

  it("never touches another reader's operations", async () => {
    const alice = await reader();
    const bob = await reader();
    await expect(categories.remove(bob.userId, alice.food.id)).rejects.toThrow();
    await expect(categories.remove(bob.userId, bob.food.id, alice.home.id)).rejects.toThrow();
    expect(await filedUnder(alice.account.id)).toEqual([
      alice.food.id,
      alice.shop.id,
      alice.home.id,
    ]);
    expect(await prisma.category.count({ where: { userId: bob.userId } })).toBe(3);
  });
});
