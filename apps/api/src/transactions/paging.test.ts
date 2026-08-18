import { describe, expect, it } from 'vitest';
import { TRANSACTIONS_MAX_PAGE_SIZE, TRANSACTIONS_PAGE_SIZE } from '@badlen/shared';
import { NotFoundException } from '@nestjs/common';
import { TransactionsService } from './transactions.service';

/**
 * Reading a page of the list, against a fake that orders and filters the way PostgreSQL
 * would.
 *
 * A route that reads 200 rows, takes no parameter for more and answers with a bare array
 * lets the page print the slice's length as though it were the table: 200 shown to a
 * reader holding 5304. What is under test here is the three things that keep that from
 * happening and the one thing that must not change.
 *
 * - `total` counts the whole set, not the slice.
 * - `after` resumes strictly behind the row it names, so walking the pages visits every
 *   operation exactly once. The fake below repeats the real ordering, ties included,
 *   because the ties are the whole difficulty: a `createMany` gives every row it writes
 *   the same `createdAt`, and an order that stops at `(date, createdAt)` leaves the tied
 *   rows in whatever sequence the database feels like, which is how a walk shows one line
 *   twice and never shows another.
 * - The limit still bounds every answer.
 */

interface Row {
  id: string;
  date: Date;
  createdAt: Date;
  amount: string;
  currency: string;
  label: string;
  type: string | null;
  fee: string | null;
  tax: string | null;
  categoryId: string | null;
  accountId: string;
  userId: string;
}

/** The `where` shapes `page` builds, and nothing else. */
interface Where {
  account?: { userId: string };
  accountId?: string;
  AND?: Where[];
  OR?: Where[];
  date?: Date | { lt: Date };
  createdAt?: Date | { lt: Date };
  id?: string | { lt: string };
}

function matches(row: Row, where: Where): boolean {
  if (where.AND) return where.AND.every((w) => matches(row, w));
  if (where.OR) return where.OR.some((w) => matches(row, w));
  if (where.account && row.userId !== where.account.userId) return false;
  if (where.accountId && row.accountId !== where.accountId) return false;
  if (where.date instanceof Date) {
    if (row.date.getTime() !== where.date.getTime()) return false;
  } else if (where.date && row.date.getTime() >= where.date.lt.getTime()) return false;
  if (where.createdAt instanceof Date) {
    if (row.createdAt.getTime() !== where.createdAt.getTime()) return false;
  } else if (where.createdAt && row.createdAt.getTime() >= where.createdAt.lt.getTime()) {
    return false;
  }
  if (typeof where.id === 'string') {
    if (row.id !== where.id) return false;
  } else if (where.id && row.id >= where.id.lt) return false;
  return true;
}

