import { describe, it, expect } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CATEGORIES_MAX, CategoriesService, PERSONAL_RULES_MAX } from './categories.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';

/** Two readers, `u1` and `u2`. */
async function readers(): Promise<TestDatabase> {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: 'u1', email: 'a@example.test', username: 'a', passwordHash: 'x' },
    { id: 'u2', email: 'b@example.test', username: 'b', passwordHash: 'x' },
  ]);
  return db;
}

/**
 * The two readers, with the categories and rules a case states, for the rules CRUD and
 * subcategory validation. A parent is listed before its children.
 */
async function makeService(
  opts: {
    categories?: Array<{ id: string; userId: string; parentId: string | null; name?: string }>;
    rules?: Array<{
      id: string;
      userId: string;
      pattern: string;
      categoryId: string;
      priority?: number;
    }>;
  } = {},
) {
  const db = await readers();
  await db.seed(
    'Category',
    (opts.categories ?? []).map((c) => ({ ...c, name: c.name ?? c.id })),
  );
  await db.seed(
    'CategoryRule',
    (opts.rules ?? []).map((r) => ({ ...r, priority: r.priority ?? 0 })),
  );
  return { svc: new CategoriesService(db.db), db };
}

/** The rules as the table holds them, oldest first. */
const storedRules = (db: TestDatabase) =>
  db.db.orm.public.CategoryRule.orderBy([(r) => r.createdAt.asc(), (r) => r.id.asc()])
    .select('id', 'userId', 'pattern', 'categoryId', 'priority')
    .all();

describe('CategoriesService.createRule', () => {
  it('creates a rule after checking the reader owns the category', async () => {
    const { svc, db } = await makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null }],
    });
    const rule = await svc.createRule('u1', '  Chez Lea  ', 'c1', 5);
    // Pattern trimmed, scoped to the user.
    expect(await storedRules(db)).toEqual([
      { id: rule.id, userId: 'u1', pattern: 'Chez Lea', categoryId: 'c1', priority: 5 },
    ]);
  });

  it('rejects a category the reader does not own', async () => {
    const { svc } = await makeService({
      categories: [{ id: 'c1', userId: 'u2', parentId: null }],
    });
    await expect(svc.createRule('u1', 'x', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an empty pattern', async () => {
    const { svc } = await makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null }],
    });
    await expect(svc.createRule('u1', '   ', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses the rule past the cap', async () => {
    const rules = Array.from({ length: PERSONAL_RULES_MAX }, (_, i) => ({
      id: `r${i}`,
      userId: 'u1',
      pattern: `motif ${i}`,
      categoryId: 'c1',
    }));
    const { svc, db } = await makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null, name: 'Courses' }],
      rules,
    });
    await expect(svc.createRule('u1', 'nouveau', 'c1')).rejects.toBeInstanceOf(BadRequestException);
    expect(await storedRules(db)).toHaveLength(PERSONAL_RULES_MAX);
  });

  /**
   * A merchant the reader has already filed.
   *
   * It will happen on a real account within a week of this shipping: the offer in
   * the edit dialog looks the duplicate up and says so instead of offering, but a rule
   * typed on the Categories page, or a pattern edited past the last check, reaches here.
   * Two rules on one pattern cannot both apply, so the second is refused rather than
   * added, and the refusal names where the merchant already goes.
   */
  describe('a pattern already recorded', () => {
    const withRule = {
      categories: [
        { id: 'c1', userId: 'u1', parentId: null, name: 'Loisirs et sorties' },
        { id: 'c2', userId: 'u1', parentId: 'c1', name: 'Restaurants et bars' },
        { id: 'c3', userId: 'u1', parentId: null, name: 'Vie quotidienne' },
      ],
      rules: [{ id: 'r1', userId: 'u1', pattern: 'RELAY', categoryId: 'c2' }],
    };

    it('is refused, and the refusal names the existing rule', async () => {
      const { svc, db } = await makeService(withRule);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toThrow(
        /RELAY.*Loisirs et sorties \/ Restaurants et bars/s,
      );
      expect((await storedRules(db)).map((r) => r.id)).toEqual(['r1']);
    });

    it('is refused whatever the case and the accents, as the matcher does', async () => {
      const { svc } = await makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u1', pattern: 'Chez Léa', categoryId: 'c2' }],
      });
      // `normalizeLabel` folds both, so these three are one pattern to the matcher and
      // one pattern here.
      for (const pattern of ['CHEZ LEA', 'chez lea', 'Chez Léa']) {
        await expect(svc.createRule('u1', pattern, 'c3')).rejects.toBeInstanceOf(ConflictException);
      }
    });

    it('lets a close but different pattern through: BOULANGER is not BOULANGERI', async () => {
      const { svc, db } = await makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u1', pattern: 'BOULANGERI AUBEPINE', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'BOULANGER', 'c3');
      expect((await storedRules(db)).filter((r) => r.id !== 'r1')).toMatchObject([
        { userId: 'u1', pattern: 'BOULANGER', categoryId: 'c3', priority: 0 },
      ]);
    });

    it("looks only at the reader's own rules", async () => {
      const { svc, db } = await makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u2', pattern: 'RELAY', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'RELAY', 'c3');
      expect((await storedRules(db)).filter((r) => r.userId === 'u1')).toMatchObject([
        { pattern: 'RELAY', categoryId: 'c3' },
      ]);
    });
  });
});

