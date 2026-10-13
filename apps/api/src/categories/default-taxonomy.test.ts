import { describe, expect, it } from 'vitest';
import { LOCALES } from '@badlen/shared';
import {
  DEFAULT_SUB_CATEGORY_NAMES,
  DEFAULT_TAXONOMY,
  INCOME_CATEGORIES,
  NON_EXPENSE_KEYS,
  defaultName,
  seedDefaultCategories,
  seedKeyOf,
} from './default-taxonomy';
import { NON_EXPENSE_CATEGORIES } from './default-taxonomy';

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
describe.each(LOCALES)('the default category tree, in %s', (locale) => {
  it('carries no duplicate name among the parents', () => {
    const names = DEFAULT_TAXONOMY.map((n) => n.name[locale]);
    expect(names).toEqual([...new Set(names)]);
  });

  it('carries no duplicate name among the children of one parent', () => {
    for (const node of DEFAULT_TAXONOMY) {
      const children = (node.children ?? []).map((c) => c.name[locale]);
      expect([node.key, children]).toEqual([node.key, [...new Set(children)]]);
    }
  });

  it('never gives a child the name of a parent', () => {
    // A child named like a top-level category reads as that category in every
    // place that shows the leaf name alone, so the two would be told apart by
    // nothing the reader can see.
    const parents = new Set(DEFAULT_TAXONOMY.map((n) => n.name[locale]));
    const clashes = DEFAULT_TAXONOMY.flatMap((n) => n.children ?? [])
      .map((c) => c.name[locale])
      .filter((name) => parents.has(name));
    expect(clashes).toEqual([]);
  });

  it('names every node, with no stray space at either end', () => {
    // A language added to the record and left half filled seeds an account with empty
    // category names, which no screen can show and no rename undoes.
    const named = [...DEFAULT_TAXONOMY, ...DEFAULT_TAXONOMY.flatMap((n) => n.children ?? [])];
    expect(named.filter((n) => n.name[locale] !== n.name[locale].trim()).map((n) => n.key)).toEqual(
      [],
    );
    expect(named.filter((n) => n.name[locale] === '').map((n) => n.key)).toEqual([]);
  });
});

describe('the default category tree', () => {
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
 * The seed keys, which are the identity every rule and every exclusion names.
 *
 * Two of the three things below would corrupt data rather than fail: a key written twice
 * means two categories claiming one row of `@@unique([userId, seedKey])`, so the second
 * one is simply not seeded, and an empty key means a category the ruleset can find only
 * by its label again. The third is the one worth reading twice: a key is derived from
 * the name it was born with, once, on the day it is written, and nothing checks it
 * against that name afterwards, because that check is the link this column exists to
 * cut. Renaming a default name is free. Changing a key below is a data migration.
 */
describe('the seed keys of the tree', () => {
  const keys = DEFAULT_TAXONOMY.flatMap((n) => [
    n.key,
    ...(n.children ?? []).map((c) => seedKeyOf(n.key, c.key)),
  ]);

  it('gives every category of the tree one, and none of them twice', () => {
    expect(keys.length).toBe(
      DEFAULT_TAXONOMY.length + DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []).length,
    );
    expect(keys).toEqual([...new Set(keys)]);
  });

  it('holds nothing a URL, a query or a reader would have to escape', () => {
    // Slugs, so a key can be read in a rule table, in a log line and in a database row
    // without quoting. The slash is the one separator, and it separates the two levels.
    expect(
      keys.filter((k) => !/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)?$/.test(k)),
    ).toEqual([]);
  });

  it('answers a name for every one of them, in every language, and refuses a key the tree lost', () => {
    for (const locale of LOCALES) {
      for (const node of DEFAULT_TAXONOMY) {
        expect([node.key, defaultName(locale, node.key)]).toEqual([node.key, node.name[locale]]);
        for (const child of node.children ?? []) {
          expect([child.key, defaultName(locale, node.key, child.key)]).toEqual([
            child.key,
            child.name[locale],
          ]);
        }
      }
    }
    // A key the tree no longer carries is a ruleset and a tree out of step, and the only
    // callers are holding a key the tree gave them. Answering a made-up name there would
    // file operations under a category nobody wrote, so it raises instead.
    expect(() => defaultName('fr', 'logement-ancien-nom')).toThrow(/logement-ancien-nom/);
    expect(() => defaultName('fr', 'logement', 'energie-ancienne')).toThrow(
      /logement\/energie-ancienne/,
    );
  });

  it('is what the non-expense exclusion names', () => {
    // The two families that are moves and not spending are excluded by key, so a reader
    // renaming `Mouvements internes` does not turn their own transfers into spending.
    const parents = new Set(DEFAULT_TAXONOMY.map((n) => n.key));
    expect([...NON_EXPENSE_KEYS].filter((k) => !parents.has(k))).toEqual([]);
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
    expect([...INCOME_CATEGORIES]).toEqual(['revenus', 'revenus-du-patrimoine', 'remboursements']);
  });

  it('names parents of the tree, never children', () => {
    const parents = new Set(DEFAULT_TAXONOMY.map((n) => n.key));
    expect([...INCOME_CATEGORIES].filter((k) => !parents.has(k))).toEqual([]);
  });

  it('is disjoint from the categories that are neither income nor expense', () => {
    // A savings deposit is negative and taking the money back off is positive, so a sign
    // guard built on the non-expense families would refuse half of what it files. The two
    // sets answer different questions and must not be merged.
    expect([...INCOME_CATEGORIES].filter((k) => NON_EXPENSE_KEYS.has(k))).toEqual([]);
    const names = LOCALES.flatMap((locale) =>
      [...INCOME_CATEGORIES].map((k) => defaultName(locale, k)),
    );
    expect(names.filter((n) => NON_EXPENSE_CATEGORIES.has(n))).toEqual([]);
  });
});

