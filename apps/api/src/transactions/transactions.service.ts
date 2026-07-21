import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { matchCategory } from './auto-categorize';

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
    if (!tx) throw new NotFoundException('Transaction introuvable');

    if (categoryId) {
      const cat = await this.prisma.category.findFirst({ where: { id: categoryId, userId } });
      if (!cat) throw new BadRequestException('Catégorie invalide');
    }
    return this.prisma.transaction.update({ where: { id }, data: { categoryId } });
  }

  /**
   * Catégorisation déterministe par mots-clés (voir auto-categorize.ts).
   * Par défaut ne touche qu'aux opérations non catégorisées; `overwrite`
   * recatégorise tout. Regroupe par catégorie et fait un updateMany par lot.
   */
  async autoCategorize(
    userId: string,
    opts: { overwrite?: boolean } = {},
  ): Promise<AutoCategorizeResult> {
    const txs = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        ...(opts.overwrite ? {} : { categoryId: null }),
      },
      select: { id: true, label: true },
    });

    // id de transactions à affecter, groupés par nom de catégorie résolu.
    const idsByCategoryName = new Map<string, string[]>();
    for (const tx of txs) {
      const name = matchCategory(tx.label);
      if (!name) continue;
      const list = idsByCategoryName.get(name);
      if (list) list.push(tx.id);
      else idsByCategoryName.set(name, [tx.id]);
    }

    const byCategory: Record<string, number> = {};
    let categorized = 0;
    if (idsByCategoryName.size > 0) {
      const categoryIdByName = await this.resolveCategoryIds(userId, [
        ...idsByCategoryName.keys(),
      ]);
      for (const [name, ids] of idsByCategoryName) {
        const categoryId = categoryIdByName.get(name);
        if (!categoryId) continue;
        const res = await this.prisma.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId },
        });
        byCategory[name] = res.count;
        categorized += res.count;
      }
    }

    return { scanned: txs.length, categorized, byCategory };
  }

  /** Résout (ou crée) des catégories de premier niveau par nom, scopées à l'utilisateur. */
  private async resolveCategoryIds(
    userId: string,
    names: string[],
  ): Promise<Map<string, string>> {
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
