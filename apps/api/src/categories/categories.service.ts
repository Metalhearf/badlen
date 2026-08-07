import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { msg, msgWith } from '../common/errors';
import { normalizeLabel } from '../transactions/auto-categorize';
import { seedDefaultCategories } from './default-taxonomy';

// Money-movement categories that are not consumption: excluded from the Dépenses
// view so it reflects actual spending, not transfers between your own accounts.
//
// The two names on the second line are the ones the flat ten used, and they stay:
// an account created before the taxonomy below has thousands of operations filed
// under them, and dropping the names from this set would move every one of those
// into its owner's spending overnight.
export const NON_EXPENSE_CATEGORIES = new Set([
  'Épargne et placements',
  'Mouvements internes',
  'Virements internes',
  'Épargne & investissement',
]);

/**
 * The same exclusion said to Prisma, for the queries that filter in the database
 * instead of reading the tree into memory.
 *
 * The parent is asked about as well as the category itself, and that second half is
 * the whole point: the two names above are parents now, so the operation that has
 * to be dropped is filed under `Mouvements internes > Retrait d'espèces`, never
 * under `Mouvements internes`. Matching the leaf name alone let every one of them
 * through, and a euro moved from one of the reader's own accounts to another read
 * as spending.
 *
 * Meant to be spread into a `where`, and it keeps uncategorized rows: a null
 * category satisfies neither branch.
 */
export const EXCLUDE_NON_EXPENSE = {
  NOT: {
    category: {
      is: {
        OR: [
          { name: { in: [...NON_EXPENSE_CATEGORIES] } },
          { parent: { is: { name: { in: [...NON_EXPENSE_CATEGORIES] } } } },
        ],
      },
    },
  },
};

export interface CategorySummaryRow {
  categoryId: string | null;
  name: string;
  total: string;
  /**
   * How many operations the total was added up from. A share is only a habit when
   * it rests on enough of them: over a day or a week the breakdown can be one
   * purchase filling the whole ring, and a reader shown "100 %" with nothing else
   * reads a lifetime of spending off a single receipt. The caller states this
   * beside the share rather than leaving it to be assumed.
   */
  count: number;
}

