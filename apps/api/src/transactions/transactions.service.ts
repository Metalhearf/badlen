import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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
}
