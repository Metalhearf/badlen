import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { transactionSearchText } from '@badlen/shared';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import { CategoriesService } from './categories.service';

/**
 * Deleting a category against a real PostgreSQL: the relation filter that scopes the move
 * to the reader's own operations, and the foreign keys a fake does not have. Run it like
 * `seed-keys.live.test.ts`, or through `pnpm live`.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let db: Db;
let categories: CategoriesService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  db = openDatabase(LIVE_DB_URL);
  categories = new CategoriesService(db);
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  await db.orm.public.User.where((u) => u.id.in(users)).deleteAll();
  await db.close();
});

async function reader() {
  const n = `${process.pid}-${users.length}`;
  const user = await db.orm.public.User.create({
    email: `cd-${n}@example.test`,
    passwordHash: 'x',
    username: `cd${n}`,
  });
  users.push(user.id);
  const cat = (name: string, parentId: string | null = null) =>
    db.orm.public.Category.create({ userId: user.id, name, parentId });
  const food = await cat('Alimentation');
  const shop = await cat('Courses', food.id);
  const home = await cat('Logement');
  const account = await db.orm.public.Account.create({
    userId: user.id,
    name: 'Compte courant',
    type: 'checking',
    currency: 'EUR',
  });
  for (const [i, categoryId] of [food.id, shop.id, home.id].entries()) {
    await db.orm.public.Transaction.create({
      accountId: account.id,
      date: new Date(Date.UTC(2026, 0, 5 + i)),
      amount: toBig('-12.00'),
      label: `OP ${i}`,
      searchText: transactionSearchText(`OP ${i}`),
      dedupHash: `cd-${n}-${i}`,
      categoryId,
    });
  }
  await db.orm.public.CategoryRule.create({
    userId: user.id,
    pattern: 'marche',
    categoryId: shop.id,
  });
  return { userId: user.id, food, shop, home, account };
}

const filedUnder = async (accountId: string) =>
  (
    await db.orm.public.Transaction.where({ accountId })
      .orderBy((t) => t.date.asc())
      .select('categoryId')
      .all()
  ).map((t) => t.categoryId);

describe.skipIf(!LIVE_DB_URL)('deleting a category', () => {
  it('moves the branch to its destination and deletes the branch, in one go', async () => {
    const r = await reader();
    await categories.remove(r.userId, r.food.id, r.home.id);

    expect(await filedUnder(r.account.id)).toEqual([r.home.id, r.home.id, r.home.id]);
    const rule = await db.orm.public.CategoryRule.where({ userId: r.userId }).first();
    expect(rule?.categoryId).toBe(r.home.id);
    const left = await db.orm.public.Category.where({ userId: r.userId }).all();
    expect(left.map((c) => c.name)).toEqual(['Logement']);
  });

  it('leaves the operations unfiled without a destination', async () => {
    const r = await reader();
    await categories.remove(r.userId, r.shop.id);

    expect(await filedUnder(r.account.id)).toEqual([r.food.id, null, r.home.id]);
    expect(await db.orm.public.CategoryRule.where({ userId: r.userId }).all()).toEqual([]);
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
    expect(await db.orm.public.Category.where({ userId: bob.userId }).all()).toHaveLength(3);
  });
});
