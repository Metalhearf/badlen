import { describe, expect, it } from 'vitest';
import { FakePrisma } from '../common/fake-prisma';
import { CategoriesService, EXCLUDE_NON_EXPENSE } from './categories.service';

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
 * The withdrawal filed under one of them is still a move and not spending, and the only
 * thing left to say so is that key — there is no parent to ask any more.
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
 * move, so what this row answers for now is the family it hangs from — and both halves
 * of the exclusion have to say so, or the same euro is spending on one screen and a
 * move on the other.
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
function world(
  txs: { amount: number; categoryId: string | null; label: string }[],
  categories: Record<string, unknown>[] = CATEGORIES,
) {
  const db = new FakePrisma();
  db.seed('account', [{ id: 'a1', userId: 'u1', name: 'Compte courant', type: 'checking' }]);
  db.seed('category', categories);
  db.seed(
    'transaction',
    txs.map((t, i) => ({ id: `t${i}`, accountId: 'a1', date: new Date('2026-06-01'), ...t })),
  );
  return db.client();
}

describe('the spending breakdown, once categories have children', () => {
  it('adds the children of one parent into a single row', async () => {
    const prisma = world([
      { amount: -400, categoryId: 'food', label: 'Courses' },
      { amount: -100, categoryId: 'clothes', label: 'Chemise' },
      { amount: -60, categoryId: 'fuel', label: 'Essence' },
      { amount: -40, categoryId: 'tolls', label: 'Autoroute' },
    ]);

    const rows = await new CategoriesService(prisma).summary('u1');

    // Two rows, not four: the parent is the level the reader budgets in, and the
    // donut on the synthesis carries ten colours, not eighty-seven. `count` adds up
    // the same way the total does, so the row says how many operations it rests on.
    expect(rows).toEqual([
      { categoryId: 'daily', name: 'Vie quotidienne', total: '500.00', count: 2 },
      { categoryId: 'car', name: 'Auto et moto', total: '100.00', count: 2 },
    ]);
  });

  it('drops a move filed under a child of a non-expense parent', async () => {
    const prisma = world([
      { amount: -300, categoryId: 'stocks', label: 'Versement PEA' },
      { amount: -50, categoryId: 'food', label: 'Courses' },
    ]);

    const rows = await new CategoriesService(prisma).summary('u1');

    // The 300 put on a brokerage account is a move, not spending. Only the
    // groceries are, and the name the exclusion knows is one level above `stocks`.
    expect(rows).toEqual([
      { categoryId: 'daily', name: 'Vie quotidienne', total: '50.00', count: 1 },
    ]);
  });
});

describe('a non-expense child whose parent the reader deleted', () => {
  it('is still a move in the breakdown, on the strength of its own key', async () => {
    const prisma = world(
      [
        { amount: -80, categoryId: 'cash', label: 'RETRAIT DAB' },
        { amount: -50, categoryId: 'food', label: 'Courses' },
      ],
      ORPHANED,
    );

    const rows = await new CategoriesService(prisma).summary('u1');

    // The 80 taken out of a cash machine is money moved, not money spent, and it says so
    // itself: it sits at the root now, so asking its parent would ask nobody.
    expect(rows).toEqual([
      { categoryId: 'daily', name: 'Vie quotidienne', total: '50.00', count: 1 },
    ]);
  });

  it('is dropped by the filter the database runs too', async () => {
    const prisma = world(
      [
        { amount: -80, categoryId: 'cash', label: 'RETRAIT DAB' },
        { amount: -50, categoryId: 'food', label: 'Courses' },
      ],
      ORPHANED,
    );

    const rows: { label: string }[] = await prisma.transaction.findMany({
      where: { account: { userId: 'u1' }, amount: { lt: 0 }, ...EXCLUDE_NON_EXPENSE },
    });

    expect(rows.map((r) => r.label)).toEqual(['Courses']);
  });
});

describe('a non-expense child the reader moved under a spending parent', () => {
  const TXS = [
    { amount: -50, categoryId: 'cheque', label: 'Chèque 42' },
    { amount: -30, categoryId: 'food', label: 'Courses' },
  ];

  it('counts in the breakdown, under the parent the reader chose', async () => {
    const rows = await new CategoriesService(world(TXS, MOVED)).summary('u1');

    expect(rows).toEqual([
      { categoryId: 'daily', name: 'Vie quotidienne', total: '80.00', count: 2 },
    ]);
  });

  it('counts for the database filter too, which is the whole point', async () => {
    const rows: { label: string }[] = await world(TXS, MOVED).transaction.findMany({
      where: { account: { userId: 'u1' }, amount: { lt: 0 }, ...EXCLUDE_NON_EXPENSE },
    });

    // The two halves of one rule ask the same question of the same row. Read the key off
    // a moved child and the 50 would vanish here while still filling the donut above.
    expect(rows.map((r) => r.label).sort()).toEqual(['Chèque 42', 'Courses']);
  });
});

describe('a legacy non-expense name the reader moved under a spending parent', () => {
  // An account older than the tree: ten flat names, no key anywhere, so the only thing
  // that ever said `Virements internes` was a move is the name itself. The reader tidies
  // up and moves it under `Autre`, which `patch` allows — it carries no child.
  const LEGACY_MOVED = [
    { id: 'other', userId: 'u1', name: 'Autre', parentId: null },
    { id: 'internal', userId: 'u1', name: 'Virements internes', parentId: 'other' },
  ];
  const TXS = [{ amount: -200, categoryId: 'internal', label: 'Virement Livret' }];

  it('counts in the breakdown, under the parent the reader chose', async () => {
    const rows = await new CategoriesService(world(TXS, LEGACY_MOVED)).summary('u1');

    expect(rows).toEqual([{ categoryId: 'other', name: 'Autre', total: '200.00', count: 1 }]);
  });

  it('counts for the database filter too, name half included', async () => {
    const rows: { label: string }[] = await world(TXS, LEGACY_MOVED).transaction.findMany({
      where: { account: { userId: 'u1' }, amount: { lt: 0 }, ...EXCLUDE_NON_EXPENSE },
    });

    // Both halves of the rule are asked of a top-level row, the name one no differently
    // from the key one. Read the name off a moved child and the 200 would vanish here
    // while still filling the donut above.
    expect(rows.map((r) => r.label)).toEqual(['Virement Livret']);
  });
});

describe('the non-expense filter written for the database', () => {
  it('excludes a child of a non-expense parent and keeps the uncategorized', async () => {
    const prisma = world([
      { amount: -300, categoryId: 'stocks', label: 'PEA' },
      { amount: -300, categoryId: 'savings', label: 'Livret' },
      { amount: -50, categoryId: 'food', label: 'Courses' },
      { amount: -20, categoryId: null, label: 'Inconnu' },
    ]);

    const rows: { label: string }[] = await prisma.transaction.findMany({
      where: { account: { userId: 'u1' }, amount: { lt: 0 }, ...EXCLUDE_NON_EXPENSE },
    });

    // The uncategorized outflow stays: it is spending until the reader says otherwise.
    expect(rows.map((r) => r.label).sort()).toEqual(['Courses', 'Inconnu']);
  });
});
