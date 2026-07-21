import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';

const DEFAULT_CATEGORIES = [
  'Alimentation',
  'Logement',
  'Transport',
  'Loisirs',
  'Santé',
  'Abonnements',
  'Revenus',
  'Impôts & taxes',
  'Épargne & investissement',
  'Autre',
];

export interface CategorySummaryRow {
  categoryId: string | null;
  name: string;
  total: string;
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    await this.ensureDefaults(userId);
    return this.prisma.category.findMany({ where: { userId }, orderBy: { name: 'asc' } });
  }

  async create(userId: string, name: string, parentId?: string) {
    return this.prisma.category.create({ data: { userId, name, parentId: parentId ?? null } });
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.prisma.category.deleteMany({ where: { id, userId } });
  }

  /** Expenses (negative amounts) grouped by category over an optional date range. */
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
    });

    const cats = await this.prisma.category.findMany({ where: { userId } });
    const nameById = new Map(cats.map((c) => [c.id, c.name]));

    return grouped
      .map((g) => ({
        categoryId: g.categoryId,
        name: g.categoryId ? (nameById.get(g.categoryId) ?? 'Inconnue') : 'Non catégorisé',
        total: new Decimal(g._sum.amount?.toString() ?? '0').abs().toFixed(2),
      }))
      .filter((r) => new Decimal(r.total).gt(0))
      .sort((a, b) => new Decimal(b.total).comparedTo(new Decimal(a.total)));
  }

  private async ensureDefaults(userId: string): Promise<void> {
    const count = await this.prisma.category.count({ where: { userId } });
    if (count > 0) return;
    await this.prisma.category.createMany({
      data: DEFAULT_CATEGORIES.map((name) => ({ userId, name })),
      skipDuplicates: true,
    });
  }
}
