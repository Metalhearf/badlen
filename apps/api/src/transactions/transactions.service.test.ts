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
  parentId?: string | null;
}
interface RuleRow {
  pattern: string;
  categoryId: string;
}

/**
 * Fake PrismaService: transaction.findMany applies the categoryId filter (like
 * the database would) to stay faithful to the behavior, updateMany returns the
 * number of targeted ids, and category.findFirst/findMany/create simulate resolving
 * the categories. `findFirst` answers the two lookups the resolver makes, a parent
 * by name among the top-level rows and a child by name under a given parent, both of
 * which read `parentId`: a fake that ignored it would let a child match a parent's
 * name and hide the very confusion the resolver exists to prevent.
 * categoryRule.findMany returns the user's rules, and matchCategory is the real
 * ruleset (integration of both).
 */
function makeService(txRows: TxRow[], seedCats: CatRow[], rules: RuleRow[] = []) {
  const existing: CatRow[] = [...seedCats];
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
      findFirst: vi.fn(
        async ({ where }: { where: { name: string; parentId: string | null } }) =>
          existing.find((c) => c.name === where.name && (c.parentId ?? null) === where.parentId) ??
          null,
      ),
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        existing
          .filter((c) => where.id.in.includes(c.id))
          .map((c) => ({
            ...c,
            parent: c.parentId ? { name: existing.find((p) => p.id === c.parentId)!.name } : null,
          })),
      ),
      create: vi.fn(async ({ data }: { data: { name: string; parentId: string | null } }) => {
        const row = { id: `new-${++seq}`, name: data.name, parentId: data.parentId };
        created.push(row);
        existing.push(row);
        return row;
      }),
    },
    categoryRule: {
      findMany: vi.fn(async () => rules),
    },
  };
  return { svc: new TransactionsService(prisma as never), prisma, created };
}

describe('TransactionsService.autoCategorize', () => {
  // The tree as the rules now name it: three parents and the children under them.
  const allCats: CatRow[] = [
    { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
    { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
    { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
    { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
    { id: 'c-moves', name: 'Mouvements internes', parentId: null },
    { id: 'c-cash', name: "Retrait d'espèces", parentId: 'c-moves' },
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
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 2,
      'Loisirs et sorties > Restaurants et bars': 1,
      "Mouvements internes > Retrait d'espèces": 1,
    });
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
    expect(res.byCategory).toEqual({ 'Vie quotidienne > Alimentation': 2 });
    expect(res.categorized).toBe(2);
  });

  it('cree a la volee la categorie manquante, et son parent avec elle', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null }, // the child exists
      { id: 't2', label: 'CB UBER *EATS', categoryId: null }, // neither level exists
    ];
    // Everyday life and its Alimentation are there; the outings parent is not.
    const { svc, prisma, created } = makeService(txRows, [
      { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
      { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
    ]);
    const res = await svc.autoCategorize('u1');

    // Two rows for one missing leaf: a child cannot be created without its parent.
    expect(prisma.category.create).toHaveBeenCalledTimes(2);
    expect(created.map((c) => c.name)).toEqual(['Loisirs et sorties', 'Restaurants et bars']);
    expect(created[1]!.parentId).toBe(created[0]!.id);
    // The created categories are indeed used for the updates.
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 1,
      'Loisirs et sorties > Restaurants et bars': 1,
    });
    expect(res.categorized).toBe(2);
  });

  it('applique une regle personnelle AVANT le ruleset generique', async () => {
    const txRows: TxRow[] = [
      // "MONOPRIX" would match Alimentation generically, but a personal rule wins.
      { id: 't1', label: 'CB MONOPRIX PARIS', categoryId: null },
      // No personal rule -> falls back to the generic ruleset.
      { id: 't2', label: 'CB FRANPRIX 1024', categoryId: null },
    ];
    const cats: CatRow[] = [
      { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
      { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
      { id: 'c-perso', name: 'Courses de proximité', parentId: null },
    ];
    const rules: RuleRow[] = [{ pattern: 'monoprix', categoryId: 'c-perso' }];
    const { svc, prisma } = makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(2);
    expect(res.categorized).toBe(2);
    // t1 assigned by the personal rule (by name of its category), t2 by generic.
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 1,
      'Courses de proximité': 1,
    });
    // The personal update targets t1 -> c-perso.
    const personalUpdate = prisma.transaction.updateMany.mock.calls.find(
      (c) => c[0].data.categoryId === 'c-perso',
    );
    expect(personalUpdate![0].where.id.in).toEqual(['t1']);
  });

  it('regle personnelle: match par sous-chaine insensible a la casse et aux accents', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'VIR SEPA Chez Léa Café', categoryId: null },
      { id: 't2', label: 'CB AUTRE COMMERCE', categoryId: null },
    ];
    const cats: CatRow[] = [{ id: 'c-perso', name: 'Bars', parentId: null }];
    // Accented, lowercase pattern must still match "LEA CAFE" in the normalized label.
    const rules: RuleRow[] = [{ pattern: 'léa café', categoryId: 'c-perso' }];
    const { svc } = makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ Bars: 1 });
    expect(res.categorized).toBe(1);
  });

  it('respecte la priorite des regles personnelles (priorite decroissante)', async () => {
    const txRows: TxRow[] = [{ id: 't1', label: 'CB SUPER SHOP 42', categoryId: null }];
    const cats: CatRow[] = [
      { id: 'c-a', name: 'Cat A' },
      { id: 'c-b', name: 'Cat B' },
    ];
    // Service loads rules ordered by priority; the fake returns them already ordered,
    // so the first match (highest priority) wins.
    const rules: RuleRow[] = [
      { pattern: 'super', categoryId: 'c-a' },
      { pattern: 'shop', categoryId: 'c-b' },
    ];
    const { svc } = makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ 'Cat A': 1 });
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