/** `date desc, createdAt desc, id desc`, which is the order the service asks for. */
const newestFirst = (a: Row, b: Row) =>
  b.date.getTime() - a.date.getTime() ||
  b.createdAt.getTime() - a.createdAt.getTime() ||
  (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

function makeService(rows: Row[]) {
  const hydrate = (r: Row) => ({
    ...r,
    category: null,
    account: { id: r.accountId, name: 'Compte courant' },
  });
  const prisma = {
    transaction: {
      findMany: async ({ where, take }: { where: Where; take: number }) =>
        rows
          .filter((r) => matches(r, where))
          .sort(newestFirst)
          .slice(0, take)
          .map(hydrate),
      findFirst: async ({ where }: { where: Where }) =>
        rows.filter((r) => matches(r, where)).sort(newestFirst)[0] ?? null,
      count: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length,
    },
  };
  return new TransactionsService(prisma as never);
}

/**
 * `n` operations for one reader, on two accounts, over a handful of days, all sharing one
 * `createdAt`: this is the shape a `createMany` writes, and the shape the ordering has to
 * survive.
 */
function dataset(n: number, userId = 'u1'): Row[] {
  const bornTogether = new Date('2026-08-01T10:00:00.000Z');
  return Array.from({ length: n }, (_, i) => ({
    id: `${userId}-t${String(i).padStart(4, '0')}`,
    date: new Date(Date.UTC(2026, 6, 1 + (i % 12))),
    createdAt: bornTogether,
    amount: '-12.00',
    currency: 'EUR',
    label: `Opération ${i}`,
    type: null,
    fee: null,
    tax: null,
    categoryId: null,
    accountId: i % 3 === 0 ? 'a2' : 'a1',
    userId,
  }));
}

/** Walks the pages the way the browser does and returns every id it was shown. */
async function walk(svc: TransactionsService, userId: string, limit?: number) {
  const seen: string[] = [];
  let after: string | undefined;
  const totals: number[] = [];
  for (let guard = 0; guard < 100; guard++) {
    const page = await svc.page(userId, { limit, after });
    totals.push(page.total);
    seen.push(...page.rows.map((r) => r.id));
    if (page.rows.length === 0 || seen.length >= page.total) break;
    after = page.rows[page.rows.length - 1]!.id;
  }
  return { seen, totals };
}

describe('TransactionsService.page', () => {
  it('dit combien il y en a, pas seulement combien il en renvoie', async () => {
    const svc = makeService(dataset(640));

    const page = await svc.page('u1');

    expect(page.rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    expect(page.total).toBe(640);
  });

  it('compte le sous-ensemble du compte demande, pas la table entiere', async () => {
    const rows = dataset(30);
    const svc = makeService(rows);

    const page = await svc.page('u1', { accountId: 'a2' });

    expect(page.total).toBe(rows.filter((r) => r.accountId === 'a2').length);
    expect(page.rows.every((r) => r.accountId === 'a2')).toBe(true);
  });

  it("ne compte ni ne renvoie les operations d'un autre lecteur", async () => {
    const svc = makeService([...dataset(5, 'u1'), ...dataset(400, 'u2')]);

    const page = await svc.page('u1');

    expect(page.total).toBe(5);
    expect(page.rows).toHaveLength(5);
  });

  it('visite chaque operation une fois et une seule en descendant les pages', async () => {
    const rows = dataset(640);
    const svc = makeService(rows);

    const { seen, totals } = await walk(svc, 'u1');

    expect(seen).toHaveLength(640);
    expect(new Set(seen).size).toBe(640);
    expect([...seen].sort()).toEqual(rows.map((r) => r.id).sort());
    // Every page says the same total, which is what lets the browser show one figure.
    expect(new Set(totals).size).toBe(1);
  });

  it('rend les operations de la plus recente a la plus ancienne', async () => {
    const svc = makeService(dataset(40));

    const { seen } = await walk(svc, 'u1', 7);
    const dates = (await svc.page('u1', { limit: 40 })).rows.map((r) => r.date);

    expect(seen).toHaveLength(40);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('borne chaque reponse, meme quand on lui demande la table entiere', async () => {
    const svc = makeService(dataset(2000));

    expect((await svc.page('u1', { limit: TRANSACTIONS_MAX_PAGE_SIZE * 5 })).rows).toHaveLength(
      TRANSACTIONS_MAX_PAGE_SIZE,
    );
    expect((await svc.page('u1', { limit: 0 })).rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    expect((await svc.page('u1', { limit: -3 })).rows).toHaveLength(1);
  });

  /**
   * Ignoring an unknown cursor would return the first page again, and a browser appending
   * pages turns that into every row shown twice. A refusal is the honest answer.
   */
  it('refuse un curseur introuvable plutot que de renvoyer la premiere page', async () => {
    const svc = makeService(dataset(10));

    await expect(svc.page('u1', { after: 'jamais-vu' })).rejects.toThrow(NotFoundException);
  });

  it("refuse un curseur qui nomme la ligne d'un autre lecteur", async () => {
    const svc = makeService([...dataset(3, 'u1'), ...dataset(3, 'u2')]);

    await expect(svc.page('u1', { after: 'u2-t0001' })).rejects.toThrow(NotFoundException);
  });
});
