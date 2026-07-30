import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { dedupKey } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';

export type ExportScope = 'personal' | 'full';

// Versioned, self-contained, human-editable dump of a user's data.
export interface DataExport {
  schemaVersion: 1;
  exportedAt: string;
  scope: ExportScope;
  categories: Array<{ name: string; parentName: string | null }>;
  accounts: Array<{
    name: string;
    type: string;
    institution: string | null;
    currency: string;
    syncMode: string;
    connectorMeta: unknown;
    holdings: Array<{
      asset: {
        kind: string;
        isin: string | null;
        ticker: string | null;
        coingeckoId: string | null;
        name: string;
        currency: string;
      };
      quantity: string;
      costBasis: string | null;
    }>;
    manualBalances: Array<{ date: string; balance: string; currency: string }>;
    transactions: Array<{
      date: string;
      amount: string;
      currency: string;
      label: string;
      type: string | null;
      categoryName: string | null;
      source: string | null;
    }>;
  }>;
}

@Injectable()
export class DataIoService {
  constructor(private readonly prisma: PrismaService) {}

  async export(userId: string, scope: ExportScope): Promise<DataExport> {
    const categories = await this.prisma.category.findMany({ where: { userId } });
    const catName = new Map(categories.map((c) => [c.id, c.name]));

    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'asc' } },
        transactions: { orderBy: { date: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      scope,
      categories: categories.map((c) => ({
        name: c.name,
        parentName: c.parentId ? (catName.get(c.parentId) ?? null) : null,
      })),
      accounts: accounts.map((a) => ({
        name: a.name,
        type: a.type,
        institution: a.institution,
        currency: a.currency,
        syncMode: a.syncMode,
        connectorMeta: a.connectorMeta,
        holdings: a.holdings.map((h) => ({
          asset: {
            kind: h.asset.kind,
            isin: h.asset.isin,
            ticker: h.asset.ticker,
            coingeckoId: h.asset.coingeckoId,
            name: h.asset.name,
            currency: h.asset.currency,
          },
          quantity: h.quantity.toString(),
          costBasis: h.costBasis ? h.costBasis.toString() : null,
        })),
        manualBalances: a.manualBalances.map((b) => ({
          date: b.date.toISOString().slice(0, 10),
          balance: b.balance.toString(),
          currency: b.currency,
        })),
        transactions: a.transactions.map((t) => ({
          date: t.date.toISOString().slice(0, 10),
          amount: t.amount.toString(),
          currency: t.currency,
          label: t.label,
          type: t.type,
          categoryName: t.categoryId ? (catName.get(t.categoryId) ?? null) : null,
          source: t.source,
        })),
      })),
    };
  }

  /** Merge an export into the user's data. Idempotent on natural keys where possible. */
  async import(userId: string, data: DataExport) {
    const summary = { accounts: 0, holdings: 0, balances: 0, transactions: 0, categories: 0 };

    // Categories first (flat then parent links kept simple: create by name).
    const catByName = new Map<string, string>();
    for (const c of await this.prisma.category.findMany({ where: { userId } })) {
      catByName.set(c.name, c.id);
    }
    for (const c of data.categories ?? []) {
      if (!catByName.has(c.name)) {
        const created = await this.prisma.category.create({ data: { userId, name: c.name } });
        catByName.set(c.name, created.id);
        summary.categories++;
      }
    }

    for (const acc of data.accounts ?? []) {
      let account = await this.prisma.account.findFirst({
        where: { userId, name: acc.name, type: acc.type },
      });
      if (!account) {
        account = await this.prisma.account.create({
          data: {
            userId,
            name: acc.name,
            type: acc.type,
            institution: acc.institution,
            currency: acc.currency,
            syncMode: acc.syncMode,
            connectorMeta: (acc.connectorMeta ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        });
        summary.accounts++;
      }

      for (const h of acc.holdings ?? []) {
        const asset = await this.resolveAsset(userId, h.asset);
        const existing = await this.prisma.holding.findFirst({
          where: { accountId: account.id, assetId: asset.id },
        });
        if (existing) {
          await this.prisma.holding.update({
            where: { id: existing.id },
            data: { quantity: h.quantity, costBasis: h.costBasis },
          });
        } else {
          await this.prisma.holding.create({
            data: {
              accountId: account.id,
              assetId: asset.id,
              quantity: h.quantity,
              costBasis: h.costBasis,
            },
          });
          summary.holdings++;
        }
      }

      for (const b of acc.manualBalances ?? []) {
        await this.prisma.manualBalance.upsert({
          where: { accountId_date: { accountId: account.id, date: new Date(b.date) } },
          create: {
            accountId: account.id,
            date: new Date(b.date),
            balance: b.balance,
            currency: b.currency,
          },
          update: { balance: b.balance },
        });
        summary.balances++;
      }

      if (acc.transactions?.length) {
        const rows = acc.transactions.map((t) => ({
          accountId: account!.id,
          date: new Date(t.date),
          amount: t.amount,
          currency: t.currency,
          label: t.label,
          type: t.type,
          source: t.source ?? 'import',
          categoryId: t.categoryName ? (catByName.get(t.categoryName) ?? null) : null,
          dedupHash: dedupKey({ date: t.date, amount: t.amount, label: t.label }),
        }));
        const before = await this.prisma.transaction.count({ where: { accountId: account.id } });
        await this.prisma.transaction.createMany({ data: rows, skipDuplicates: true });
        const after = await this.prisma.transaction.count({ where: { accountId: account.id } });
        summary.transactions += after - before;
      }
    }

    return summary;
  }

  private async resolveAsset(
    userId: string,
    a: DataExport['accounts'][number]['holdings'][number]['asset'],
  ) {
    const where: Prisma.AssetWhereInput = a.isin
      ? { userId, isin: a.isin }
      : a.coingeckoId
        ? { userId, coingeckoId: a.coingeckoId }
        : { userId, kind: a.kind, ticker: a.ticker };
    const existing = await this.prisma.asset.findFirst({ where });
    if (existing) return existing;
    return this.prisma.asset.create({
      data: {
        userId,
        kind: a.kind,
        isin: a.isin,
        ticker: a.ticker,
        coingeckoId: a.coingeckoId,
        name: a.name,
        currency: a.currency,
      },
    });
  }
}
