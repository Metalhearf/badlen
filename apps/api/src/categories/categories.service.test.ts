import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CategoriesService, PERSONAL_RULES_MAX } from './categories.service';
import { FakePrisma } from '../common/fake-prisma';

/**
 * Fake PrismaService for the rules CRUD and subcategory validation. findFirst
 * enforces the userId scope (returns null for another user's row), mirroring the
 * database `where` clause.
 */
function makeService(
  opts: {
    categories?: Array<{ id: string; userId: string; parentId: string | null; name?: string }>;
    rules?: Array<{ id: string; userId: string; pattern: string; categoryId: string }>;
  } = {},
) {
  const categories = opts.categories ?? [];
  const rules = opts.rules ?? [];
  const prisma = {
    category: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        return categories.find((c) => c.id === where.id && c.userId === where.userId) ?? null;
      }),
      findMany: vi.fn(async ({ where }: { where: { userId: string; parentId: string | null } }) =>
        categories.filter(
          (c) => c.userId === where.userId && (c.parentId ?? null) === where.parentId,
        ),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'cat-new',
        ...data,
      })),
    },
    categoryRule: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        return rules.find((r) => r.id === where.id && r.userId === where.userId) ?? null;
      }),
      // The reader's rules, with the category each files under: what the refusal of a
      // duplicate pattern names.
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) =>
        rules
          .filter((r) => r.userId === where.userId)
          .map((r) => {
            const cat = categories.find((c) => c.id === r.categoryId);
            return {
              pattern: r.pattern,
              category: {
                name: cat?.name ?? r.categoryId,
                parent: cat?.parentId
                  ? { name: categories.find((p) => p.id === cat.parentId)?.name ?? '' }
                  : null,
              },
            };
          }),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'rule-new',
        createdAt: new Date(),
        ...data,
      })),
      delete: vi.fn(async () => ({})),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
        const r = { ...rules.find((x) => x.id === where.id)!, priority: 0, ...data };
        return { ...r, category: { name: r.categoryId, parent: null } };
      }),
    },
  };
  return { svc: new CategoriesService(prisma as never), prisma };
}

