import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { CategoriesService } from './categories.service';

/**
 * What the two levels do to the reading of a person's spending.
 *
 * The model has carried `parentId` since it arrived and nothing ever wrote into it,
 * so every reader of a category was written, and passed, against a flat list. The
 * default tree puts eighty-seven sub-categories in front of them at once, and these
 * are the two things that answered wrongly the moment it did: a parent's spending
 * scattered across its children, and a move excused from the expense count by a name
 * its parent carries rather than itself.
 */

const CATEGORIES = [
  { id: 'daily', userId: 'u1', name: 'Vie quotidienne', parentId: null },
  { id: 'car', userId: 'u1', name: 'Auto et moto', parentId: null },
  { id: 'savings', userId: 'u1', name: 'Épargne et placements', parentId: null },
  { id: 'food', userId: 'u1', name: 'Alimentation', parentId: 'daily' },
  { id: 'clothes', userId: 'u1', name: 'Vêtements et accessoires', parentId: 'daily' },
  { id: 'fuel', userId: 'u1', name: 'Carburant', parentId: 'car' },
  { id: 'tolls', userId: 'u1', name: 'Péages', parentId: 'car' },
  { id: 'stocks', userId: 'u1', name: 'Placements boursiers', parentId: 'savings' },
];

/**
 * The same tree after the reader deleted `Mouvements internes`.
 *
 * `onDelete: SetNull` on the tree means deleting a parent does not take its children:
 * they come back up to the root, keeping the key that says which family they belong to.
 * The withdrawal filed under one of them is still a move and not spending, and with no
 * parent left to ask, that key is the only thing that says so.
 */
const ORPHANED = [
  { id: 'daily', userId: 'u1', name: 'Vie quotidienne', parentId: null },
  { id: 'food', userId: 'u1', name: 'Alimentation', parentId: 'daily' },
  {
    id: 'cash',
    userId: 'u1',
    name: "Retrait d'espèces",
    parentId: null,
    seedKey: 'mouvements-internes/retrait-d-especes',
  },
];

/**
 * The same tree after the reader moved `Chèque` out of `Mouvements internes` and under
 * `Vie quotidienne`, which `patch` allows: the child carries nothing under it.
 *
 * Renaming is cosmetic, moving is semantic. The key survives a rename and yields to a
 * move, so what this row answers for now is the family it hangs from. Both halves of the
 * exclusion have to say so, or the same euro is spending on one screen and a move on the
 * other.
 */
const MOVED = [
  { id: 'daily', userId: 'u1', name: 'Vie quotidienne', parentId: null },
  { id: 'food', userId: 'u1', name: 'Alimentation', parentId: 'daily' },
  {
    id: 'cheque',
    userId: 'u1',
    name: 'Chèque',
    parentId: 'daily',
    seedKey: 'mouvements-internes/cheque',
  },
];

/** A user, one account, the tree above, and the operations a test asks for. */
async function world(
  txs: { amount: number; categoryId: string | null; label: string }[],
  categories: Record<string, unknown>[] = CATEGORIES,
) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await seed('Account', [{ id: 'a1', userId: 'u1', name: 'Compte courant', type: 'checking' }]);
  await seed('Category', categories);
  await seed(
    'Transaction',
    txs.map((t, i) => ({
      id: `t${i}`,
      accountId: 'a1',
      date: new Date('2026-06-01'),
      ...t,
      amount: String(t.amount),
      searchText: t.label,
      dedupHash: `t${i}`,
    })),
  );
  return db;
}

describe('the spending breakdown, once categories have children', () => {
  it('adds the children of one parent into a single row', async () => {
    const db = await world([
      { amount: -400, categoryId: 'food', label: 'Courses' },
      { amount: -100, categoryId: 'clothes', label: 'Chemise' },
      { amount: -60, categoryId: 'fuel', label: 'Essence' },
      { amount: -40, categoryId: 'tolls', label: 'Autoroute' },
    ]);

    const rows = await new CategoriesService(db).summary('u1');

    // Two rows, not four: the parent is the level the reader budgets in, and the
    // donut on the synthesis carries ten colours, not eighty-seven. `count` adds up
    // the same way the total does, so the row says how many operations it rests on.
    expect(rows).toEqual([
      { categoryId: 'daily', seedKey: null, name: 'Vie quotidienne', total: '500.00', count: 2 },
      { categoryId: 'car', seedKey: null, name: 'Auto et moto', total: '100.00', count: 2 },
    ]);
  });

  it('drops a move filed under a child of a non-expense parent', async () => {
    const db = await world([
      { amount: -300, categoryId: 'stocks', label: 'Versement PEA' },
      { amount: -50, categoryId: 'food', label: 'Courses' },
    ]);

    const rows = await new CategoriesService(db).summary('u1');

    // The 300 put on a brokerage account is a move, not spending. Only the
    // groceries are, and the name the exclusion knows is one level above `stocks`.
    expect(rows).toEqual([
      { categoryId: 'daily', seedKey: null, name: 'Vie quotidienne', total: '50.00', count: 1 },
    ]);
  });
});

