import { describe, expect, it } from 'vitest';
import { TRANSACTIONS_PAGE_SIZE, transactionSearchText } from '@badlen/shared';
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
    Array.from({ length: count }, (_, i) => {
      const label = i === needleAt ? 'Plombier Duchemin' : `Opération ${i}`;
      return {
        id: `t${String(i).padStart(4, '0')}`,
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
      };
    }),
  );
  return db;
}

/** One more operation on the reader's own account, folded the way a real write folds it. */
function add(db: FakePrisma, id: string, label: string, note: string | null = null) {
  db.seed('transaction', [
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
    },
  ]);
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

  /**
   * The defect this column was added for, and the one a French statement makes constantly:
   * the bank writes `Cinéma` and the reader types `cinema`. Both directions are held, since
   * the fold is on both sides: an accented term also finds a row written without one.
   */
  it('trouve une operation accentuee quand le lecteur ne tape aucun accent', async () => {
    const db = world();
    add(db, 'cine', 'Cinéma');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'cinema' })).rows.map((r) => r.id)).toEqual(['cine']);
    expect((await svc.page(USER, { q: 'CINEMA' })).rows.map((r) => r.id)).toEqual(['cine']);
    expect((await svc.page(USER, { q: 'Cinéma' })).rows.map((r) => r.id)).toEqual(['cine']);
  });

  it('trouve une operation sans accent quand le lecteur en tape un', async () => {
    const db = world();
    add(db, 'plain', 'Cafe de la Gare');

    expect((await service(db).page(USER, { q: 'café' })).rows.map((r) => r.id)).toEqual(['plain']);
  });

  /** The reader's own note gets the same fold as the bank's label, or half the search lies. */
  it('replie la note du lecteur autant que le libelle de la banque', async () => {
    const db = world();
    add(db, 'resto', 'Restaurant Le Zinc', "Dîner d'équipe, à refacturer");
    const svc = service(db);

    expect((await svc.page(USER, { q: 'diner' })).rows.map((r) => r.id)).toEqual(['resto']);
    expect((await svc.page(USER, { q: "D'EQUIPE" })).rows.map((r) => r.id)).toEqual(['resto']);
    expect((await svc.page(USER, { q: 'à refacturer' })).rows.map((r) => r.id)).toEqual(['resto']);
  });

  /** `œ` survives NFD, so it is spelled out: `Au Cœur du Pain` is looked up as `coeur`. */
  it('trouve une ligature que personne ne tape', async () => {
    const db = world();
    add(db, 'pain', 'Au Cœur du Pain');

    expect((await service(db).page(USER, { q: 'coeur' })).rows.map((r) => r.id)).toEqual(['pain']);
  });

  /**
   * The separator a bank glues a compound word with is not part of what a reader hears, so
   * it is not part of what they have to type. `assurance vie` and `assurance-vie` are the
   * same question and reach the same row, in both directions: the fold spaces the hyphen
   * out on the stored side and on the typed side alike.
   */
  it('trouve un libelle a trait d union quand le lecteur ecrit les mots separes', async () => {
    const db = world();
    add(db, 'av', 'PRLV ASSURANCE-VIE LUXOR');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'assurance vie' })).rows.map((r) => r.id)).toEqual(['av']);
    expect((await svc.page(USER, { q: 'assurance-vie' })).rows.map((r) => r.id)).toEqual(['av']);
  });

  /**
   * The apostrophe, the other separator a French statement carries. Folded to a space and
   * not dropped, so the two words stay two: dropping it would store `dequipe` and answer
   * nothing to the reader who typed the words apart.
   */
  it('trouve une apostrophe ecrite comme une espace, et l inverse', async () => {
    const db = world();
    add(db, 'resto', 'Restaurant Le Zinc', "D\u00eener d'\u00e9quipe, \u00e0 refacturer");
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
  it('rend la liste entiere quand le terme ne reste qu une marque', async () => {
    const db = world();

    expect((await service(db).page(USER, { q: '\u0301' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: '-' })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
    expect((await service(db).page(USER, { q: " ' " })).total).toBe(TRANSACTIONS_PAGE_SIZE * 3);
  });

  /**
   * The label and the note are two texts in one column, and they stay two: a term that
   * would only match by running off the end of the label and into the note matches nothing,
   * because the join is a newline and no reader types one.
   */
  it('ne laisse pas un terme chevaucher le libelle et la note', async () => {
    const db = world();
    add(db, 'joint', 'Boulangerie', 'Pain de campagne');
    const svc = service(db);

    expect((await svc.page(USER, { q: 'boulangerie pain' })).total).toBe(0);
    expect((await svc.page(USER, { q: 'boulangerie' })).rows.map((r) => r.id)).toEqual(['joint']);
    expect((await svc.page(USER, { q: 'pain de campagne' })).rows.map((r) => r.id)).toEqual([
      'joint',
    ]);
  });

  /** A row written a second ago is searchable without accents, not after some later pass. */
  it('rend une operation tout juste creee trouvable sans accent', async () => {
    const db = world();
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

  it('rend une note tout juste ecrite trouvable sans accent', async () => {
    const db = world();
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
  it('garde les deux textes trouvables quand une modification n en nomme qu un', async () => {
    const db = world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Réparation chaudière' });

    await svc.update(USER, 't0300', { label: 'Plombier Thévenet' });

    expect((await svc.page(USER, { q: 'thevenet' })).rows.map((r) => r.id)).toEqual(['t0300']);
    expect((await svc.page(USER, { q: 'chaudiere' })).rows.map((r) => r.id)).toEqual(['t0300']);
  });

  /** Clearing the note takes it out of the search too, rather than leaving a stale fold. */
  it('sort la note de la recherche quand le lecteur la vide', async () => {
    const db = world();
    const svc = service(db);
    await svc.update(USER, 't0300', { note: 'Réparation chaudière' });

    await svc.update(USER, 't0300', { note: '  ' });

    expect((await svc.page(USER, { q: 'chaudiere' })).total).toBe(0);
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
        searchText: transactionSearchText('Plombier Duchemin'),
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