describe('CategoriesService.createRule', () => {
  it('creates a rule after checking the reader owns the category', async () => {
    const { svc, prisma } = makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null }],
    });
    const rule = await svc.createRule('u1', '  Chez Lea  ', 'c1', 5);
    // Pattern trimmed, scoped to the user.
    expect(prisma.categoryRule.create).toHaveBeenCalledWith({
      data: { userId: 'u1', pattern: 'Chez Lea', categoryId: 'c1', priority: 5 },
    });
    expect(rule.id).toBe('rule-new');
  });

  it('rejects a category the reader does not own', async () => {
    const { svc } = makeService({
      categories: [{ id: 'c1', userId: 'u2', parentId: null }],
    });
    await expect(svc.createRule('u1', 'x', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an empty pattern', async () => {
    const { svc } = makeService({ categories: [{ id: 'c1', userId: 'u1', parentId: null }] });
    await expect(svc.createRule('u1', '   ', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses the rule past the cap', async () => {
    const rules = Array.from({ length: PERSONAL_RULES_MAX }, (_, i) => ({
      id: `r${i}`,
      userId: 'u1',
      pattern: `motif ${i}`,
      categoryId: 'c1',
    }));
    const { svc, prisma } = makeService({
      categories: [{ id: 'c1', userId: 'u1', parentId: null, name: 'Courses' }],
      rules,
    });
    await expect(svc.createRule('u1', 'nouveau', 'c1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.categoryRule.create).not.toHaveBeenCalled();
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
      const { svc, prisma } = makeService(withRule);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toThrow(
        /RELAY.*Loisirs et sorties \/ Restaurants et bars/s,
      );
      expect(prisma.categoryRule.create).not.toHaveBeenCalled();
    });

    it('is refused whatever the case and the accents, as the matcher does', async () => {
      const { svc } = makeService({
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
      const { svc, prisma } = makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u1', pattern: 'BOULANGERI AUBEPINE', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'BOULANGER', 'c3');
      expect(prisma.categoryRule.create).toHaveBeenCalledWith({
        data: { userId: 'u1', pattern: 'BOULANGER', categoryId: 'c3', priority: 0 },
      });
    });

    it("looks only at the reader's own rules", async () => {
      const { svc, prisma } = makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u2', pattern: 'RELAY', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'RELAY', 'c3');
      expect(prisma.categoryRule.create).toHaveBeenCalled();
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
    rules: [{ id: 'r1', userId: 'u1', pattern: 'RELAY', categoryId: 'c1' }],
  };

  it("moves the rule to another of the reader's categories and changes its priority", async () => {
    const { svc, prisma } = makeService(own);
    const rule = await svc.patchRule('u1', 'r1', { categoryId: 'c2', priority: 3 });
    expect(prisma.categoryRule.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' }, data: { categoryId: 'c2', priority: 3 } }),
    );
    expect(rule).toMatchObject({ id: 'r1', pattern: 'RELAY', categoryId: 'c2', priority: 3 });
  });

  it('changes the priority alone without touching the category', async () => {
    const { svc, prisma } = makeService(own);
    await svc.patchRule('u1', 'r1', { priority: 0 });
    expect(prisma.categoryRule.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { priority: 0 } }),
    );
  });

  it("refuses a category of another reader's", async () => {
    const { svc, prisma } = makeService(own);
    await expect(svc.patchRule('u1', 'r1', { categoryId: 'cx' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.categoryRule.update).not.toHaveBeenCalled();
  });

  it("raises 404 for another reader's rule", async () => {
    const { svc, prisma } = makeService(own);
    await expect(svc.patchRule('u2', 'r1', { priority: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.categoryRule.update).not.toHaveBeenCalled();
  });
});

describe('CategoriesService.removeRule', () => {
  it("deletes the reader's rule", async () => {
    const { svc, prisma } = makeService({
      rules: [{ id: 'r1', userId: 'u1', pattern: 'x', categoryId: 'c1' }],
    });
    await svc.removeRule('u1', 'r1');
    expect(prisma.categoryRule.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
  });

  it("raises 404 for another reader's rule", async () => {
    const { svc, prisma } = makeService({
      rules: [{ id: 'r1', userId: 'u2', pattern: 'x', categoryId: 'c1' }],
    });
    await expect(svc.removeRule('u1', 'r1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.categoryRule.delete).not.toHaveBeenCalled();
  });
});

describe('CategoriesService.create (subcategories)', () => {
  it("creates a sub-category under a top-level parent of the reader's", async () => {
    const { svc, prisma } = makeService({
      categories: [{ id: 'p1', userId: 'u1', parentId: null }],
    });
    await svc.create('u1', 'Sous', 'p1');
    expect(prisma.category.create).toHaveBeenCalledWith({
      data: { userId: 'u1', name: 'Sous', parentId: 'p1' },
    });
  });

  it('rejects a parent the reader does not own', async () => {
    const { svc } = makeService({ categories: [{ id: 'p1', userId: 'u2', parentId: null }] });
    await expect(svc.create('u1', 'Sous', 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a parent that is already a sub-category (two levels at most)', async () => {
    const { svc } = makeService({
      categories: [{ id: 'p1', userId: 'u1', parentId: 'grandparent' }],
    });
    await expect(svc.create('u1', 'Sous', 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });
});

/**
 * Renaming a category, the only repair that keeps the operations attached to it.
 *
 * Against the Prisma double that applies `where` (fake-prisma.ts) rather than the hand
 * fake above: what is asserted here is which row moved, so a filter that is not applied
 * has to be visible.
 */
describe('CategoriesService.patch', () => {
  function world() {
    const db = new FakePrisma();
    db.seed('category', [
      { id: 'c-top', userId: 'u1', name: 'Alimentaton', parentId: null },
      { id: 'c-other', userId: 'u1', name: 'Logement', parentId: null },
      { id: 'c-child', userId: 'u1', name: 'Courses', parentId: 'c-top' },
      { id: 'c-theirs', userId: 'u2', name: 'Transport', parentId: null },
    ]);
    return { db, svc: new CategoriesService(db.client()) };
  }
  const row = (db: FakePrisma, id: string) => db.rows('category').find((c) => c.id === id)!;

  it('corrects a typo in the name, and nothing else', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-top', { name: '  Alimentation  ' });
    expect(row(db, 'c-top').name).toBe('Alimentation');
    expect(row(db, 'c-top').parentId).toBeNull();
    // The child keeps pointing at it: a rename is not a re-creation.
    expect(row(db, 'c-child').parentId).toBe('c-top');
  });

  it('files a category under another, and lifts it back on an empty string', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-other', { parentId: 'c-top' });
    expect(row(db, 'c-other').parentId).toBe('c-top');
    await svc.patch('u1', 'c-other', { parentId: '' });
    expect(row(db, 'c-other').parentId).toBeNull();
  });

  it('refuses to make three levels, in either direction', async () => {
    const { svc } = world();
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
    const { svc } = world();
    await expect(svc.patch('u1', 'c-other', { parentId: 'c-other' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("refuses another reader's category and one that does not exist the same way", async () => {
    const { db, svc } = world();
    await expect(svc.patch('u1', 'c-theirs', { name: 'Detournee' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.patch('u1', 'c-absente', { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(row(db, 'c-theirs').name).toBe('Transport');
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
  function world() {
    const db = new FakePrisma();
    db.seed('category', [
      { id: 'c-top', userId: 'u1', name: 'Courses', parentId: null },
      { id: 'c-child', userId: 'u1', name: 'Pain', parentId: 'c-top' },
      { id: 'c-sister', userId: 'u1', name: 'Lait', parentId: 'c-top' },
      { id: 'c-theirs', userId: 'u2', name: 'Courses', parentId: null },
    ]);
    return { db, svc: new CategoriesService(db.client()) };
  }

  it('refuses a namesake at the root, case and spaces included', async () => {
    const { db, svc } = world();
    await expect(svc.create('u1', '  courses ')).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows('category')).toHaveLength(4);
  });

  it('refuses a namesake under the same parent', async () => {
    const { db, svc } = world();
    await expect(svc.create('u1', 'Pain', 'c-top')).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows('category')).toHaveLength(4);
  });

  it("refuses a rename onto a sibling's name, and onto a root's", async () => {
    const { db, svc } = world();
    await expect(svc.patch('u1', 'c-sister', { name: 'Pain' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.rows('category').find((c) => c.id === 'c-sister')!.name).toBe('Lait');
  });

  it('refuses a move that would put the same name twice under the parent', async () => {
    const { db, svc } = world();
    db.seed('category', [{ id: 'c-elsewhere', userId: 'u1', name: 'Pain', parentId: null }]);
    await expect(svc.patch('u1', 'c-elsewhere', { parentId: 'c-top' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.rows('category').find((c) => c.id === 'c-elsewhere')!.parentId).toBeNull();
  });

  it('lets the same name through at two different levels, and for another reader', async () => {
    const { db, svc } = world();
    await svc.create('u1', 'Courses', 'c-top');
    expect(db.rows('category').filter((c) => c.name === 'Courses')).toHaveLength(3);
    // Another reader's identical name is not in the way, which is the whole point of
    // scoping the index by userId.
    await svc.create('u2', 'Pain');
    expect(db.rows('category').filter((c) => c.userId === 'u2')).toHaveLength(2);
  });

  it('a save that does not change the name is not its own duplicate', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-child', { name: 'Pain' });
    expect(db.rows('category').find((c) => c.id === 'c-child')!.name).toBe('Pain');
  });
});

describe('CategoriesService.remove', () => {
  function world() {
    const db = new FakePrisma();
    db.seed('account', [
      { id: 'a1', userId: 'u1' },
      { id: 'a2', userId: 'u2' },
    ]);
    db.seed('category', [
      { id: 'c-food', userId: 'u1', name: 'Alimentation', parentId: null },
      { id: 'c-shop', userId: 'u1', name: 'Courses', parentId: 'c-food' },
      { id: 'c-home', userId: 'u1', name: 'Logement', parentId: null },
      { id: 'c-theirs', userId: 'u2', name: 'Transport', parentId: null },
    ]);
    db.seed('transaction', [
      { id: 't-food', accountId: 'a1', categoryId: 'c-food' },
      { id: 't-shop', accountId: 'a1', categoryId: 'c-shop' },
      { id: 't-home', accountId: 'a1', categoryId: 'c-home' },
    ]);
    db.seed('categoryRule', [
      { id: 'r-shop', userId: 'u1', pattern: 'marche', categoryId: 'c-shop', priority: 0 },
    ]);
    return { db, svc: new CategoriesService(db.client()) };
  }
  const filed = (db: FakePrisma) =>
    Object.fromEntries(db.rows('transaction').map((t) => [t.id, t.categoryId]));

  it('moves the operations and rules of the branch to the destination, then deletes it', async () => {
    const { db, svc } = world();
    await svc.remove('u1', 'c-food', 'c-home');
    expect(filed(db)).toEqual({ 't-food': 'c-home', 't-shop': 'c-home', 't-home': 'c-home' });
    expect(db.rows('categoryRule')[0].categoryId).toBe('c-home');
    expect(db.rows('category').map((c) => c.id)).toEqual(['c-home', 'c-theirs']);
  });

  it('leaves the operations unfiled and drops the rules without a destination', async () => {
    const { db, svc } = world();
    await svc.remove('u1', 'c-shop');
    expect(filed(db)['t-shop']).toBeNull();
    expect(filed(db)['t-food']).toBe('c-food');
    expect(db.rows('categoryRule')).toEqual([]);
  });

  it('refuses a destination inside the branch or not the reader’s, and changes nothing', async () => {
    for (const moveTo of ['c-food', 'c-shop', 'c-theirs', 'c-none']) {
      const { db, svc } = world();
      await expect(svc.remove('u1', 'c-food', moveTo)).rejects.toBeInstanceOf(BadRequestException);
      expect(db.rows('category')).toHaveLength(4);
      expect(filed(db)['t-food']).toBe('c-food');
    }
  });

  it("answers 404 for another reader's category and deletes nothing", async () => {
    const { db, svc } = world();
    await expect(svc.remove('u1', 'c-theirs', 'c-home')).rejects.toBeInstanceOf(NotFoundException);
    expect(db.rows('category')).toHaveLength(4);
  });
});