export interface CategoryRuleRow {
  id: string;
  pattern: string;
  priority: number;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    await this.ensureDefaults(userId);
    return this.prisma.category.findMany({ where: { userId }, orderBy: { name: 'asc' } });
  }

  async create(userId: string, name: string, parentId?: string | null) {
    if (parentId) {
      // Parent must belong to the user and be top-level (max 2 levels).
      const parent = await this.prisma.category.findFirst({
        where: { id: parentId, userId },
        select: { parentId: true },
      });
      if (!parent) throw new BadRequestException(msg('category.parentInvalid'));
      if (parent.parentId) throw new BadRequestException(msg('category.depthLimit'));
    }
    const clean = name.trim();
    await this.assertNameFree(userId, clean, parentId ?? null);
    return this.prisma.category.create({
      data: { userId, name: clean, parentId: parentId ?? null },
    });
  }

  /**
   * Refuse a name a sibling already carries.
   *
   * `@@unique([userId, name, parentId])` says exactly this in the schema, and the schema
   * is only half true: PostgreSQL never compares two NULLs equal, so the index binds
   * sub-categories and lets two top-level categories share a name. Neither half worked
   * for the reader. Duplicated top-level names came back as two identical lines in the
   * budget, each carrying part of the same spending; the half the index did bind came
   * back as a `P2002` nobody caught, so a name already taken answered a 500.
   *
   * Both halves are read here, before the write, and both answer 409 the way a balance
   * moved onto an occupied day already does. The comparison ignores case and surrounding
   * spaces, since `Courses` next to `courses ` is the same defect wearing a hat, and it
   * keeps accents, since `Sante` and `Santé` are two different words.
   */
  private async assertNameFree(
    userId: string,
    name: string,
    parentId: string | null,
    exceptId?: string,
  ): Promise<void> {
    const siblings = await this.prisma.category.findMany({
      where: { userId, parentId },
      select: { id: true, name: true },
    });
    const wanted = name.trim().toLocaleLowerCase();
    const taken = siblings.some(
      (s) => s.id !== exceptId && s.name.trim().toLocaleLowerCase() === wanted,
    );
    if (taken) throw new ConflictException(msg('category.duplicate'));
  }

  /**
   * Rename a category, or move it under another one.
   *
   * The only non-destructive way to repair a category: deleting one detaches every
   * operation it carried, and a reader who mistyped a name wanted none of that. The
   * depth rule is the same as on creation, and a category cannot become its own parent
   * nor the parent of the category it already sits under, which would make a cycle the
   * two-level display cannot draw.
   */
  async patch(userId: string, id: string, patch: { name?: string; parentId?: string | null }) {
    const category = await this.prisma.category.findFirst({
      where: { id, userId },
      select: { id: true, name: true, parentId: true },
    });
    if (!category) throw new NotFoundException(msg('category.notFound'));

    if (patch.parentId) {
      if (patch.parentId === id) throw new BadRequestException(msg('category.parentInvalid'));
      const parent = await this.prisma.category.findFirst({
        where: { id: patch.parentId, userId },
        select: { parentId: true },
      });
      if (!parent) throw new BadRequestException(msg('category.parentInvalid'));
      if (parent.parentId) throw new BadRequestException(msg('category.depthLimit'));
      // Moving a category that has children under a parent would make three levels.
      const children = await this.prisma.category.count({ where: { userId, parentId: id } });
      if (children > 0) throw new BadRequestException(msg('category.depthLimit'));
    }

    // The name and the parent can move in the same call, so the collision is looked for
    // where the category is about to land, not where it sits.
    const nextName = patch.name !== undefined ? patch.name.trim() : category.name;
    const nextParentId = patch.parentId !== undefined ? patch.parentId || null : category.parentId;
    await this.assertNameFree(userId, nextName, nextParentId, id);

    return this.prisma.category.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: nextName } : {}),
        // An empty string lifts the category back to the top level.
        ...(patch.parentId !== undefined ? { parentId: nextParentId } : {}),
      },
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    // A deletion that matched nothing used to answer a success, so a category belonging
    // to somebody else and a category that never existed both read as "deleted". Both
    // now say the same thing, and it is the truthful one.
    const res = await this.prisma.category.deleteMany({ where: { id, userId } });
    if (res.count === 0) throw new NotFoundException(msg('category.notFound'));
  }

  /** User's personal categorization rules, highest priority (then oldest) first. */
  async listRules(userId: string): Promise<CategoryRuleRow[]> {
    const rules = await this.prisma.categoryRule.findMany({
      where: { userId },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      include: {
        category: { select: { name: true, parent: { select: { name: true } } } },
      },
    });
    return rules.map((r) => ({
      id: r.id,
      pattern: r.pattern,
      priority: r.priority,
      categoryId: r.categoryId,
      categoryName: r.category.name,
      parentName: r.category.parent?.name ?? null,
    }));
  }

  /**
   * A pattern, and the category every operation carrying it goes to.
   *
   * A pattern the reader already has is refused rather than added a second time. Two
   * rules on one pattern cannot both apply (the first in priority order wins), so the
   * second is a line on the rules list that does nothing, and the reader who added it
   * has no way of telling which of the two is the one taking effect. The refusal names
   * where the merchant already goes, which is the only useful thing it can say.
   *
   * Compared through `normalizeLabel`, the same folding the matcher runs on: `Relay`
   * and `RELAY` are one rule to the engine, so they are one rule here too.
   */
  async createRule(
    userId: string,
    pattern: string,
    categoryId: string,
    priority = 0,
  ): Promise<CategoryRuleRow> {
    const trimmed = pattern.trim();
    if (!trimmed) throw new BadRequestException(msg('rule.emptyPattern'));
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
      select: { name: true, parent: { select: { name: true } } },
    });
    if (!category) throw new BadRequestException(msg('category.invalid'));

    const needle = normalizeLabel(trimmed);
    const existing = await this.prisma.categoryRule.findMany({
      where: { userId },
      select: {
        pattern: true,
        category: { select: { name: true, parent: { select: { name: true } } } },
      },
    });
    const clash = existing.find((r) => normalizeLabel(r.pattern) === needle);
    if (clash) {
      const where = clash.category.parent
        ? `${clash.category.parent.name} / ${clash.category.name}`
        : clash.category.name;
      throw new ConflictException(msgWith('rule.duplicate', [clash.pattern, where]));
    }

    const rule = await this.prisma.categoryRule.create({
      data: { userId, pattern: trimmed, categoryId, priority },
    });
    // Return the same enriched shape as listRules so the client type is honest.
    return {
      id: rule.id,
      pattern: rule.pattern,
      priority: rule.priority,
      categoryId: rule.categoryId,
      categoryName: category.name,
      parentName: category.parent?.name ?? null,
    };
  }

  async removeRule(userId: string, id: string): Promise<void> {
    const rule = await this.prisma.categoryRule.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!rule) throw new NotFoundException(msg('rule.notFound'));
    await this.prisma.categoryRule.delete({ where: { id } });
  }

  /**
   * Expenses (negative amounts) grouped by top-level category over an optional date
   * range.
   *
   * The grouping folds a sub-category into its parent, which is what the budget has
   * always done and what this had never done. Left as it was, the tree turned the
   * one reading of the reader's spending into a list of leaves: eighty-seven possible
   * rows where the donut has ten colours, `Carburant` and `Péages` counted apart
   * instead of as the car they both are, and, worse than untidy, `Placements
   * boursiers` counted as an expense because the name the exclusion set knows sits
   * one level above it.
   */
  async summary(userId: string, from?: string, to?: string): Promise<CategorySummaryRow[]> {
    const dateFilter =
      from || to
        ? {
            date: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {};
    const grouped = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: { account: { userId }, amount: { lt: 0 }, ...dateFilter },
      _sum: { amount: true },
      _count: { _all: true },
    });

    const cats = await this.prisma.category.findMany({ where: { userId } });
    const byId = new Map(cats.map((c) => [c.id, c]));
    /** The category itself when it is top-level, its parent when it is not. */
    const topLevel = (id: string) => {
      const cat = byId.get(id);
      if (!cat) return null;
      return (cat.parentId ? byId.get(cat.parentId) : cat) ?? cat;
    };

    // Sum into the top-level bucket, so two sub-categories of one parent land on the
    // same row rather than on two rows the reader has to add up.
    const totals = new Map<
      string,
      { categoryId: string | null; name: string; total: Decimal; count: number }
    >();
    for (const g of grouped) {
      const top = g.categoryId ? topLevel(g.categoryId) : null;
      const key = top?.id ?? (g.categoryId ? `?${g.categoryId}` : 'none');
      const name = top ? top.name : g.categoryId ? 'Inconnue' : 'Non catégorisé';
      const amount = new Decimal(g._sum.amount?.toString() ?? '0').abs();
      const seen = g._count._all;
      const row = totals.get(key);
      if (row) {
        row.total = row.total.plus(amount);
        row.count += seen;
      } else totals.set(key, { categoryId: top?.id ?? null, name, total: amount, count: seen });
    }

    return [...totals.values()]
      .filter((r) => r.total.gt(0) && !NON_EXPENSE_CATEGORIES.has(r.name))
      .map((r) => ({
        categoryId: r.categoryId,
        name: r.name,
        total: r.total.toFixed(2),
        count: r.count,
      }))
      .sort((a, b) => new Decimal(b.total).comparedTo(new Decimal(a.total)));
  }

  /**
   * The default tree, given once to an account that has no category at all.
   *
   * The count is the whole guard on purpose: an account that already carries
   * categories is left exactly as it is, whichever list it was seeded from, so the
   * older flat names survive this one arriving.
   */
  private async ensureDefaults(userId: string): Promise<void> {
    const count = await this.prisma.category.count({ where: { userId } });
    if (count > 0) return;
    await seedDefaultCategories(this.prisma.category, userId);
  }
}
