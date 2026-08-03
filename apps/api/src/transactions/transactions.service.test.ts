import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { TransactionsService } from './transactions.service';
import { suggestMerchantPattern } from './merchant-pattern';

interface TxRow {
  id: string;
  label: string;
  categoryId: string | null;
  // Signed, negative for money out, as the column is. The service reads it now, and
  // reads only its sign: the generic ruleset refuses to file money out under an income
  // category (see matchCategory). Written on every row of every case below rather than
  // defaulted, so no case can rely on a sign it does not say.
  amount: number;
}
interface CatRow {
  id: string;
  name: string;
  parentId?: string | null;
}
interface RuleRow {
  pattern: string;
  categoryId: string;
  id?: string;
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
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { categoryId?: null; id?: { not: string } };
          select?: unknown;
        }) => {
          const rows = (
            where.categoryId === null ? txRows.filter((r) => r.categoryId === null) : txRows
          )
            // `id: { not }` is how the offer keeps the operation being filed out of its
            // count of the others. A fake that ignored it would let the offer say
            // "1 other" about the very row on screen and still pass here.
            .filter((r) => r.id !== where.id?.not);
          // `amount` is a Decimal column, so the fake answers what Prisma answers: an
          // object with `toNumber`. A fake handing back a plain number would let a
          // service that forgot the conversion pass here and throw in production.
          return rows.map((r) => ({ id: r.id, label: r.label, amount: new Decimal(r.amount) }));
        },
      ),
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
      // Enriched the way `ruleSuggestion` asks for it (an id and the category the rule
      // files under), which `autoCategorize` simply does not read.
      findMany: vi.fn(async () =>
        rules.map((r, i) => {
          const cat = existing.find((c) => c.id === r.categoryId);
          return {
            id: r.id ?? `rule-${i}`,
            pattern: r.pattern,
            categoryId: r.categoryId,
            category: {
              name: cat?.name ?? r.categoryId,
              parent: cat?.parentId
                ? { name: existing.find((p) => p.id === cat.parentId)!.name }
                : null,
            },
          };
        }),
      ),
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
      { id: 't1', label: 'CB FRANPRIX 1024', categoryId: null, amount: -20 },
      { id: 't2', label: 'CARTE 09/05/23 MONOPRIX', categoryId: null, amount: -20 },
      { id: 't3', label: 'CB UBER *EATS FACT 010121', categoryId: null, amount: -20 },
      { id: 't4', label: 'RETRAIT DAB 01/03/26', categoryId: null, amount: -20 },
      { id: 't5', label: 'CBAEURXGQJATOU', categoryId: null, amount: -20 }, // no match -> ignored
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
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja', amount: -20 }, // already categorized -> excluded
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
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja', amount: -20 },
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
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 }, // the child exists
      { id: 't2', label: 'CB UBER *EATS', categoryId: null, amount: -20 }, // neither level exists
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
      { id: 't1', label: 'CB MONOPRIX PARIS', categoryId: null, amount: -20 },
      // No personal rule -> falls back to the generic ruleset.
      { id: 't2', label: 'CB FRANPRIX 1024', categoryId: null, amount: -20 },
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
      { id: 't1', label: 'VIR SEPA Chez Léa Café', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB AUTRE COMMERCE', categoryId: null, amount: -20 },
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
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB SUPER SHOP 42', categoryId: null, amount: -20 },
    ];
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

  /**
   * The sign reaches the ruleset, which is the half of the fix a unit test on
   * `matchCategory` cannot show: the amount has to be selected from the row and handed
   * over, and a service that read the label alone would leave every guard in
   * auto-categorize.ts unreachable while its own tests stayed green.
   */
  it('un débit ne part jamais dans les revenus, le même libellé au crédit si', async () => {
    const txRows: TxRow[] = [
      // The café, truncated by the bank into the family-benefit agency.
      { id: 't1', label: 'CB CAF DE PARIS FACT 180521', categoryId: null, amount: -390 },
      // The agency itself.
      { id: 't2', label: 'VIR SEPA CAF DE PARIS', categoryId: null, amount: 290 },
    ];
    const cats: CatRow[] = [
      { id: 'c-rev', name: 'Revenus', parentId: null },
      { id: 'c-allo', name: 'Allocations et aides', parentId: 'c-rev' },
    ];
    const { svc, prisma } = makeService(txRows, cats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(2);
    expect(res.byCategory).toEqual({ 'Revenus > Allocations et aides': 1 });
    expect(res.categorized).toBe(1);
    // The credit, and only it.
    expect(prisma.transaction.updateMany.mock.calls[0]![0].where.id.in).toEqual(['t2']);
    // And the amount is really read off the row: without it in the select, the guard
    // above would be decided on `undefined`.
    expect(prisma.transaction.findMany.mock.calls[0]![0].select).toMatchObject({ amount: true });
  });

  it('ne resout aucune categorie quand rien ne matche', async () => {
    const txRows: TxRow[] = [{ id: 't1', label: 'CBAEURXGQJATOU', categoryId: null, amount: -20 }];
    const { svc, prisma } = makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(1);
    expect(res.categorized).toBe(0);
    expect(res.byCategory).toEqual({});
    expect(prisma.category.findMany).not.toHaveBeenCalled();
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * The tree the tests below file into, and the merchant they file.
 *
 * `RELAY` is the owner's own case: two shapes of label for one newsagent, and three
 * more of its lines sitting uncategorized behind the one being filed.
 */
const OFFER_CATS: CatRow[] = [
  { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
  { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
  { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
  { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
];

describe('TransactionsService.ruleSuggestion', () => {
  const rows: TxRow[] = [
    // The one being filed, still uncategorized in the database: the reader has picked a
    // category in the form and not pressed Save.
    { id: 't1', label: 'CARTE 05/09/25 RELAY 4 CB*0000', categoryId: null, amount: -3.2 },
    { id: 't2', label: 'CB 481203SC RELAY FACT 280419', categoryId: null, amount: -2.1 },
    { id: 't3', label: 'CARTE 11/10/25 RELAY 7 CB*0000', categoryId: null, amount: -4.9 },
    { id: 't4', label: 'CB RELAY FACT 090525', categoryId: null, amount: -1.8 },
    // Already filed, by the reader or by a rule. It is not the offer's to count and not
    // the offer's to touch.
    { id: 't5', label: 'CARTE 02/02/25 RELAY 4 CB*0000', categoryId: 'c-alim', amount: -2.4 },
    { id: 't6', label: 'CB MONOPRIX FACT 010225', categoryId: null, amount: -42 },
  ];

  it('propose le commercant du libelle et compte les autres lignes non categorisees', async () => {
    const { svc } = makeService(rows, OFFER_CATS);
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });

    expect(res.pattern).toBe('RELAY');
    // t2, t3 and t4. Not t1, which is the row on screen, and not t5, which is filed.
    expect(res.otherUncategorized).toBe(3);
    expect(res.existingRule).toBeNull();
  });

  it("ne compte pas l'operation en cours de classement", async () => {
    const { svc } = makeService(rows, OFFER_CATS);
    const withExclusion = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });
    const without = await svc.ruleSuggestion('u1', { label: 'CARTE 05/09/25 RELAY 4 CB*0000' });
    expect(without.otherUncategorized).toBe(withExclusion.otherUncategorized + 1);
  });

  it('suit le motif que le lecteur a corrige', async () => {
    const { svc } = makeService(rows, OFFER_CATS);
    // Narrowed by hand to the second shape only: one row, not three.
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      pattern: 'RELAY FACT 090525',
      excludeId: 't1',
    });
    expect(res.pattern).toBe('RELAY FACT 090525');
    expect(res.otherUncategorized).toBe(1);
  });

  it('nomme la regle qui porte deja ce motif, sans en proposer une seconde', async () => {
    const { svc } = makeService(rows, OFFER_CATS, [{ pattern: 'relay', categoryId: 'c-resto' }]);
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });
    // Folded before comparison, so `relay` and `RELAY` are the one rule the matcher
    // sees them as.
    expect(res.existingRule).toMatchObject({
      pattern: 'relay',
      categoryName: 'Restaurants et bars',
      parentName: 'Loisirs et sorties',
    });
  });

  it("n'offre rien quand le libelle ne porte aucun commercant", async () => {
    const { svc } = makeService(rows, OFFER_CATS);
    const res = await svc.ruleSuggestion('u1', { label: 'CARTE 05/09/25 CB*0000' });
    expect(res).toEqual({ pattern: null, otherUncategorized: 0, existingRule: null });
  });
});