describe('a non-expense child whose parent the reader deleted', () => {
  it('is still a move in the breakdown, on the strength of its own key', async () => {
    const db = await world(
      [
        { amount: -80, categoryId: 'cash', label: 'RETRAIT DAB' },
        { amount: -50, categoryId: 'food', label: 'Courses' },
      ],
      ORPHANED,
    );

    const rows = await new CategoriesService(db).summary('u1');

    // The 80 taken out of a cash machine is money moved, not money spent, and it says so
    // itself: it sits at the root now, so asking its parent would ask nobody.
    expect(rows).toEqual([
      { categoryId: 'daily', seedKey: null, name: 'Vie quotidienne', total: '50.00', count: 1 },
    ]);
  });
});

describe('a non-expense child the reader moved under a spending parent', () => {
  const TXS = [
    { amount: -50, categoryId: 'cheque', label: 'Chèque 42' },
    { amount: -30, categoryId: 'food', label: 'Courses' },
  ];

  it('refuses a bound that is not a date, and a period that ends before it starts', async () => {
    const svc = new CategoriesService(await world(TXS, MOVED));
    await expect(svc.summary('u1', 'abc')).rejects.toThrow(BadRequestException);
    await expect(svc.summary('u1', undefined, 'abc')).rejects.toThrow(BadRequestException);
    await expect(svc.summary('u1', '2026-08-01', '2026-07-01')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('counts in the breakdown, under the parent the reader chose', async () => {
    const rows = await new CategoriesService(await world(TXS, MOVED)).summary('u1');

    expect(rows).toEqual([
      { categoryId: 'daily', seedKey: null, name: 'Vie quotidienne', total: '80.00', count: 2 },
    ]);
  });
});

describe('a legacy non-expense name the reader moved under a spending parent', () => {
  // An account older than the tree: ten flat names, no key anywhere, so the only thing
  // that ever said `Virements internes` was a move is the name itself. The reader tidies
  // up and moves it under `Autre`, which `patch` allows because it carries no child.
  const LEGACY_MOVED = [
    { id: 'other', userId: 'u1', name: 'Autre', parentId: null },
    { id: 'internal', userId: 'u1', name: 'Virements internes', parentId: 'other' },
  ];
  const TXS = [{ amount: -200, categoryId: 'internal', label: 'Virement Livret' }];

  it('counts in the breakdown, under the parent the reader chose', async () => {
    const rows = await new CategoriesService(await world(TXS, LEGACY_MOVED)).summary('u1');

    expect(rows).toEqual([
      { categoryId: 'other', seedKey: null, name: 'Autre', total: '200.00', count: 1 },
    ]);
  });
});

/**
 * The exclusion has one form now, `isNonExpense`, asked of a top-level row by the one
 * reading of "which operations count". It had a second, the same rule written as a Prisma
 * `where`, and the three tests that stood here pinned the two against each other on a
 * moved child, an orphaned child and a legacy name. That form is gone with the last query
 * that used it, and every case they covered is above, read through `summary`.
 */
describe('what the exclusion keeps', () => {
  it('excludes a child of a non-expense parent and keeps the uncategorized', async () => {
    const rows = await new CategoriesService(
      await world([
        { amount: -300, categoryId: 'stocks', label: 'PEA' },
        { amount: -300, categoryId: 'savings', label: 'Livret' },
        { amount: -50, categoryId: 'food', label: 'Courses' },
        { amount: -20, categoryId: null, label: 'Inconnu' },
      ]),
    ).summary('u1');

    // The uncategorized outflow stays: it is spending until the reader says otherwise.
    // It is no category, so it answers on a key of its own rather than on none: a screen
    // drawing something per category has to tell it from a category the reader made.
    expect(rows).toEqual([
      { categoryId: 'daily', seedKey: null, name: 'Vie quotidienne', total: '50.00', count: 1 },
      {
        categoryId: null,
        seedKey: 'uncategorized',
        name: 'Non catégorisé',
        total: '20.00',
        count: 1,
      },
    ]);
  });
});
