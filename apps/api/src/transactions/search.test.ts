import { describe, expect, it } from 'vitest';
import { TRANSACTIONS_PAGE_SIZE, transactionSearchText } from '@badlen/shared';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { TransactionsService } from './transactions.service';

/**
 * Searching the operations, and the one property that makes it a search rather than a
 * filter: it looks at every operation the reader owns, not at the ones already read.
 *
 * The list is paged. A reader holding 5304 operations has 200 of them in the browser, and
 * a term matched against those 200 answers "no such payment" about an operation sitting at
 * row 3000. That is a worse failure than the truncated count this page was just repaired
 * for, because a list makes no promise and a search makes one: it says it looked. So the
 * term is applied where the count is, in the database. The two things that proves are
 * held below: the match is found beyond the first page, and `total` is how many
 * operations match rather than how many came back.
 *
 * The second promise is that it looked at the words a reader actually types. Bank labels on
 * a French statement are full of accents and nobody puts them in a search box, so `cinema`
 * has to find `Cinéma`. That is asserted here through `page`, never on the fold in
 * isolation: a passing `fold('Café') === 'cafe'` says nothing about whether the query and
 * the stored column meet. So the fixtures below fold their rows exactly as the write paths
 * do, by calling the same function, and every accent case goes in through a search term.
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
async function world(
  count = TRANSACTIONS_PAGE_SIZE * 3,
  needleAt = TRANSACTIONS_PAGE_SIZE * 2 + 47,
): Promise<TestDatabase> {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' },
    { id: OTHER, email: 'b@example.test', username: 'b', passwordHash: 'x' },
  ]);
  await db.seed('Account', [
    { id: 'acc', userId: USER, name: 'Compte courant', type: 'checking', currency: 'EUR' },
    { id: 'acc-2', userId: USER, name: 'Livret A', type: 'savings', currency: 'EUR' },
    { id: 'foreign', userId: OTHER, name: 'Compte voisin', type: 'checking', currency: 'EUR' },
  ]);
  // One instant for the whole batch, which is what a `createMany` writes and what the
  // ordering has to survive.
  const bornTogether = new Date('2026-08-01T10:00:00.000Z');
  await db.seed(
    'Transaction',
    Array.from({ length: count }, (_, i) => {
      const label = i === needleAt ? 'Plombier Duchemin' : `Opération ${i}`;
      const id = `t${String(i).padStart(4, '0')}`;
      return {
        id,
        accountId: i % 5 === 0 ? 'acc-2' : 'acc',
        // Descending days, so the higher the index the older the row and the deeper into
        // the pages it sits.
        date: new Date(Date.UTC(2026, 7, 1) - i * 86_400_000),
        createdAt: bornTogether,
        amount: i % 4 === 0 ? '150.00' : '-12.00',
        currency: 'EUR',
        label,
        type: null,
        fee: null,
        tax: null,
        categoryId: null,
        note: null,
        searchText: transactionSearchText(label),
        dedupHash: id,
      };
    }),
  );
  return db;
}

/** One more operation on the reader's own account, folded the way a real write folds it. */
async function add(db: TestDatabase, id: string, label: string, note: string | null = null) {
  await db.seed('Transaction', [
    {
      id,
      accountId: 'acc',
      date: new Date('2026-07-15T00:00:00.000Z'),
      createdAt: new Date('2026-08-01T10:00:00.000Z'),
      amount: '-19.90',
      currency: 'EUR',
      label,
      type: null,
      fee: null,
      tax: null,
      categoryId: null,
      note,
      searchText: transactionSearchText(label, note),
      dedupHash: id,
    },
  ]);
}

