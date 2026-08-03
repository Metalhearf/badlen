import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUB_CATEGORY_NAMES,
  DEFAULT_TAXONOMY,
  INCOME_CATEGORIES,
  seedDefaultCategories,
} from './default-taxonomy';
import { NON_EXPENSE_CATEGORIES } from './categories.service';

/**
 * The shape the tree has to keep, and the two ways a written-out list of a hundred
 * names goes wrong: a name typed twice, and a name typed once but in the wrong place.
 *
 * `@@unique([userId, name, parentId])` catches the first only among siblings, and
 * only when PostgreSQL compares the parent, which it does not do for two top-level
 * rows (NULL is never equal to NULL). So a duplicated parent name would be written
 * twice without a word, and the reader would get two identical lines each carrying
 * part of the same spending. This test is the half the index cannot hold.
 */
describe('the default category tree', () => {
  it('carries no duplicate name among the parents', () => {
    const names = DEFAULT_TAXONOMY.map((n) => n.name);
    expect(names).toEqual([...new Set(names)]);
  });

  it('carries no duplicate name among the children of one parent', () => {
    for (const node of DEFAULT_TAXONOMY) {
      const children = node.children ?? [];
      expect([node.name, children]).toEqual([node.name, [...new Set(children)]]);
    }
  });

  it('never gives a child the name of a parent', () => {
    // A child named like a top-level category reads as that category in every
    // place that shows the leaf name alone, so the two would be told apart by
    // nothing the reader can see.
    const parents = new Set(DEFAULT_TAXONOMY.map((n) => n.name));
    const clashes = DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []).filter((c) => parents.has(c));
    expect(clashes).toEqual([]);
  });

  it('is two levels deep, and both of them are populated', () => {
    // Not an empty guard: the taxonomy is the point of the model's `parentId`, and
    // a seeding that quietly wrote a flat list would still pass every test above.
    expect(DEFAULT_TAXONOMY.length).toBeGreaterThan(15);
    const children = DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []);
    expect(children.length).toBeGreaterThan(80);
    expect(DEFAULT_TAXONOMY.filter((n) => (n.children?.length ?? 0) > 0).length).toBeGreaterThan(
      15,
    );
  });
});

/**
 * The income families, which the keyword ruleset holds to the sign of the amount.
 *
 * The set is derived from the `income` markers on the tree, so the two cannot fall out
 * of step. What is worth pinning is the other half: that the set holds the families the
 * "Recettes" section names and nothing else, and that it is not confused with
 * NON_EXPENSE_CATEGORIES, whose categories legitimately run both ways.
 */
describe('the income families of the tree', () => {
  it('holds the parents of the Recettes section, and only those', () => {
    expect([...INCOME_CATEGORIES]).toEqual(['Revenus', 'Revenus du patrimoine', 'Remboursements']);
  });

  it('names parents of the tree, never children', () => {
    const parents = new Set(DEFAULT_TAXONOMY.map((n) => n.name));
    expect([...INCOME_CATEGORIES].filter((n) => !parents.has(n))).toEqual([]);
  });

  it('is disjoint from the categories that are neither income nor expense', () => {
    // A savings deposit is negative and taking the money back off is positive, so a sign
    // guard built on NON_EXPENSE_CATEGORIES would refuse half of what it files. The two
    // sets answer different questions and must not be merged.
    const both = [...INCOME_CATEGORIES].filter((n) => NON_EXPENSE_CATEGORIES.has(n));
    expect(both).toEqual([]);
  });
});

describe('seeding the default tree', () => {
  /** Records what is written, and answers the one read with the parents written so far. */
  function recordingCategory() {
    const rows: { id: string; userId: string; name: string; parentId: string | null }[] = [];
    let n = 0;
    return {
      rows,
      createMany: ({
        data,
      }: {
        data: { userId: string; name: string; parentId?: string | null }[];
      }) => {
        for (const d of data) rows.push({ id: `cat-${n++}`, parentId: null, ...d });
        return Promise.resolve({ count: data.length });
      },
      findMany: ({ where }: { where: { userId: string; parentId: null } }) =>
        Promise.resolve(
          rows
            .filter((r) => r.userId === where.userId && r.parentId === null)
            .map((r) => ({ id: r.id, name: r.name })),
        ),
    };
  }

  it('hangs every child from its own parent', async () => {
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1');

    const idByName = new Map(cat.rows.filter((r) => !r.parentId).map((r) => [r.name, r.id]));
    for (const node of DEFAULT_TAXONOMY) {
      for (const child of node.children ?? []) {
        const written = cat.rows.filter((r) => r.name === child && r.parentId);
        expect([child, written.map((r) => r.parentId)]).toEqual([child, [idByName.get(node.name)]]);
      }
    }
  });

  it('leaves no sub-category the badge would read as one the reader made', async () => {
    // The badge counts children whose name the seeding never wrote. If this list and
    // the tree ever drift apart, a name the seeding does write falls outside it and
    // the badge is handed to an account that has done nothing to earn it.
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1');
    const written = cat.rows.filter((r) => r.parentId).map((r) => r.name);
    expect(written.filter((n) => !DEFAULT_SUB_CATEGORY_NAMES.includes(n))).toEqual([]);
    expect(written.length).toBe(DEFAULT_SUB_CATEGORY_NAMES.length);
  });

  it('writes every name of the tree and nothing else', async () => {
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1');
    const expected =
      DEFAULT_TAXONOMY.length + DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []).length;
    expect(cat.rows.length).toBe(expected);
    expect(cat.rows.every((r) => r.userId === 'u1')).toBe(true);
  });
});
