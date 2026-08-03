import { describe, expect, it } from 'vitest';
import { TRANSACTIONS_PAGE_SIZE } from '@badlen/shared';
import { FakePrisma } from '../common/fake-prisma';
import { TransactionsService } from './transactions.service';

/**
 * Searching the operations, and the one property that makes it a search rather than a
 * filter: it looks at every operation the reader owns, not at the ones already read.
 *
 * The list is paged. A reader holding 5304 operations has 200 of them in the browser, and
 * a term matched against those 200 answers "no such payment" about an operation sitting at
 * row 3000. That is a worse failure than the truncated count this page was just repaired
 * for, because a list makes no promise and a search makes one: it says it looked. So the
 * term is applied where the count is, in the database, and the two things that proves are
 * held below — the match is found beyond the first page, and `total` is how many
 * operations match rather than how many came back.
 */

const USER = 'user-1';
const OTHER = 'user-2';

/**
 * A reader with more operations than one page carries, and one of them, far older than the
 * page boundary, carrying a word no other row does.
 *
 * `needleAt` is deliberately past `TRANSACTIONS_PAGE_SIZE`: it is the row a browser
 * filtering its own array could never find.
 */
function world(count = TRANSACTIONS_PAGE_SIZE * 3, needleAt = TRANSACTIONS_PAGE_SIZE * 2 + 47) {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER }, { id: OTHER }]);
  db.seed('account', [
    { id: 'acc', userId: USER, name: 'Compte courant', currency: 'EUR' },
    { id: 'acc-2', userId: USER, name: 'Livret A', currency: 'EUR' },
    { id: 'foreign', userId: OTHER, name: 'Compte voisin', currency: 'EUR' },
  ]);
  // One instant for the whole batch, which is what a `createMany` writes and what the
  // ordering has to survive.
  const bornTogether = new Date('2026-08-01T10:00:00.000Z');
  db.seed(
    'transaction',
    Array.from({ length: count }, (_, i) => ({
      id: `t${String(i).padStart(4, '0')}`,
      accountId: i % 5 === 0 ? 'acc-2' : 'acc',
      // Descending days, so the higher the index the older the row and the deeper into the
      // pages it sits.
      date: new Date(Date.UTC(2026, 7, 1) - i * 86_400_000),
      createdAt: bornTogether,
      amount: i % 4 === 0 ? '150.00' : '-12.00',
      currency: 'EUR',
      label: i === needleAt ? 'Plombier Duchemin' : `Opération ${i}`,
      type: null,
      fee: null,
      tax: null,
      categoryId: null,
      note: null,
    })),
  );
  return db;
}

function service(db: FakePrisma) {
  return new TransactionsService(db.client());
}

/** Every id a search returns, walked page by page the way the browser walks it. */
async function walk(svc: TransactionsService, q: string) {
  const seen: string[] = [];
  let after: string | undefined;
  let total = 0;
  for (let guard = 0; guard < 100; guard++) {
    const page = await svc.page(USER, { q, after });
    total = page.total;
    seen.push(...page.rows.map((r) => r.id));
    if (page.rows.length === 0 || seen.length >= page.total) break;
    after = page.rows[page.rows.length - 1]!.id;
  }
  return { seen, total };
}

describe('la recherche sur les operations', () => {
  /**
   * The proof the whole design rests on. The matching operation is the 448th of 600, so it
   * is not in the first page and would not be in the fifth either; a search run over what
   * the browser holds returns nothing here.
   */
  it('trouve une operation ancienne que la page n a jamais chargee', async () => {
    const db = world();

    const page = await service(db).page(USER, { q: 'Plombier' });

    expect(page.rows.map((r) => r.label)).toEqual(['Plombier Duchemin']);
    expect(page.total).toBe(1);
    // And it arrived on the first page of the search, without paging down to it.
    expect(page.rows).toHaveLength(1);
  });

  it('compte les operations qui correspondent, pas celles qui sont chargees', async () => {
    const db = world();

    const page = await service(db).page(USER, { q: 'Opération' });

    // Every row but the plumber, which is three pages worth and not one.
    expect(page.total).toBe(TRANSACTIONS_PAGE_SIZE * 3 - 1);
    expect(page.rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    expect(page.rows.every((r) => r.label.startsWith('Opération'))).toBe(true);
  });

  it('continue de paginer a l interieur d une recherche, sans repeter ni sauter de ligne', async () => {
    const db = world();

    const { seen, total } = await walk(service(db), 'Opération');

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  /**
   * The note is the one column on the row a person wrote themselves, and they wrote it in
   * order to find the operation again. A search reading only the bank's label would miss
   * exactly what the field exists for.
   */
  it('lit la note du lecteur autant que le libelle de la banque', async () => {
    const db = world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Remboursement Camille, facture 2026-114' });

    const byNote = await svc.page(USER, { q: 'facture 2026-114' });

    expect(byNote.total).toBe(1);
    expect(byNote.rows[0]!.id).toBe('t0300');
  });

  it('ignore la casse', async () => {
    const db = world();

    expect((await service(db).page(USER, { q: 'PLOMBIER' })).total).toBe(1);
    expect((await service(db).page(USER, { q: 'plombier duchemin' })).total).toBe(1);
  });

  it('ne trouve rien plutot que tout quand le terme ne correspond a aucune operation', async () => {
    const db = world();

    const page = await service(db).page(USER, { q: 'notaire' });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  /**
   * A blank box is not a search for blankness. Trimmed to nothing, the term is dropped and
   * the reader gets their list back rather than every row that contains a space.
   */
  it('rend la liste entiere quand le terme est vide ou blanc', async () => {
    const db = world();

    expect((await service(db).page(USER, { q: '   ' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: '' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
  });

  it('ne cherche que chez le lecteur qui demande', async () => {
    const db = world();
    db.seed('transaction', [
      {
        id: 'foreign-1',
        accountId: 'foreign',
        date: new Date('2026-07-14'),
        createdAt: new Date('2026-07-14'),
        amount: '-90.00',
        currency: 'EUR',
        label: 'Plombier Duchemin',
        type: null,
        fee: null,
        tax: null,
        categoryId: null,
        note: null,
      },
    ]);

    const page = await service(db).page(USER, { q: 'Plombier' });

    expect(page.total).toBe(1);
    expect(page.rows[0]!.id).toBe('t0447');
  });

  it('se combine avec le compte plutot que de le remplacer', async () => {
    const db = world();
    const svc = service(db);

    const everywhere = await svc.page(USER, { q: 'Opération 1' });
    const onOneAccount = await svc.page(USER, { q: 'Opération 1', accountId: 'acc-2' });

    expect(onOneAccount.total).toBeLessThan(everywhere.total);
    expect(onOneAccount.total).toBeGreaterThan(0);
    expect(onOneAccount.rows.every((r) => r.accountId === 'acc-2')).toBe(true);
    expect(onOneAccount.rows.every((r) => r.label.startsWith('Opération 1'))).toBe(true);
  });
});
