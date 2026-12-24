import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { transactionSearchText } from '@badlen/shared';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { TransactionsService } from './transactions.service';
import { ListTransactionsQueryDto } from './dto';
import { msg } from '../common/errors';

/**
 * The filters on the transaction list, and the two things they have to keep true.
 *
 * They narrow the set the database counts, never the page the browser holds, so `total`
 * under a filter is how many operations match and the pages still walk the matches. And
 * they combine: asking for a category does not drop the period, and asking for a period
 * does not drop the search.
 *
 * The delicate one is the category, because the taxonomy has two levels. An operation is
 * filed under a leaf, never under its parent as well, so a parent filter reading only its
 * own id would answer "one operation" to a reader whose housing costs are hundreds of
 * lines under `Eau`, `Énergie` and `Assurance habitation`. The parent brings its children;
 * that is asserted here and said out loud on screen.
 */

const USER = 'user-1';
const OTHER = 'user-2';

/**
 * A small statement with everything a filter can bite on: two accounts, a two-level
 * taxonomy, both signs, three months, and rows left uncategorized on purpose.
 */
async function world(): Promise<TestDatabase> {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' },
    { id: OTHER, email: 'b@example.test', username: 'b', passwordHash: 'x' },
  ]);
  await db.seed('Account', [
    { id: 'acc', userId: USER, name: 'Compte courant', type: 'checking', currency: 'EUR' },
    { id: 'livret', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
  ]);
  await db.seed('Category', [
    { id: 'c-home', userId: USER, name: 'Logement', parentId: null },
    { id: 'c-water', userId: USER, name: 'Eau', parentId: 'c-home' },
    { id: 'c-power', userId: USER, name: 'Énergie', parentId: 'c-home' },
    { id: 'c-food', userId: USER, name: 'Alimentation', parentId: null },
    // Somebody else's tree, which no filter of this reader may reach into.
    { id: 'c-foreign', userId: OTHER, name: 'Logement', parentId: null },
  ]);

  const tx = (
    id: string,
    date: string,
    amount: string,
    categoryId: string | null,
    accountId = 'acc',
    label = `Opération ${id}`,
  ) => ({
    id,
    accountId,
    date: new Date(`${date}T00:00:00.000Z`),
    createdAt: new Date('2026-08-01T10:00:00.000Z'),
    amount,
    currency: 'EUR',
    label,
    type: null,
    fee: null,
    tax: null,
    categoryId,
    note: null,
    // What a persisted row really carries: the searchable text already folded, by the same
    // function every write path in the product calls. A fixture that left it out would seed
    // rows the search cannot see, and would prove nothing about the search.
    searchText: transactionSearchText(label),
    dedupHash: id,
  });

  await db.seed('Transaction', [
    tx('t1', '2026-06-03', '-42.00', 'c-water', 'acc', 'Veolia facture'),
    tx('t2', '2026-06-17', '-88.00', 'c-power', 'acc', 'EDF prélèvement'),
    tx('t3', '2026-07-01', '-1200.00', 'c-home', 'acc', 'Loyer juillet'),
    tx('t4', '2026-07-05', '-31.40', 'c-food', 'acc', 'Marché couvert'),
    tx('t5', '2026-07-12', '2400.00', null, 'acc', 'Salaire juillet'),
    tx('t6', '2026-07-20', '-15.00', null, 'acc', 'Boulangerie'),
    tx('t7', '2026-08-02', '120.00', null, 'livret', 'Intérêts Livret A'),
    tx('t8', '2026-08-03', '0.00', null, 'acc', 'Régularisation à zéro'),
  ]);
  return db;
}

