import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and } from '@prisma/orm-postgres/orm-client';
import { Decimal } from 'decimal.js';
import type { Locale } from '@badlen/shared';
import { DB, type Db } from '../prisma/db';
import { msg, msgWith, type MessageKey } from '../common/errors';
import { normalizeLabel } from '../transactions/auto-categorize';
import { countedTransactions, type CountedTransaction } from '../transactions/counted-transactions';
import { seedDefaultCategories } from './default-taxonomy';
import { adoptSeedKeys, foldName } from './seed-keys';
import { lockUserScope } from '../common/user-lock';

/**
 * The key the bucket of uncategorised outflows answers on.
 *
 * It is not a category, so it has no seed key of its own, and a caller drawing something
 * per category still has to tell it apart from a category the reader made and from one
 * they deleted, which both answer null. No slug the tree hands out can collide with it.
 */
const UNCATEGORIZED_SEED_KEY = 'uncategorized';

/** Every import runs each operation past every rule, so the list stays a size a reader keeps. */
export const PERSONAL_RULES_MAX = 500;

/** Every list pass walks them all; the default tree is a few hundred, so this is generous. */
export const CATEGORIES_MAX = 2000;
// The ceiling of the Int column a rule's priority is stored in.
export const PRIORITY_MAX = 2 ** 31 - 1;
export const RULE_PATTERN_MAX = 200;

/**
 * Counted outflows summed into their top-level category, heaviest first.
 *
 * Apart from the reading that fetches them, so /insights can group one set of rows two
 * ways (by label for the biggest-expenses podium, by category for the one beside it)
 * without reading the reader's operations twice for one page.
 */
export function summarizeSpending(rows: CountedTransaction[]): CategorySummaryRow[] {
  // Sum into the top-level bucket, so two sub-categories of one parent land on the same
  // row rather than on two rows the reader has to add up. A row filed under a category
  // that no longer exists keeps a bucket of its own, keyed on the id it still carries:
  // it is not uncategorised, and merging the two would hide it.
  const totals = new Map<
    string,
    {
      categoryId: string | null;
      seedKey: string | null;
      name: string;
      total: Decimal;
      count: number;
    }
  >();
  for (const tx of rows) {
    const top = tx.top;
    const key = top?.id ?? (tx.categoryId ? `?${tx.categoryId}` : 'none');
    const name = top ? top.name : tx.categoryId ? 'Inconnue' : 'Non catégorisé';
    const seedKey = top ? top.seedKey : tx.categoryId ? null : UNCATEGORIZED_SEED_KEY;
    const amount = tx.amount.abs();
    const row = totals.get(key);
    if (row) {
      row.total = row.total.plus(amount);
      row.count += 1;
    } else {
      totals.set(key, { categoryId: top?.id ?? null, seedKey, name, total: amount, count: 1 });
    }
  }

  return [...totals.values()]
    .filter((r) => r.total.gt(0))
    .map((r) => ({
      categoryId: r.categoryId,
      seedKey: r.seedKey,
      name: r.name,
      total: r.total.toFixed(2),
      count: r.count,
    }))
    .sort((a, b) => new Decimal(b.total).comparedTo(new Decimal(a.total)));
}

export interface CategorySummaryRow {
  categoryId: string | null;
  /**
   * The stable identity of the category this row sums, null for one the reader made and
   * for one they deleted, UNCATEGORIZED_SEED_KEY for the bucket that is no category at
   * all. What a caller decides anything per category on: the name is the reader's and
   * changes under a rename, the key does not.
   */
  seedKey: string | null;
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
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(userId: string, locale: Locale) {
    await this.ensureDefaults(userId, locale);
    return this.db.orm.public.Category.where({ userId })
      .orderBy((c) => c.name.asc())
      .all();
  }

