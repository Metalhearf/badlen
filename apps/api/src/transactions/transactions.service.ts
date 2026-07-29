import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { matchCategory, normalizeLabel } from './auto-categorize';
import { msg } from '../common/errors';

export interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, accountId?: string, limit = 200) {
    const txs = await this.prisma.transaction.findMany({
      where: { account: { userId }, ...(accountId ? { accountId } : {}) },
      orderBy: { date: 'desc' },
      take: Math.min(limit, 1000),
      include: {
        category: { select: { id: true, name: true } },
        account: { select: { name: true } },
      },
    });
    return txs.map((t) => ({
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      amount: t.amount.toString(),
      currency: t.currency,
      label: t.label,
      fee: t.fee?.toString() ?? null,
      tax: t.tax?.toString() ?? null,
      accountName: t.account.name,
      categoryId: t.categoryId,
      categoryName: t.category?.name ?? null,
    }));
  }

  async setCategory(userId: string, id: string, categoryId: string | null) {
    const tx = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true },
    });
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));

    if (categoryId) {
      const cat = await this.prisma.category.findFirst({ where: { id: categoryId, userId } });
      if (!cat) throw new BadRequestException(msg('category.invalid'));
    }
    return this.prisma.transaction.update({ where: { id }, data: { categoryId } });
  }

  /**
   * Categorization in two layers. The user's personal CategoryRule rows (kept in
   * the DB, never shipped in code) are matched FIRST: a rule matches when the
   * normalized label contains the normalized pattern as a substring, and the
   * first matching rule (highest priority, then oldest) assigns its categoryId
   * directly. Labels left unmatched fall back to the generic keyword ruleset
   * (see auto-categorize.ts) whose category names are resolved (created if
   * needed). By default only touches uncategorized operations; `overwrite`
   * recategorizes everything. Groups by category and runs one updateMany per
   * batch.
   */
  async autoCategorize(
    userId: string,
    opts: { overwrite?: boolean } = {},
  ): Promise<AutoCategorizeResult> {
    const [txs, rules] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          account: { userId },
          ...(opts.overwrite ? {} : { categoryId: null }),
        },
        select: { id: true, label: true },
      }),
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        select: { pattern: true, categoryId: true },
      }),
    ]);

    // Precompute normalized patterns once, keeping priority order.
    const personalRules = rules
      .map((r) => ({ categoryId: r.categoryId, needle: normalizeLabel(r.pattern) }))
      .filter((r) => r.needle.length > 0);

    // Personal-rule matches carry a categoryId directly; generic matches carry a
    // category name resolved (and created if needed) afterwards.
    const idsByCategoryId = new Map<string, string[]>();
    const idsByCategoryName = new Map<string, string[]>();
    for (const tx of txs) {
      const normalized = normalizeLabel(tx.label);
      const rule = personalRules.find((r) => normalized.includes(r.needle));
      if (rule) {
        const list = idsByCategoryId.get(rule.categoryId);
        if (list) list.push(tx.id);
        else idsByCategoryId.set(rule.categoryId, [tx.id]);
        continue;
      }
      const name = matchCategory(tx.label);
      if (!name) continue;
      const list = idsByCategoryName.get(name);
      if (list) list.push(tx.id);
      else idsByCategoryName.set(name, [tx.id]);
    }

    const byCategory: Record<string, number> = {};
    let categorized = 0;

    // Generic ruleset: resolve names to (existing or created) top-level ids.
    if (idsByCategoryName.size > 0) {
      const categoryIdByName = await this.resolveCategoryIds(userId, [...idsByCategoryName.keys()]);
      for (const [name, ids] of idsByCategoryName) {
        const categoryId = categoryIdByName.get(name);
        if (!categoryId) continue;
        const res = await this.prisma.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId },
        });
        byCategory[name] = (byCategory[name] ?? 0) + res.count;
        categorized += res.count;
      }
    }

    // Personal rules: look up names for reporting (byCategory is keyed by name).
    if (idsByCategoryId.size > 0) {
      const cats = await this.prisma.category.findMany({
        where: { userId, id: { in: [...idsByCategoryId.keys()] } },
        select: { id: true, name: true },
      });
      const nameById = new Map(cats.map((c) => [c.id, c.name]));
      for (const [categoryId, ids] of idsByCategoryId) {
        const res = await this.prisma.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId },
        });
        const name = nameById.get(categoryId) ?? categoryId;
        byCategory[name] = (byCategory[name] ?? 0) + res.count;
        categorized += res.count;
      }
    }

    return { scanned: txs.length, categorized, byCategory };
  }

  /** Resolves (or creates) top-level categories by name, scoped to the user. */
  private async resolveCategoryIds(userId: string, names: string[]): Promise<Map<string, string>> {
    const existing = await this.prisma.category.findMany({
      where: { userId, name: { in: names }, parentId: null },
      select: { id: true, name: true },
    });
    const byName = new Map(existing.map((c) => [c.name, c.id]));

    const missing = names.filter((n) => !byName.has(n));
    for (const name of missing) {
      const created = await this.prisma.category.create({
        data: { userId, name, parentId: null },
        select: { id: true, name: true },
      });
      byName.set(created.name, created.id);
    }
    return byName;
  }
}