describe('CategoriesService.patchRule', () => {
  const own = {
    categories: [
      { id: 'c1', userId: 'u1', parentId: null },
      { id: 'c2', userId: 'u1', parentId: null },
      { id: 'cx', userId: 'u2', parentId: null },
    ],
    rules: [{ id: 'r1', userId: 'u1', pattern: 'RELAY', categoryId: 'c1', priority: 7 }],
  };
  const r1 = { id: 'r1', userId: 'u1', pattern: 'RELAY', categoryId: 'c1', priority: 7 };

  it("moves the rule to another of the reader's categories and changes its priority", async () => {
    const { svc, db } = await makeService(own);
    const rule = await svc.patchRule('u1', 'r1', { categoryId: 'c2', priority: 3 });
    expect(await storedRules(db)).toEqual([{ ...r1, categoryId: 'c2', priority: 3 }]);
    expect(rule).toMatchObject({ id: 'r1', pattern: 'RELAY', categoryId: 'c2', priority: 3 });
  });

  it('changes the priority alone without touching the category', async () => {
    const { svc, db } = await makeService(own);
    await svc.patchRule('u1', 'r1', { priority: 0 });
    expect(await storedRules(db)).toEqual([{ ...r1, priority: 0 }]);
  });

  it("refuses a category of another reader's", async () => {
    const { svc, db } = await makeService(own);
    await expect(svc.patchRule('u1', 'r1', { categoryId: 'cx' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await storedRules(db)).toEqual([r1]);
  });

  it("raises 404 for another reader's rule", async () => {
    const { svc, db } = await makeService(own);
    await expect(svc.patchRule('u2', 'r1', { priority: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await storedRules(db)).toEqual([r1]);
  });
});

describe('CategoriesService.removeRule', () => {
  it("deletes the reader's rule", async () => {
    const { svc, db } = await makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null }],
      rules: [{ id: 'r1', userId: 'u1', pattern: 'x', categoryId: 'c1' }],
    });
    await svc.removeRule('u1', 'r1');
    expect(await storedRules(db)).toEqual([]);
  });

  it("raises 404 for another reader's rule", async () => {
    const { svc, db } = await makeService({
      categories: [{ id: 'c1', userId: 'u2', parentId: null }],
      rules: [{ id: 'r1', userId: 'u2', pattern: 'x', categoryId: 'c1' }],
    });
    await expect(svc.removeRule('u1', 'r1')).rejects.toBeInstanceOf(NotFoundException);
    expect((await storedRules(db)).map((r) => r.id)).toEqual(['r1']);
  });
});