  async create(userId: string, name: string, parentId?: string | null) {
    if (parentId) {
      // Parent must belong to the user and be top-level (max 2 levels).
      const parent = await this.db.orm.public.Category.where({ id: parentId, userId })
        .select('parentId')
        .first();
      if (!parent) throw new BadRequestException(msg('category.parentInvalid'));
      if (parent.parentId) throw new BadRequestException(msg('category.depthLimit'));
    }
    const clean = name.trim();
    await this.assertNameFree(userId, clean, parentId ?? null);
    return this.db.transaction(async (tx) => {
      await lockUserScope(tx, 'categories', userId);
      const { held } = await tx.orm.public.Category.where({ userId }).aggregate((a) => ({
        held: a.count(),
      }));
      if (held >= CATEGORIES_MAX) {
        throw new BadRequestException(msgWith('category.tooMany', String(CATEGORIES_MAX)));
      }
      return tx.orm.public.Category.create({ userId, name: clean, parentId: parentId ?? null });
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
   * back as a unique violation nobody caught, so a name already taken answered a 500.
   *
   * Both halves are read here, before the write, and both answer 409 the way a balance
   * moved onto an occupied day already does. The comparison is `foldName`, the one
   * definition of it, which the catch-up resolver reads too: a name this route refuses
   * is a name nothing else may write either.
   */
  private async assertNameFree(
    userId: string,
    name: string,
    parentId: string | null,
    exceptId?: string,
  ): Promise<void> {
    const siblings = await this.db.orm.public.Category.where({ userId, parentId })
      .select('id', 'name')
      .all();
    const wanted = foldName(name);
    const taken = siblings.some((s) => s.id !== exceptId && foldName(s.name) === wanted);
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
    const category = await this.db.orm.public.Category.where({ id, userId })
      .select('id', 'name', 'parentId')
      .first();
    if (!category) throw new NotFoundException(msg('category.notFound'));

    if (patch.parentId) {
      if (patch.parentId === id) throw new BadRequestException(msg('category.parentInvalid'));
      const parent = await this.db.orm.public.Category.where({ id: patch.parentId, userId })
        .select('parentId')
        .first();
      if (!parent) throw new BadRequestException(msg('category.parentInvalid'));
      if (parent.parentId) throw new BadRequestException(msg('category.depthLimit'));
      // Moving a category that has children under a parent would make three levels.
      const children = await this.db.orm.public.Category.where({ userId, parentId: id }).aggregate(
        (a) => ({ n: a.count() }),
      );
      if (children.n > 0) throw new BadRequestException(msg('category.depthLimit'));
    }

    // The name and the parent can move in the same call, so the collision is looked for
    // where the category is about to land, not where it sits.
    const nextName = patch.name !== undefined ? patch.name.trim() : category.name;
    const nextParentId = patch.parentId !== undefined ? patch.parentId || null : category.parentId;
    await this.assertNameFree(userId, nextName, nextParentId, id);

    const updated = await this.db.orm.public.Category.where({ id }).updateFirst({
      ...(patch.name !== undefined ? { name: nextName } : {}),
      // An empty string lifts the category back to the top level.
      ...(patch.parentId !== undefined ? { parentId: nextParentId } : {}),
    });
    if (!updated) throw new NotFoundException(msg('category.notFound'));
    return updated;
  }

  /**
   * A category and its sub-categories gone, what they filed moved to `moveTo`, or left
   * uncategorized without one. Its rules follow the operations, so a merchant the reader
   * taught keeps going where its past went; with no destination they go with the category.
   */
  async remove(userId: string, id: string, moveTo?: string): Promise<void> {
    // A deletion that matched nothing must not answer a success: a category belonging to
    // somebody else and a category that never existed would both read as "deleted".
    const category = await this.db.orm.public.Category.where({ id, userId }).first();
    if (!category) throw new NotFoundException(msg('category.notFound'));
    const children = await this.db.orm.public.Category.where({ userId, parentId: id })
      .select('id')
      .all();
    const gone = [id, ...children.map((c) => c.id)];
    if (moveTo) {
      const target = gone.includes(moveTo)
        ? null
        : await this.db.orm.public.Category.where({ id: moveTo, userId }).first();
      if (!target) throw new BadRequestException(msg('category.moveToInvalid'));
    }
    await this.db.transaction(async (tx) => {
      await tx.orm.public.Transaction.where((t) =>
        and(t.account.some({ userId }), t.categoryId.in(gone)),
      ).updateAndCount({ categoryId: moveTo ?? null });
      const rules = tx.orm.public.CategoryRule.where({ userId }).where((r) =>
        r.categoryId.in(gone),
      );
      if (moveTo) await rules.updateAndCount({ categoryId: moveTo });
      else await rules.deleteAndCount();
      await tx.orm.public.Category.where({ userId })
        .where((c) => c.id.in(gone))
        .deleteAndCount();
    });
  }

  /** User's personal categorization rules, highest priority (then oldest) first. */
  async listRules(userId: string): Promise<CategoryRuleRow[]> {
    const rules = await this.db.orm.public.CategoryRule.where({ userId })
      .orderBy([(r) => r.priority.desc(), (r) => r.createdAt.asc()])
      .include('category', (c) => c.select('name').include('parent', (p) => p.select('name')))
      .all();
    return rules.map((r) => ({
      id: r.id,
      pattern: r.pattern,
      priority: r.priority,
      categoryId: r.categoryId,
      categoryName: r.category!.name,
      parentName: r.category!.parent?.name ?? null,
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
    const category = await this.db.orm.public.Category.where({ id: categoryId, userId })
      .select('name')
      .include('parent', (p) => p.select('name'))
      .first();
    if (!category) throw new BadRequestException(msg('category.invalid'));

    const needle = normalizeLabel(trimmed);
    // Count and insert under one lock, or parallel creates all pass the cap.
    const rule = await this.db.transaction(async (tx) => {
      await lockUserScope(tx, 'rules', userId);
      const existing = await tx.orm.public.CategoryRule.where({ userId })
        .select('pattern')
        .include('category', (c) => c.select('name').include('parent', (p) => p.select('name')))
        .all();
      if (existing.length >= PERSONAL_RULES_MAX) {
        throw new BadRequestException(msgWith('rule.tooMany', String(PERSONAL_RULES_MAX)));
      }
      const clash = existing.find((r) => normalizeLabel(r.pattern) === needle);
      if (clash) {
        const where = clash.category!.parent
          ? `${clash.category!.parent.name} / ${clash.category!.name}`
          : clash.category!.name;
        throw new ConflictException(msgWith('rule.duplicate', [clash.pattern, where]));
      }
      return tx.orm.public.CategoryRule.create({
        userId,
        pattern: trimmed,
        categoryId,
        priority,
      });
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

  async patchRule(
    userId: string,
    id: string,
    patch: { categoryId?: string; priority?: number },
  ): Promise<CategoryRuleRow> {
    const rule = await this.db.orm.public.CategoryRule.where({ id, userId }).select('id').first();
    if (!rule) throw new NotFoundException(msg('rule.notFound'));
    if (patch.categoryId !== undefined) {
      const owned = await this.db.orm.public.Category.where({ id: patch.categoryId, userId })
        .select('id')
        .first();
      if (!owned) throw new BadRequestException(msg('category.invalid'));
    }
    const updated = await this.db.orm.public.CategoryRule.include('category', (c) =>
      c.select('name').include('parent', (p) => p.select('name')),
    )
      .where({ id })
      .updateFirst({
        ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      });
    if (!updated) throw new NotFoundException(msg('rule.notFound'));
    return {
      id: updated.id,
      pattern: updated.pattern,
      priority: updated.priority,
      categoryId: updated.categoryId,
      categoryName: updated.category!.name,
      parentName: updated.category!.parent?.name ?? null,
    };
  }

  async removeRule(userId: string, id: string): Promise<void> {
    const rule = await this.db.orm.public.CategoryRule.where({ id, userId }).select('id').first();
    if (!rule) throw new NotFoundException(msg('rule.notFound'));
    const deleted = await this.db.orm.public.CategoryRule.where({ id }).deleteAndCount();
    if (deleted === 0) throw new NotFoundException(msg('rule.notFound'));
  }

  /**
   * Expenses (negative amounts) grouped by top-level category over an optional date
   * range: the spending ring, and the podium of main categories on /insights beside it.
   *
   * The grouping folds a sub-category into its parent, which is what the budget has
   * always done and what this had never done. Left as it was, the tree turned the
   * one reading of the reader's spending into a list of leaves: eighty-seven possible
   * rows where the donut has ten colours, `Carburant` and `Péages` counted apart
   * instead of as the car they both are, and, worse than untidy, `Placements
   * boursiers` counted as an expense because the name the exclusion set knows sits
   * one level above it.
   *
   * What counts as spending at all is not decided here: `countedTransactions` answers
   * it, and this reading is one of five that ask it. Deciding it here meant deciding
   * half of it, `isNonExpense` and never the pairing of a transfer between the reader's
   * own accounts, and the 500 € a reader moves from one of their current
   * accounts to the other made this ring read 1 820 € of spending for a month /budget
   * reads 1 320 € for, as an uncategorised slice larger than their groceries.
   */
  async summary(userId: string, from?: string, to?: string): Promise<CategorySummaryRow[]> {
    // Instants, which the ring sends, or days; `new Date('abc')` would reach the query.
    const bound = (v: string | undefined, key: MessageKey) => {
      const at = v ? new Date(v) : undefined;
      if (at && Number.isNaN(at.getTime())) throw new BadRequestException(msg(key));
      return at;
    };
    const start = bound(from, 'period.fromFormat');
    const end = bound(to, 'period.toFormat');
    if (start && end && start > end) throw new BadRequestException(msg('period.reversed'));
    return summarizeSpending(
      await countedTransactions(this.db, userId, {
        ...(start ? { from: start } : {}),
        ...(end ? { to: end } : {}),
        outflowsOnly: true,
      }),
    );
  }

  /**
   * The default tree, given once to an account that has no category at all.
   *
   * The count is the whole guard on purpose: an account that already carries
   * categories keeps every name it has, whichever list it was seeded from, so the
   * older flat names survive this one arriving.
   */
  private async ensureDefaults(userId: string, locale: Locale): Promise<void> {
    const { count } = await this.db.orm.public.Category.where({ userId }).aggregate((a) => ({
      count: a.count(),
    }));
    if (count > 0) {
      // An account that has categories keeps every one of them, and gets the one thing
      // it may be missing: the seed key on the ones the tree can account for. This is
      // where an account that predates the column establishes it, at no cost to an
      // account that already has it (see `adoptSeedKeys`).
      await adoptSeedKeys(this.db, userId);
      return;
    }
    await seedDefaultCategories(this.db, userId, locale);
  }
}
