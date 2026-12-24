import { describe, expect, it } from 'vitest';
import { TRANSACTIONS_MAX_PAGE_SIZE, TRANSACTIONS_PAGE_SIZE } from '@badlen/shared';
import { NotFoundException } from '@nestjs/common';
import { emptyDatabase } from '../common/test-db';
import { TransactionsService } from './transactions.service';

/**
 * Reading a page of the list.
 *
 * A route that reads 200 rows, takes no parameter for more and answers with a bare array
 * lets the page print the slice's length as though it were the table: 200 shown to a
 * reader holding 5304. What is under test here is the three things that keep that from
 * happening and the one thing that must not change.
 *
 * - `total` counts the whole set, not the slice.
 * - `after` resumes strictly behind the row it names, so walking the pages visits every
 *   operation exactly once. The rows below tie on `createdAt`, because the ties are the
 *   whole difficulty: a `createMany` gives every row it writes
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

async function makeService(rows: Row[]) {
  const { db, seed } = await emptyDatabase();
  const users = [...new Set(rows.map((r) => r.userId))];
  await seed(
    'User',
    users.map((id) => ({ id, email: `${id}@example.test`, username: id, passwordHash: 'x' })),
  );
  const accounts = new Map(rows.map((r) => [r.accountId, r.userId]));
  await seed(
    'Account',
    [...accounts].map(([id, userId]) => ({ id, userId, name: 'Compte courant', type: 'checking' })),
  );
  await seed(
    'Transaction',
    rows.map(({ userId: _owner, ...r }) => ({ ...r, searchText: r.label, dedupHash: r.id })),
  );
  return new TransactionsService(db);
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
    accountId: `${userId}-${i % 3 === 0 ? 'a2' : 'a1'}`,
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
  it('says how many there are, not only how many it serves', async () => {
    const svc = await makeService(dataset(640));

    const page = await svc.page('u1');

    expect(page.rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    expect(page.total).toBe(640);
  });

  it("counts the requested account's subset, not the whole table", async () => {
    const rows = dataset(30);
    const svc = await makeService(rows);

    const page = await svc.page('u1', { accountId: 'u1-a2' });

    expect(page.total).toBe(rows.filter((r) => r.accountId === 'u1-a2').length);
    expect(page.rows.every((r) => r.accountId === 'u1-a2')).toBe(true);
  });

  it("neither counts nor serves another reader's operations", async () => {
    const svc = await makeService([...dataset(5, 'u1'), ...dataset(400, 'u2')]);

    const page = await svc.page('u1');

    expect(page.total).toBe(5);
    expect(page.rows).toHaveLength(5);
  });

  it('visits each operation exactly once while walking the pages', async () => {
    const rows = dataset(640);
    const svc = await makeService(rows);

    const { seen, totals } = await walk(svc, 'u1');

    expect(seen).toHaveLength(640);
    expect(new Set(seen).size).toBe(640);
    expect([...seen].sort()).toEqual(rows.map((r) => r.id).sort());
    // Every page says the same total, which is what lets the browser show one figure.
    expect(new Set(totals).size).toBe(1);
  });

  it('serves the operations newest first', async () => {
    const svc = await makeService(dataset(40));

    const { seen } = await walk(svc, 'u1', 7);
    const dates = (await svc.page('u1', { limit: 40 })).rows.map((r) => r.date);

    expect(seen).toHaveLength(40);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('bounds every answer, even when asked for the whole table', async () => {
    const svc = await makeService(dataset(2000));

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
  it('refuses a cursor it cannot find rather than serving the first page again', async () => {
    const svc = await makeService(dataset(10));

    await expect(svc.page('u1', { after: 'jamais-vu' })).rejects.toThrow(NotFoundException);
  });

  it("refuses a cursor naming another reader's row", async () => {
    const svc = await makeService([...dataset(3, 'u1'), ...dataset(3, 'u2')]);

    await expect(svc.page('u1', { after: 'u2-t0001' })).rejects.toThrow(NotFoundException);
  });
});
