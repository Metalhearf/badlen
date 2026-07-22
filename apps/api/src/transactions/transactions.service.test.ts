import { describe, it, expect, vi } from 'vitest';
import { TransactionsService } from './transactions.service';

interface TxRow {
  id: string;
  label: string;
  categoryId: string | null;
}
interface CatRow {
  id: string;
  name: string;
}

/**
 * Fake PrismaService: transaction.findMany applies the categoryId filter (like
 * the database would) to stay faithful to the behavior, updateMany returns the
 * number of targeted ids, and category.findMany/create simulate resolving the
 * categories. matchCategory is the real ruleset (integration of both).
 */
function makeService(txRows: TxRow[], existing: CatRow[]) {
  let seq = 0;
  const created: CatRow[] = [];
  const prisma = {
    transaction: {
      findMany: vi.fn(async ({ where }: { where: { categoryId?: null } }) => {
        const rows =
          where.categoryId === null ? txRows.filter((r) => r.categoryId === null) : txRows;
        return rows.map((r) => ({ id: r.id, label: r.label }));
      }),
      updateMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => ({
        count: where.id.in.length,
      })),
    },
    category: {
      findMany: vi.fn(async ({ where }: { where: { name: { in: string[] } } }) =>
        existing.filter((c) => where.name.in.includes(c.name)),
      ),
      create: vi.fn(async ({ data }: { data: { name: string } }) => {
        const row = { id: `new-${++seq}`, name: data.name };
        created.push(row);
        return row;
      }),
    },
  };
  return { svc: new TransactionsService(prisma as never), prisma, created };
}

describe('TransactionsService.autoCategorize', () => {
  const allCats: CatRow[] = [
    { id: 'c-alim', name: 'Alimentation' },
    { id: 'c-resto', name: 'Restauration' },
    { id: 'c-retrait', name: 'Retraits' },
  ];

  it('regroupe par categorie et totalise les operations affectees', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX 1024', categoryId: null },
      { id: 't2', label: 'CARTE 09/05/23 MONOPRIX', categoryId: null },
      { id: 't3', label: 'CB UBER *EATS FACT 010121', categoryId: null },
      { id: 't4', label: 'RETRAIT DAB 01/03/26', categoryId: null },
      { id: 't5', label: 'CBAEURXGQJATOU', categoryId: null }, // no match -> ignored
    ];
    const { svc } = makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(5);
    expect(res.byCategory).toEqual({ Alimentation: 2, Restauration: 1, Retraits: 1 });
    expect(res.categorized).toBe(4);
    // The total matches the sum of the groups.
    const sum = Object.values(res.byCategory).reduce((a, b) => a + b, 0);
    expect(res.categorized).toBe(sum);
  });

  it('sans overwrite: ne lit et ne met a jour que les operations non categorisees', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja' }, // already categorized -> excluded
    ];
    const { svc, prisma } = makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    // The where clause targets categoryId: null and the user.
    const where = prisma.transaction.findMany.mock.calls[0]![0].where;
    expect(where).toMatchObject({ account: { userId: 'u1' }, categoryId: null });
    // Only t1 is seen then updated.
    expect(res.scanned).toBe(1);
    expect(prisma.transaction.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.transaction.updateMany.mock.calls[0]![0].where.id.in).toEqual(['t1']);
  });

  it('avec overwrite: considere toutes les operations (pas de filtre categoryId)', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja' },
    ];
    const { svc, prisma } = makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1', { overwrite: true });

    const where = prisma.transaction.findMany.mock.calls[0]![0].where;
    expect(where).not.toHaveProperty('categoryId');
    expect(where).toMatchObject({ account: { userId: 'u1' } });
    // Both operations are scanned and recategorized.
    expect(res.scanned).toBe(2);
    expect(res.byCategory).toEqual({ Alimentation: 2 });
    expect(res.categorized).toBe(2);
  });

  it('cree a la volee les categories manquantes dans resolveCategoryIds', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null }, // Alimentation (exists)
      { id: 't2', label: 'CB UBER *EATS', categoryId: null }, // Restauration (missing)
      { id: 't3', label: 'RETRAIT DAB', categoryId: null }, // Retraits (missing)
    ];
    // Only Alimentation already exists.
    const { svc, prisma, created } = makeService(txRows, [{ id: 'c-alim', name: 'Alimentation' }]);
    const res = await svc.autoCategorize('u1');

    // findMany returns fewer names than requested -> create for the missing ones.
    expect(prisma.category.create).toHaveBeenCalledTimes(2);
    expect(created.map((c) => c.name).sort()).toEqual(['Restauration', 'Retraits']);
    expect(prisma.category.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ parentId: null, userId: 'u1' }) }),
    );
    // The created categories are indeed used for the updates.
    expect(res.byCategory).toEqual({ Alimentation: 1, Restauration: 1, Retraits: 1 });
    expect(res.categorized).toBe(3);
  });

  it('ne resout aucune categorie quand rien ne matche', async () => {
    const txRows: TxRow[] = [{ id: 't1', label: 'CBAEURXGQJATOU', categoryId: null }];
    const { svc, prisma } = makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(1);
    expect(res.categorized).toBe(0);
    expect(res.byCategory).toEqual({});
    expect(prisma.category.findMany).not.toHaveBeenCalled();
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
  });
});