describe('TransactionsService.autoCategorize, narrowed to one pattern', () => {
  const rows: TxRow[] = [
    { id: 't2', label: 'CB 481203SC RELAY FACT 280419', categoryId: null, amount: -2.1 },
    { id: 't3', label: 'CARTE 11/10/25 RELAY 7 CB*0000', categoryId: null, amount: -4.9 },
    { id: 't4', label: 'CB RELAY FACT 090525', categoryId: null, amount: -1.8 },
    { id: 't5', label: 'CARTE 02/02/25 RELAY 4 CB*0000', categoryId: 'c-alim', amount: -2.4 },
    // Uncategorized and matched by the GENERIC ruleset, which is exactly what must not
    // be swept along: the reader asked about one merchant.
    { id: 't6', label: 'CB MONOPRIX FACT 010225', categoryId: null, amount: -42 },
  ];

  it('ne classe que les operations du motif demande', async () => {
    const { svc, prisma } = makeService(rows, OFFER_CATS, [
      { pattern: 'RELAY', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'RELAY' });

    expect(res.scanned).toBe(3);
    expect(res.categorized).toBe(3);
    expect(res.byCategory).toEqual({ 'Loisirs et sorties > Restaurants et bars': 3 });
    const touched = prisma.transaction.updateMany.mock.calls.flatMap(
      (c) => c[0]!.where.id.in as string[],
    );
    expect(touched.sort()).toEqual(['t2', 't3', 't4']);
  });

  /**
   * The line this feature is not allowed to cross.
   *
   * A row that already carries a category was filed by the reader or by a rule they
   * wrote, and re-filing it from an offer about a different row is how a categorization
   * feature stops being believed. Held here on the narrowed run and on the whole-account
   * one alike, and by naming the row rather than by reading the `where` clause: the
   * narrowing happens in the application, so a `where` that looked right would prove
   * nothing about what the filter went on to do.
   */
  it('ne touche jamais une operation qui porte deja une categorie', async () => {
    for (const opts of [{ pattern: 'RELAY' }, {}, { pattern: 'relay' }]) {
      const { svc, prisma } = makeService(rows, OFFER_CATS, [
        { pattern: 'RELAY', categoryId: 'c-resto' },
      ]);
      await svc.autoCategorize('u1', opts);
      const touched = prisma.transaction.updateMany.mock.calls.flatMap(
        (c) => c[0]!.where.id.in as string[],
      );
      expect(touched).not.toContain('t5');
    }
  });

  it('plie les accents et la casse du motif comme le fait le moteur', async () => {
    const accented: TxRow[] = [
      { id: 'a1', label: 'CB Chez Léa Café FACT 010121', categoryId: null, amount: -12 },
    ];
    const { svc } = makeService(accented, OFFER_CATS, [
      { pattern: 'CHEZ LEA CAFE', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'chez lea cafe' });
    expect(res.categorized).toBe(1);
  });

  it('un motif qui ne correspond a rien ne classe rien', async () => {
    const { svc, prisma } = makeService(rows, OFFER_CATS, [
      { pattern: 'RELAY', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'MANUCURIST' });
    expect(res).toMatchObject({ scanned: 0, categorized: 0, byCategory: {} });
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * What the reader is actually promised: file a merchant once and the next statement
 * files itself.
 *
 * The rule created from the offer is an ordinary CategoryRule row, so the operation that
 * arrives next month is filed by the run the Categories page has always offered, with no
 * second mechanism anywhere. This test is the whole claim in one place: derive the
 * pattern from the label the reader filed, store it as `createRule` would, then let a
 * label the reader has never seen arrive and be filed.
 */
describe('the merchant filed once, on the next import', () => {
  it('classe une nouvelle operation du meme commercant sans rien demander', async () => {
    const filedByHand = 'CARTE 05/09/25 RELAY 4 CB*0000';
    const pattern = suggestMerchantPattern(filedByHand);
    expect(pattern).toBe('RELAY');

    // The statement that lands next month: a shape of label the account has never
    // carried, uncategorized as every imported row is.
    const imported: TxRow[] = [
      { id: 'new1', label: 'CB 998877XY RELAY FACT 010226', categoryId: null, amount: -3.6 },
      { id: 'new2', label: 'CARTE 03/02/26 RELAY 4 CB*0000', categoryId: null, amount: -2.9 },
      { id: 'new3', label: 'CB LA BINOUZE FACT 020226', categoryId: null, amount: -18 },
    ];
    const { svc, prisma } = makeService(imported, OFFER_CATS, [
      { pattern: pattern!, categoryId: 'c-resto' },
    ]);

    // The ordinary whole-account run, the one the Categories page button posts.
    const res = await svc.autoCategorize('u1');
    expect(res.byCategory['Loisirs et sorties > Restaurants et bars']).toBe(2);
    const touched = prisma.transaction.updateMany.mock.calls.flatMap(
      (c) => c[0]!.where.id.in as string[],
    );
    expect(touched.sort()).toEqual(['new1', 'new2']);
  });
});