function service(db: TestDatabase) {
  return new TransactionsService(db.db);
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

describe('searching the operations', () => {
  /**
   * The proof the whole design rests on. The matching operation is the 448th of 600, so it
   * is not in the first page and would not be in the fifth either; a search run over what
   * the browser holds returns nothing here.
   */
  it('finds an old operation the page never loaded', async () => {
    const db = await world();

    const page = await service(db).page(USER, { q: 'Plombier' });

    expect(page.rows.map((r) => r.label)).toEqual(['Plombier Duchemin']);
    expect(page.total).toBe(1);
    // And it arrived on the first page of the search, without paging down to it.
    expect(page.rows).toHaveLength(1);
  });

  it('counts the operations that match, not the ones that are loaded', async () => {
    const db = await world();

    const page = await service(db).page(USER, { q: 'Opération' });

    // Every row but the plumber, which is three pages worth and not one.
    expect(page.total).toBe(TRANSACTIONS_PAGE_SIZE * 3 - 1);
    expect(page.rows).toHaveLength(TRANSACTIONS_PAGE_SIZE);
    expect(page.rows.every((r) => r.label.startsWith('Opération'))).toBe(true);
  });

  it('keeps paging inside a search, without repeating or skipping a row', async () => {
    const db = await world();

    const { seen, total } = await walk(service(db), 'Opération');

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  /**
   * The note is the one column on the row a person wrote themselves, and they wrote it in
   * order to find the operation again. A search reading only the bank's label would miss
   * exactly what the field exists for.
   */
  it("reads the reader's note as much as the bank's label", async () => {
    const db = await world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Remboursement Camille, facture 2026-114' });

    const byNote = await svc.page(USER, { q: 'facture 2026-114' });

    expect(byNote.total).toBe(1);
    expect(byNote.rows[0]!.id).toBe('t0300');
  });

  it('ignores case', async () => {
    const db = await world();

    expect((await service(db).page(USER, { q: 'PLOMBIER' })).total).toBe(1);
    expect((await service(db).page(USER, { q: 'plombier duchemin' })).total).toBe(1);
  });

  /**
   * The defect this column was added for, and the one a French statement makes constantly:
   * the bank writes `Cinéma` and the reader types `cinema`. Both directions are held, since
   * the fold is on both sides: an accented term also finds a row written without one.
   */
  it('finds an accented operation when the reader types no accent', async () => {
    const db = await world();
    await add(db, 'cine', 'Cinéma');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'cinema' })).rows.map((r) => r.id)).toEqual(['cine']);
    expect((await svc.page(USER, { q: 'CINEMA' })).rows.map((r) => r.id)).toEqual(['cine']);
    expect((await svc.page(USER, { q: 'Cinéma' })).rows.map((r) => r.id)).toEqual(['cine']);
  });

  it('finds an unaccented operation when the reader types an accent', async () => {
    const db = await world();
    await add(db, 'plain', 'Cafe de la Gare');

    expect((await service(db).page(USER, { q: 'café' })).rows.map((r) => r.id)).toEqual(['plain']);
  });

  /** The reader's own note gets the same fold as the bank's label, or half the search lies. */
  it("folds the reader's note as much as the bank's label", async () => {
    const db = await world();
    await add(db, 'resto', 'Restaurant Le Zinc', "Dîner d'équipe, à refacturer");
    const svc = service(db);

    expect((await svc.page(USER, { q: 'diner' })).rows.map((r) => r.id)).toEqual(['resto']);
    expect((await svc.page(USER, { q: "D'EQUIPE" })).rows.map((r) => r.id)).toEqual(['resto']);
    expect((await svc.page(USER, { q: 'à refacturer' })).rows.map((r) => r.id)).toEqual(['resto']);
  });

  /** `œ` survives NFD, so it is spelled out: `Au Cœur du Pain` is looked up as `coeur`. */
  it('finds a ligature nobody types', async () => {
    const db = await world();
    await add(db, 'pain', 'Au Cœur du Pain');

    expect((await service(db).page(USER, { q: 'coeur' })).rows.map((r) => r.id)).toEqual(['pain']);
  });

  /**
   * The separator a bank glues a compound word with is not part of what a reader hears, so
   * it is not part of what they have to type. `assurance vie` and `assurance-vie` are the
   * same question and reach the same row, in both directions: the fold spaces the hyphen
   * out on the stored side and on the typed side alike.
   */
  it('finds a hyphenated label when the reader writes the words apart', async () => {
    const db = await world();
    await add(db, 'av', 'PRLV ASSURANCE-VIE LUXOR');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'assurance vie' })).rows.map((r) => r.id)).toEqual(['av']);
    expect((await svc.page(USER, { q: 'assurance-vie' })).rows.map((r) => r.id)).toEqual(['av']);
  });

  /**
   * The apostrophe, the other separator a French statement carries. Folded to a space and
   * not dropped, so the two words stay two: dropping it would store `dequipe` and answer
   * nothing to the reader who typed the words apart.
   */
  it('finds an apostrophe written as a space, and the other way round', async () => {
    const db = await world();
    await add(db, 'resto', 'Restaurant Le Zinc', "D\u00eener d'\u00e9quipe, \u00e0 refacturer");
    const svc = service(db);

    expect((await svc.page(USER, { q: 'diner d equipe' })).rows.map((r) => r.id)).toEqual([
      'resto',
    ]);
    expect((await svc.page(USER, { q: 'diner d\u2019equipe' })).rows.map((r) => r.id)).toEqual([
      'resto',
    ]);
  });

  /**
   * A term the fold empties is treated as a blank one. A combining mark on its own is what
   * arrives when a reader pastes a fragment out of a statement, and it leaves nothing behind
   * once the marks are dropped: asked as `contains ''` it would scan the whole table to
   * match every row of it, so it is dropped before it gets there. A lone separator is the
   * same case since the fold spaces it out, and it is the one that needs the trim to happen
   * after the fold rather than only before it.
   */
  it('serves the whole list when the term is left as a bare mark', async () => {
    const db = await world();

    expect((await service(db).page(USER, { q: '\u0301' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: '-' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: " ' " })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
  });

  /**
   * The label and the note are two texts in one column, and they stay two: a term that
   * would only match by running off the end of the label and into the note matches nothing,
   * because the join is a newline and no reader types one.
   */
  it('does not let a term straddle the label and the note', async () => {
    const db = await world();
    await add(db, 'joint', 'Boulangerie', 'Pain de campagne');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'boulangerie pain' })).total).toBe(0);
    expect((await svc.page(USER, { q: 'boulangerie' })).rows.map((r) => r.id)).toEqual(['joint']);
    expect((await svc.page(USER, { q: 'pain de campagne' })).rows.map((r) => r.id)).toEqual([
      'joint',
    ]);
  });

  /** A row written a second ago is searchable without accents, not after some later pass. */
  it('makes an operation just created findable without accents', async () => {
    const db = await world();
    const svc = service(db);

    const created = await svc.create(USER, {
      accountId: 'acc',
      date: '2026-07-30',
      amount: '-42.00',
      label: 'Électricité Été',
      note: 'Régularisation annuelle',
    });

    expect((await svc.page(USER, { q: 'electricite' })).rows.map((r) => r.id)).toEqual([
      created.id,
    ]);
    expect((await svc.page(USER, { q: 'ETE' })).rows.map((r) => r.id)).toEqual([created.id]);
    expect((await svc.page(USER, { q: 'regularisation' })).rows.map((r) => r.id)).toEqual([
      created.id,
    ]);
  });

  it('makes a note just written findable without accents', async () => {
    const db = await world();
    const svc = service(db);

    await svc.update(USER, 't0300', { note: 'Réparation chaudière, facture 2026-114' });

    expect((await svc.page(USER, { q: 'reparation chaudiere' })).rows.map((r) => r.id)).toEqual([
      't0300',
    ]);
  });

  /**
   * The refold reads the row rather than the patch, which is the whole reason `update` looks
   * the operation up before writing: an edit names one of the two texts and the other has to
   * survive it. A label corrected after a note was written must not drop the note from the
   * search, nor the other way round.
   */
  it('keeps both texts findable when an edit names only one', async () => {
    const db = await world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Réparation chaudière' });

    await svc.update(USER, 't0300', { label: 'Plombier Thévenet' });

    expect((await svc.page(USER, { q: 'thevenet' })).rows.map((r) => r.id)).toEqual(['t0300']);
    expect((await svc.page(USER, { q: 'chaudiere' })).rows.map((r) => r.id)).toEqual(['t0300']);
  });

  /** Clearing the note takes it out of the search too, rather than leaving a stale fold. */
  it('takes the note out of the search when the reader clears it', async () => {
    const db = await world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Réparation chaudière' });

    await svc.update(USER, 't0300', { note: '  ' });

    expect((await svc.page(USER, { q: 'chaudiere' })).total).toBe(0);
  });

  it('finds nothing rather than everything when the term matches no operation', async () => {
    const db = await world();

    const page = await service(db).page(USER, { q: 'notaire' });

    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  /**
   * A blank box is not a search for blankness. Trimmed to nothing, the term is dropped and
   * the reader gets their list back rather than every row that contains a space.
   */
  it('serves the whole list when the term is empty or blank', async () => {
    const db = await world();

    expect((await service(db).page(USER, { q: '   ' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: '' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
  });

  it("searches only the asking reader's own rows", async () => {
    const db = await world();
    await db.seed('Transaction', [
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
        searchText: transactionSearchText('Plombier Duchemin'),
        dedupHash: 'foreign-1',
      },
    ]);

    const page = await service(db).page(USER, { q: 'Plombier' });

    expect(page.total).toBe(1);
    expect(page.rows[0]!.id).toBe('t0447');
  });

  it('combines with the account filter rather than replacing it', async () => {
    const db = await world();
    const svc = service(db);

    const everywhere = await svc.page(USER, { q: 'Opération 1' });
    const onOneAccount = await svc.page(USER, { q: 'Opération 1', accountId: 'acc-2' });

    expect(onOneAccount.total).toBeLessThan(everywhere.total);
    expect(onOneAccount.total).toBeGreaterThan(0);
    expect(onOneAccount.rows.every((r) => r.accountId === 'acc-2')).toBe(true);
    expect(onOneAccount.rows.every((r) => r.label.startsWith('Opération 1'))).toBe(true);
  });
});
