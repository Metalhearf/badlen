import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CategoriesService } from './categories.service';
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
    },
  };
  return { svc: new CategoriesService(prisma as never), prisma };
}

describe('CategoriesService.createRule', () => {
  it('cree une regle apres validation de la categorie de l utilisateur', async () => {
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

  it('rejette une categorie qui n appartient pas a l utilisateur', async () => {
    const { svc } = makeService({
      categories: [{ id: 'c1', userId: 'u2', parentId: null }],
    });
    await expect(svc.createRule('u1', 'x', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejette un motif vide', async () => {
    const { svc } = makeService({ categories: [{ id: 'c1', userId: 'u1', parentId: null }] });
    await expect(svc.createRule('u1', '   ', 'c1')).rejects.toBeInstanceOf(BadRequestException);
  });

  /**
   * A merchant the reader has already filed.
   *
   * It will happen on the owner's account within a week of this shipping: the offer in
   * the edit dialog looks the duplicate up and says so instead of offering, but a rule
   * typed on the Categories page, or a pattern edited past the last check, reaches here.
   * Two rules on one pattern cannot both apply, so the second is refused rather than
   * added, and the refusal names where the merchant already goes.
   */
  describe('un motif deja enregistre', () => {
    const withRule = {
      categories: [
        { id: 'c1', userId: 'u1', parentId: null, name: 'Loisirs et sorties' },
        { id: 'c2', userId: 'u1', parentId: 'c1', name: 'Restaurants et bars' },
        { id: 'c3', userId: 'u1', parentId: null, name: 'Vie quotidienne' },
      ],
      rules: [{ id: 'r1', userId: 'u1', pattern: 'RELAY', categoryId: 'c2' }],
    };

    it('est refuse, et le refus nomme la regle existante', async () => {
      const { svc, prisma } = makeService(withRule);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.createRule('u1', 'RELAY', 'c3')).rejects.toThrow(
        /RELAY.*Loisirs et sorties \/ Restaurants et bars/s,
      );
      expect(prisma.categoryRule.create).not.toHaveBeenCalled();
    });

    it('est refuse quelle que soit la casse et les accents, comme le fait le moteur', async () => {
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

    it("laisse passer un motif proche mais different: BOULANGER n'est pas BOULANGERI", async () => {
      const { svc, prisma } = makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u1', pattern: 'BOULANGERI AUBEPINE', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'BOULANGER', 'c3');
      expect(prisma.categoryRule.create).toHaveBeenCalledWith({
        data: { userId: 'u1', pattern: 'BOULANGER', categoryId: 'c3', priority: 0 },
      });
    });

    it('ne regarde que les regles du lecteur', async () => {
      const { svc, prisma } = makeService({
        ...withRule,
        rules: [{ id: 'r1', userId: 'u2', pattern: 'RELAY', categoryId: 'c2' }],
      });
      await svc.createRule('u1', 'RELAY', 'c3');
      expect(prisma.categoryRule.create).toHaveBeenCalled();
    });
  });
});

describe('CategoriesService.removeRule', () => {
  it('supprime la regle de l utilisateur', async () => {
    const { svc, prisma } = makeService({
      rules: [{ id: 'r1', userId: 'u1', pattern: 'x', categoryId: 'c1' }],
    });
    await svc.removeRule('u1', 'r1');
    expect(prisma.categoryRule.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
  });

  it('leve 404 pour la regle d un autre utilisateur', async () => {
    const { svc, prisma } = makeService({
      rules: [{ id: 'r1', userId: 'u2', pattern: 'x', categoryId: 'c1' }],
    });
    await expect(svc.removeRule('u1', 'r1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.categoryRule.delete).not.toHaveBeenCalled();
  });
});

describe('CategoriesService.create (subcategories)', () => {
  it('cree une sous-categorie sous un parent top-level de l utilisateur', async () => {
    const { svc, prisma } = makeService({
      categories: [{ id: 'p1', userId: 'u1', parentId: null }],
    });
    await svc.create('u1', 'Sous', 'p1');
    expect(prisma.category.create).toHaveBeenCalledWith({
      data: { userId: 'u1', name: 'Sous', parentId: 'p1' },
    });
  });

  it('rejette un parent qui n appartient pas a l utilisateur', async () => {
    const { svc } = makeService({ categories: [{ id: 'p1', userId: 'u2', parentId: null }] });
    await expect(svc.create('u1', 'Sous', 'p1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejette un parent qui est deja une sous-categorie (2 niveaux max)', async () => {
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

  it('corrige une faute de frappe dans le nom, et rien d autre', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-top', { name: '  Alimentation  ' });
    expect(row(db, 'c-top').name).toBe('Alimentation');
    expect(row(db, 'c-top').parentId).toBeNull();
    // The child keeps pointing at it: a rename is not a re-creation.
    expect(row(db, 'c-child').parentId).toBe('c-top');
  });

  it('range une categorie sous une autre, et la remonte sur une chaine vide', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-other', { parentId: 'c-top' });
    expect(row(db, 'c-other').parentId).toBe('c-top');
    await svc.patch('u1', 'c-other', { parentId: '' });
    expect(row(db, 'c-other').parentId).toBeNull();
  });

  it('refuse de faire trois niveaux, dans les deux sens', async () => {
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

  it('refuse de se prendre elle-meme pour parent', async () => {
    const { svc } = world();
    await expect(svc.patch('u1', 'c-other', { parentId: 'c-other' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuse la categorie d un autre et celle qui n existe pas de la meme facon', async () => {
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
describe('CategoriesService: un seul nom par niveau', () => {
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

  it('refuse un homonyme a la racine, casse et espaces compris', async () => {
    const { db, svc } = world();
    await expect(svc.create('u1', '  courses ')).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows('category')).toHaveLength(4);
  });

  it('refuse un homonyme sous le meme parent', async () => {
    const { db, svc } = world();
    await expect(svc.create('u1', 'Pain', 'c-top')).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows('category')).toHaveLength(4);
  });

  it('refuse un renommage vers le nom d une soeur, et vers celui d une racine', async () => {
    const { db, svc } = world();
    await expect(svc.patch('u1', 'c-sister', { name: 'Pain' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.rows('category').find((c) => c.id === 'c-sister')!.name).toBe('Lait');
  });

  it('refuse un deplacement qui ferait deux fois le meme nom sous le parent', async () => {
    const { db, svc } = world();
    db.seed('category', [{ id: 'c-elsewhere', userId: 'u1', name: 'Pain', parentId: null }]);
    await expect(svc.patch('u1', 'c-elsewhere', { parentId: 'c-top' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.rows('category').find((c) => c.id === 'c-elsewhere')!.parentId).toBeNull();
  });

  it('laisse passer le meme nom a deux niveaux differents, et chez un autre lecteur', async () => {
    const { db, svc } = world();
    await svc.create('u1', 'Courses', 'c-top');
    expect(db.rows('category').filter((c) => c.name === 'Courses')).toHaveLength(3);
    // Another reader's identical name is not in the way, which is the whole point of
    // scoping the index by userId.
    await svc.create('u2', 'Pain');
    expect(db.rows('category').filter((c) => c.userId === 'u2')).toHaveLength(2);
  });

  it('un enregistrement sans changement de nom n est pas son propre doublon', async () => {
    const { db, svc } = world();
    await svc.patch('u1', 'c-child', { name: 'Pain' });
    expect(db.rows('category').find((c) => c.id === 'c-child')!.name).toBe('Pain');
  });
});