function service(db: TestDatabase) {
  return new TransactionsService(db.db);
}

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe('the category filter', () => {
  /**
   * The decision the two-level taxonomy forces. `Logement` carries one operation of its
   * own and two under its children; a filter answering "1" here would hide the very thing
   * it was opened to show.
   */
  it('on a parent, brings back what is filed under its children too', async () => {
    const page = await service(await world()).page(USER, { categoryId: 'c-home' });

    expect(ids(page.rows)).toEqual(['t1', 't2', 't3']);
    expect(page.total).toBe(3);
  });

  it('on a child, brings back that child alone', async () => {
    const page = await service(await world()).page(USER, { categoryId: 'c-water' });

    expect(ids(page.rows)).toEqual(['t1']);
    expect(page.total).toBe(1);
  });

  /**
   * Refused, and not answered with an empty list: an empty list says "you own no such
   * operation", which is a statement about the reader's money rather than about a question
   * that named a category belonging to somebody else.
   */
  it("refuses another reader's category rather than answering zero", async () => {
    await expect(service(await world()).page(USER, { categoryId: 'c-foreign' })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service(await world()).page(USER, { categoryId: 'jamais-vu' })).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('the uncategorized filter', () => {
  it('brings back exactly the ones nothing files', async () => {
    const page = await service(await world()).page(USER, { uncategorized: true });

    expect(ids(page.rows)).toEqual(['t5', 't6', 't7', 't8']);
    expect(page.total).toBe(4);
  });

  it('refuses to be asked for alongside a category', async () => {
    await expect(
      service(await world()).page(USER, { uncategorized: true, categoryId: 'c-home' }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('the period filter', () => {
  it('takes both its bounds inclusive', async () => {
    const page = await service(await world()).page(USER, { from: '2026-07-01', to: '2026-07-20' });

    expect(ids(page.rows)).toEqual(['t3', 't4', 't5', 't6']);
    expect(page.total).toBe(4);
  });

  it('accepts one bound, and leaves the other open', async () => {
    const svc = service(await world());

    expect(ids((await svc.page(USER, { from: '2026-08-01' })).rows)).toEqual(['t7', 't8']);
    expect(ids((await svc.page(USER, { to: '2026-06-30' })).rows)).toEqual(['t1', 't2']);
  });

  it('refuses a period whose end precedes its start', async () => {
    await expect(
      service(await world()).page(USER, { from: '2026-08-01', to: '2026-07-01' }),
    ).rejects.toThrow(BadRequestException);
  });

  // `2026-13-45` has the shape, and reached Prisma as an Invalid Date: a 500 that logged the search.
  it('refuses a day the calendar does not have, and takes one past tomorrow', async () => {
    const refused = async (query: Record<string, string>) =>
      (await validate(plainToInstance(ListTransactionsQueryDto, query))).flatMap((e) =>
        Object.values(e.constraints ?? {}),
      );

    expect(await refused({ from: '2026-13-45' })).toEqual([msg('date.notADay')]);
    expect(await refused({ to: '2026-02-30' })).toEqual([msg('date.notADay')]);
    expect(await refused({ to: '26-02-01' })).toEqual([msg('period.toFormat')]);
    expect(await refused({ from: '2026-02-28', to: '2099-12-31' })).toEqual([]);
  });
});

describe('the direction filter', () => {
  it('separates money in from money out on the sign of the amount', async () => {
    const svc = service(await world());

    expect(ids((await svc.page(USER, { direction: 'in' })).rows)).toEqual(['t5', 't7']);
    expect(ids((await svc.page(USER, { direction: 'out' })).rows)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't6',
    ]);
  });

  /** A movement of exactly zero is neither, and is claimed by neither. */
  it('files an operation of zero under neither', async () => {
    const svc = service(await world());

    const inn = await svc.page(USER, { direction: 'in' });
    const out = await svc.page(USER, { direction: 'out' });

    expect([...ids(inn.rows), ...ids(out.rows)]).not.toContain('t8');
  });
});

describe('the spending filter', () => {
  it('takes a slice of the ring whole, children included, and the outflows only', async () => {
    const svc = service(await world());

    expect(ids((await svc.page(USER, { spending: 'c-home' })).rows)).toEqual(['t1', 't2', 't3']);
    expect(ids((await svc.page(USER, { spending: 'none' })).rows)).toEqual(['t6']);
    expect(ids((await svc.page(USER, { spending: 'c-food,none' })).rows)).toEqual(['t4', 't6']);
  });

  it('leaves out both legs of a transfer between two of the reader’s accounts', async () => {
    const db = await world();
    await db.seed('Transaction', [
      {
        id: 'out',
        accountId: 'acc',
        date: new Date('2026-07-20T00:00:00.000Z'),
        amount: '-500.00',
        label: 'VIR Livret A',
        categoryId: null,
        searchText: transactionSearchText('VIR Livret A'),
        dedupHash: 'out',
      },
      {
        id: 'in',
        accountId: 'livret',
        date: new Date('2026-07-20T00:00:00.000Z'),
        amount: '500.00',
        label: 'VIR depuis courant',
        categoryId: null,
        searchText: transactionSearchText('VIR depuis courant'),
        dedupHash: 'in',
      },
    ]);

    expect(ids((await service(db).page(USER, { spending: 'none' })).rows)).toEqual(['t6']);
  });

  it('keeps to the period, on the same days the list reads', async () => {
    const page = await service(await world()).page(USER, {
      spending: 'c-home',
      from: '2026-06-17',
      to: '2026-07-01',
    });

    expect(ids(page.rows)).toEqual(['t2', 't3']);
  });
});

describe('the filters combined', () => {
  it('add to each other rather than replacing each other', async () => {
    const page = await service(await world()).page(USER, {
      categoryId: 'c-home',
      from: '2026-06-01',
      to: '2026-06-30',
      direction: 'out',
    });

    expect(ids(page.rows)).toEqual(['t1', 't2']);
    expect(page.total).toBe(2);
  });

  it('keep the free-text search alongside the rest', async () => {
    const page = await service(await world()).page(USER, { q: 'facture', categoryId: 'c-home' });

    expect(ids(page.rows)).toEqual(['t1']);
    expect(page.total).toBe(1);
  });

  it('keep the requested account alongside the rest', async () => {
    const page = await service(await world()).page(USER, { accountId: 'livret', direction: 'in' });

    expect(ids(page.rows)).toEqual(['t7']);
    expect(page.total).toBe(1);
  });

  /**
   * A combination nothing matches answers zero, and zero is a real answer here: the
   * question was well formed and the reader owns nothing like it. That is the case the
   * screen has to tell apart from an account with no operations at all.
   */
  it('answer zero without complaining when the combination finds nothing', async () => {
    const page = await service(await world()).page(USER, {
      categoryId: 'c-food',
      direction: 'in',
    });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });
});