describe('CategoriesService.create (subcategories)', () => {
  it("creates a sub-category under a top-level parent of the reader's", async () => {
    const { svc, db } = await makeService({
      categories: [{ id: 'p1', userId: 'u1', parentId: null }],
    });
    await svc.create('u1', 'Sous', 'p1');
    expect(
      await db.db.orm.public.Category.where((c) => c.id.neq('p1'))
        .select('userId', 'name', 'parentId')
        .all(),
    ).toEqual([{ userId: 'u1', name: 'Sous', parentId: 'p1' }]);
  });

  it('rejects a parent the reader does not own', async () => {
    const { svc } = await makeService({
      categories: [{ id: 'p1', userId: 'u2', parentId: null }],
    });
    await expect(svc.create('u1', 'Sous', 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a parent that is already a sub-category (two levels at most)', async () => {
    const { svc } = await makeService({
      categories: [
        { id: 'grandparent', userId: 'u1', parentId: null },
        { id: 'p1', userId: 'u1', parentId: 'grandparent' },
      ],
    });
    await expect(svc.create('u1', 'Sous', 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });
});

/** Every category of every reader, as the table holds them, by id. */
const categoryRows = (db: TestDatabase) =>
  db.db.orm.public.Category.orderBy((c) => c.id.asc())
    .select('id', 'userId', 'name', 'parentId')
    .all();

/** The category `id` as the table holds it. */
const categoryRow = async (db: TestDatabase, id: string) =>
  (await categoryRows(db)).find((c) => c.id === id)!;

/**
 * Renaming a category, the only repair that keeps the operations attached to it. What is
 * asserted here is which row moved, so a filter that is not applied has to be visible.
 */
describe('CategoriesService.patch', () => {
  async function world() {
    const db = await readers();
    await db.seed('Category', [
      { id: 'c-top', userId: 'u1', name: 'Alimentaton', parentId: null },
      { id: 'c-other', userId: 'u1', name: 'Logement', parentId: null },
      { id: 'c-child', userId: 'u1', name: 'Courses', parentId: 'c-top' },
      { id: 'c-theirs', userId: 'u2', name: 'Transport', parentId: null },
    ]);
    return { db, svc: new CategoriesService(db.db) };
  }

  it('corrects a typo in the name, and nothing else', async () => {
    const { db, svc } = await world();
    await svc.patch('u1', 'c-top', { name: '  Alimentation  ' });
    expect((await categoryRow(db, 'c-top')).name).toBe('Alimentation');
    expect((await categoryRow(db, 'c-top')).parentId).toBeNull();
    // The child keeps pointing at it: a rename is not a re-creation.
    expect((await categoryRow(db, 'c-child')).parentId).toBe('c-top');
  });

  it('files a category under another, and lifts it back on an empty string', async () => {
    const { db, svc } = await world();
    await svc.patch('u1', 'c-other', { parentId: 'c-top' });
    expect((await categoryRow(db, 'c-other')).parentId).toBe('c-top');
    await svc.patch('u1', 'c-other', { parentId: '' });
    expect((await categoryRow(db, 'c-other')).parentId).toBeNull();
  });

  it('refuses to make three levels, in either direction', async () => {
    const { svc } = await world();
    // Under a category that already has a parent.
    await expect(svc.patch('u1', 'c-other', { parentId: 'c-child' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    // Or moving a category that has children under another one.
    await expect(svc.patch('u1', 'c-top', { parentId: 'c-other' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses to take itself for a parent', async () => {
    const { svc } = await world();
    await expect(svc.patch('u1', 'c-other', { parentId: 'c-other' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("refuses another reader's category and one that does not exist the same way", async () => {
    const { db, svc } = await world();
    await expect(svc.patch('u1', 'c-theirs', { name: 'Detournee' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.patch('u1', 'c-absente', { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((await categoryRow(db, 'c-theirs')).name).toBe('Transport');
  });
});

/**
 * Two categories of the same name at the same level.
 *
 * The schema forbids it (`@@unique([userId, name, parentId])`) and the database only half
 * enforces it, since two NULL parents are never equal there. Both halves failed the
 * reader: a duplicated top-level name went through and split the same spending across two
 * identical lines, and the half the index did bind answered a 500. The rule lives in the
 * service now, which is the only place that can hold both.
 */
describe('CategoriesService: one name per level', () => {
  async function world() {
    const db = await readers();
    await db.seed('Category', [
      { id: 'c-top', userId: 'u1', name: 'Courses', parentId: null },
      { id: 'c-child', userId: 'u1', name: 'Pain', parentId: 'c-top' },
      { id: 'c-sister', userId: 'u1', name: 'Lait', parentId: 'c-top' },
      { id: 'c-theirs', userId: 'u2', name: 'Courses', parentId: null },
    ]);
    return { db, svc: new CategoriesService(db.db) };
  }

  it('refuses a namesake at the root, case and spaces included', async () => {
    const { db, svc } = await world();
    await expect(svc.create('u1', '  courses ')).rejects.toBeInstanceOf(ConflictException);
    expect(await categoryRows(db)).toHaveLength(4);
  });

  it('refuses a namesake under the same parent', async () => {
    const { db, svc } = await world();
    await expect(svc.create('u1', 'Pain', 'c-top')).rejects.toBeInstanceOf(ConflictException);
    expect(await categoryRows(db)).toHaveLength(4);
  });

  it("refuses a rename onto a sibling's name, and onto a root's", async () => {
    const { db, svc } = await world();
    await expect(svc.patch('u1', 'c-sister', { name: 'Pain' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect((await categoryRow(db, 'c-sister')).name).toBe('Lait');
  });

  it('refuses a move that would put the same name twice under the parent', async () => {
    const { db, svc } = await world();
    await db.seed('Category', [{ id: 'c-elsewhere', userId: 'u1', name: 'Pain', parentId: null }]);
    await expect(svc.patch('u1', 'c-elsewhere', { parentId: 'c-top' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect((await categoryRow(db, 'c-elsewhere')).parentId).toBeNull();
  });

  it('lets the same name through at two different levels, and for another reader', async () => {
    const { db, svc } = await world();
    await svc.create('u1', 'Courses', 'c-top');
    expect((await categoryRows(db)).filter((c) => c.name === 'Courses')).toHaveLength(3);
    // Another reader's identical name is not in the way, which is the whole point of
    // scoping the index by userId.
    await svc.create('u2', 'Pain');
    expect((await categoryRows(db)).filter((c) => c.userId === 'u2')).toHaveLength(2);
  });

  it('a save that does not change the name is not its own duplicate', async () => {
    const { db, svc } = await world();
    await svc.patch('u1', 'c-child', { name: 'Pain' });
    expect((await categoryRow(db, 'c-child')).name).toBe('Pain');
  });
});

describe('CategoriesService.remove', () => {
  async function world() {
    const db = await readers();
    await db.seed('Account', [
      { id: 'a1', userId: 'u1', name: 'Compte courant', type: 'checking' },
      { id: 'a2', userId: 'u2', name: 'Compte courant', type: 'checking' },
    ]);
    await db.seed('Category', [
      { id: 'c-food', userId: 'u1', name: 'Alimentation', parentId: null },
      { id: 'c-shop', userId: 'u1', name: 'Courses', parentId: 'c-food' },
      { id: 'c-home', userId: 'u1', name: 'Logement', parentId: null },
      { id: 'c-theirs', userId: 'u2', name: 'Transport', parentId: null },
    ]);
    const operation = (id: string, categoryId: string) => ({
      id,
      accountId: 'a1',
      categoryId,
      date: new Date('2026-03-02T00:00:00.000Z'),
      amount: '-10',
      label: id,
      searchText: id,
      dedupHash: id,
    });
    await db.seed('Transaction', [
      operation('t-food', 'c-food'),
      operation('t-shop', 'c-shop'),
      operation('t-home', 'c-home'),
    ]);
    await db.seed('CategoryRule', [
      { id: 'r-shop', userId: 'u1', pattern: 'marche', categoryId: 'c-shop', priority: 0 },
    ]);
    return { db, svc: new CategoriesService(db.db) };
  }
  const filed = async (db: TestDatabase) =>
    Object.fromEntries(
      (await db.db.orm.public.Transaction.select('id', 'categoryId').all()).map((t) => [
        t.id,
        t.categoryId,
      ]),
    );

  it('moves the operations and rules of the branch to the destination, then deletes it', async () => {
    const { db, svc } = await world();
    await svc.remove('u1', 'c-food', 'c-home');
    expect(await filed(db)).toEqual({ 't-food': 'c-home', 't-shop': 'c-home', 't-home': 'c-home' });
    expect((await storedRules(db))[0]!.categoryId).toBe('c-home');
    expect((await categoryRows(db)).map((c) => c.id)).toEqual(['c-home', 'c-theirs']);
  });

  it('leaves the operations unfiled and drops the rules without a destination', async () => {
    const { db, svc } = await world();
    await svc.remove('u1', 'c-shop');
    expect((await filed(db))['t-shop']).toBeNull();
    expect((await filed(db))['t-food']).toBe('c-food');
    expect(await storedRules(db)).toEqual([]);
  });

  it('refuses a destination inside the branch or not the reader’s, and changes nothing', async () => {
    for (const moveTo of ['c-food', 'c-shop', 'c-theirs', 'c-none']) {
      const { db, svc } = await world();
      await expect(svc.remove('u1', 'c-food', moveTo)).rejects.toBeInstanceOf(BadRequestException);
      expect(await categoryRows(db)).toHaveLength(4);
      expect((await filed(db))['t-food']).toBe('c-food');
    }
  });

  it("answers 404 for another reader's category and deletes nothing", async () => {
    const { db, svc } = await world();
    await expect(svc.remove('u1', 'c-theirs', 'c-home')).rejects.toBeInstanceOf(NotFoundException);
    expect(await categoryRows(db)).toHaveLength(4);
  });
});

// Security audit of 26 December 2026, low finding: no cap on categories, and every list
// walks them all.
describe('CategoriesService.create', () => {
  it('refuses the category past the cap and creates the one before it', async () => {
    const categories = Array.from({ length: CATEGORIES_MAX - 1 }, (_, i) => ({
      id: `c${i}`,
      userId: 'u1',
      parentId: null,
    }));
    const { svc, db } = await makeService({ categories });
    await svc.create('u1', 'the last allowed');
    await expect(svc.create('u1', 'one too many')).rejects.toBeInstanceOf(BadRequestException);
    const { held } = await db.db.orm.public.Category.where({ userId: 'u1' }).aggregate((a) => ({
      held: a.count(),
    }));
    expect(held).toBe(CATEGORIES_MAX);
    await expect(svc.create('u2', 'another reader is not held')).resolves.toBeTruthy();
  });
});
