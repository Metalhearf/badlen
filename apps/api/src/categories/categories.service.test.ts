import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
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
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'cat-new',
        ...data,
      })),
    },
    categoryRule: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        return rules.find((r) => r.id === where.id && r.userId === where.userId) ?? null;
      }),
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
