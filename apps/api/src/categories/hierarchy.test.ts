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

/** A user, one account, the tree above, and the operations a test asks for. */
function world(txs: { amount: number; categoryId: string | null; label: string }[]) {
  const db = new FakePrisma();
  db.seed('account', [{ id: 'a1', userId: 'u1', name: 'Compte courant', type: 'checking' }]);
  db.seed('category', CATEGORIES);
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