describe.each(LOCALES)('seeding the default tree, in %s', (locale) => {
  /** Records what is written, and answers the one read with the parents written so far. */
  function recordingCategory() {
    const rows: {
      id: string;
      userId: string;
      name: string;
      parentId: string | null;
      seedKey: string | null;
    }[] = [];
    let n = 0;
    return {
      rows,
      createMany: ({
        data,
      }: {
        data: { userId: string; name: string; parentId?: string | null; seedKey?: string | null }[];
      }) => {
        for (const d of data) rows.push({ id: `cat-${n++}`, parentId: null, seedKey: null, ...d });
        return Promise.resolve({ count: data.length });
      },
      findMany: ({ where }: { where: { userId: string; parentId: null } }) =>
        Promise.resolve(
          rows
            .filter((r) => r.userId === where.userId && r.parentId === null)
            .map((r) => ({ id: r.id, name: r.name, seedKey: r.seedKey })),
        ),
    };
  }

  it('hangs every child from its own parent', async () => {
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1', locale);

    const idByKey = new Map(cat.rows.filter((r) => !r.parentId).map((r) => [r.seedKey, r.id]));
    for (const node of DEFAULT_TAXONOMY) {
      for (const child of node.children ?? []) {
        const key = seedKeyOf(node.key, child.key);
        const written = cat.rows.filter((r) => r.seedKey === key);
        expect([key, written.map((r) => [r.name, r.parentId])]).toEqual([
          key,
          [[child.name[locale], idByKey.get(node.key)]],
        ]);
      }
    }
  });

  it('leaves no sub-category the badge would read as one the reader made', async () => {
    // The badge counts children whose name the seeding never wrote. If this list and
    // the tree ever drift apart, a name the seeding does write falls outside it and
    // the badge is handed to an account that has done nothing to earn it.
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1', locale);
    const written = cat.rows.filter((r) => r.parentId).map((r) => r.name);
    expect(written.filter((n) => !DEFAULT_SUB_CATEGORY_NAMES.includes(n))).toEqual([]);
    // The list holds every language's name, since it is asked whether a name was ever
    // handed out and not which language this account was seeded in.
    expect(written.length * LOCALES.length).toBe(DEFAULT_SUB_CATEGORY_NAMES.length);
  });

  it('writes every name of the tree and nothing else', async () => {
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1', locale);
    const expected =
      DEFAULT_TAXONOMY.length + DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []).length;
    expect(cat.rows.length).toBe(expected);
    expect(cat.rows.every((r) => r.userId === 'u1')).toBe(true);
  });

  it('writes a seed key on every row it lays down', async () => {
    // The whole point of the column: a category that comes out of the seeding without
    // one is a category the ruleset can only find again by its label, which is the link
    // a rename breaks.
    const cat = recordingCategory();
    await seedDefaultCategories(cat, 'u1', locale);
    expect(cat.rows.filter((r) => !r.seedKey).map((r) => r.name)).toEqual([]);
  });
});
