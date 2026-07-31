import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { dedupKey } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';

export type ExportScope = 'personal' | 'full';

/** Natural key of an asset: no ids travel in an export, so this is how a row names one. */
interface ExportedAsset {
  kind: string;
  isin: string | null;
  ticker: string | null;
  coingeckoId: string | null;
  name: string;
  currency: string;
}

// Versioned, self-contained, human-editable dump of a user's data.
//
// The two scopes split on one line: `personal` is everything that is lost forever if
// the database is gone, `full` is that plus everything a rebuild would recompute on
// its own. So the derived tables (snapshots, market prices, achievements) are the only
// keys that vary, and they are absent from a `personal` export rather than empty.
export interface DataExport {
  schemaVersion: 2;
  exportedAt: string;
  scope: ExportScope;
  /** Hand-answered questionnaire (birth date, employment, salary...). Unrecoverable. */
  investorProfile: unknown;
  /** Palette, theme, language, default window, hidden tiles... Unrecoverable. */
  preferences: unknown;
  categories: Array<{ name: string; parentName: string | null }>;
  accounts: Array<{
    name: string;
    type: string;
    institution: string | null;
    currency: string;
    syncMode: string;
    connectorMeta: unknown;
    archivedAt: string | null;
    openedAt: string | null;
    costBasis: string | null;
    loanOriginalPrincipal: string | null;
    loanRatePct: string | null;
    loanTermMonths: number | null;
    /** The property a financing loan funds, named the way accounts are named here. */
    linkedAccountName: string | null;
    realEstateKind: string | null;
    areaSqm: number | null;
    address: string | null;
    builtYear: number | null;
    details: unknown;
    holdings: Array<{
      asset: ExportedAsset;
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
    /** Deletions. Removing a line is a decision the user made, and nothing recomputes it. */
    deletedTransactions: Array<{ dedupHash: string; deletedAt: string }>;
    /** Dated buy/sell lots. The user's own history, not derivable from anything else. */
    trades: Array<{
      asset: ExportedAsset | null;
      isin: string | null;
      securityName: string | null;
      date: string;
      side: string;
      quantity: string;
      unitPrice: string;
      amount: string;
      fee: string | null;
      currency: string;
      source: string | null;
    }>;
  }>;
  /** `full` only: one derived daily point per user, recomputable from accounts and prices. */
  snapshots?: Array<{
    date: string;
    gross: string;
    liabilities: string;
    net: string;
    breakdown: unknown;
  }>;
  /**
   * `full` only: market data, refetchable from Yahoo and CoinGecko. Grouped by asset
   * because the series repeat one natural key over thousands of points, and limited to
   * the assets this user actually reaches: PriceHistory has no `userId`, it hangs off
   * Asset, so exporting the table as it stands would leak what other people hold.
   */
  prices?: Array<{
    asset: ExportedAsset;
    points: Array<{ date: string; price: string; currency: string }>;
  }>;
  /** `full` only: gamification, re-earned from the underlying data. */
  achievements?: Array<{ key: string; unlockedAt: string; seenAt: string | null }>;
}

function assetKey(a: ExportedAsset): ExportedAsset {
  return {
    kind: a.kind,
    isin: a.isin,
    ticker: a.ticker,
    coingeckoId: a.coingeckoId,
    name: a.name,
    currency: a.currency,
  };
}

@Injectable()
export class DataIoService {
  constructor(private readonly prisma: PrismaService) {}

  async export(userId: string, scope: ExportScope): Promise<DataExport> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { investorProfile: true, preferences: true },
    });

    const categories = await this.prisma.category.findMany({ where: { userId } });
    const catName = new Map(categories.map((c) => [c.id, c.name]));

    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'asc' } },
        transactions: { orderBy: { date: 'asc' } },
        deletedTransactions: { orderBy: { deletedAt: 'asc' } },
        trades: { include: { asset: true }, orderBy: { date: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    // The loan-to-property link is stored as an id; an export names accounts, so resolve it.
    const accName = new Map(accounts.map((a) => [a.id, a.name]));

    const base: DataExport = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      scope,
      investorProfile: user?.investorProfile ?? null,
      preferences: user?.preferences ?? null,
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
        archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
        openedAt: a.openedAt ? a.openedAt.toISOString().slice(0, 10) : null,
        costBasis: a.costBasis ? a.costBasis.toString() : null,
        loanOriginalPrincipal: a.loanOriginalPrincipal ? a.loanOriginalPrincipal.toString() : null,
        loanRatePct: a.loanRatePct ? a.loanRatePct.toString() : null,
        loanTermMonths: a.loanTermMonths,
        linkedAccountName: a.linkedAccountId ? (accName.get(a.linkedAccountId) ?? null) : null,
        realEstateKind: a.realEstateKind,
        areaSqm: a.areaSqm,
        address: a.address,
        builtYear: a.builtYear,
        details: a.details,
        holdings: a.holdings.map((h) => ({
          asset: assetKey(h.asset),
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
        deletedTransactions: a.deletedTransactions.map((d) => ({
          dedupHash: d.dedupHash,
          deletedAt: d.deletedAt.toISOString(),
        })),
        trades: a.trades.map((t) => ({
          asset: t.asset ? assetKey(t.asset) : null,
          isin: t.isin,
          securityName: t.securityName,
          date: t.date.toISOString().slice(0, 10),
          side: t.side,
          quantity: t.quantity.toString(),
          unitPrice: t.unitPrice.toString(),
          amount: t.amount.toString(),
          fee: t.fee ? t.fee.toString() : null,
          currency: t.currency,
          source: t.source,
        })),
      })),
    };

    if (scope === 'personal') return base;

    // Everything below is recomputable, which is exactly why it is `full` only.
    const [snapshots, achievements] = await Promise.all([
      this.prisma.netWorthSnapshot.findMany({ where: { userId }, orderBy: { date: 'asc' } }),
      this.prisma.userAchievement.findMany({ where: { userId }, orderBy: { unlockedAt: 'asc' } }),
    ]);

    return {
      ...base,
      snapshots: snapshots.map((s) => ({
        date: s.date.toISOString().slice(0, 10),
        gross: s.gross.toString(),
        liabilities: s.liabilities.toString(),
        net: s.net.toString(),
        breakdown: s.breakdown,
      })),
      prices: await this.exportPrices(accounts),
      achievements: achievements.map((a) => ({
        key: a.key,
        unlockedAt: a.unlockedAt.toISOString(),
        seenAt: a.seenAt ? a.seenAt.toISOString() : null,
      })),
    };
  }

  /**
   * Price series for the assets this user actually reaches, through a holding or a
   * trade. PriceHistory carries no `userId`, so a plain findMany would hand out every
   * other reader's asset list along with a payload nobody wants to download.
   */
  private async exportPrices(
    accounts: Array<{
      holdings: Array<{ asset: ExportedAsset & { id: string } }>;
      trades: Array<{ asset: (ExportedAsset & { id: string }) | null }>;
    }>,
  ): Promise<NonNullable<DataExport['prices']>> {
    const assets = new Map<string, ExportedAsset>();
    for (const a of accounts) {
      for (const h of a.holdings) assets.set(h.asset.id, assetKey(h.asset));
      for (const t of a.trades) if (t.asset) assets.set(t.asset.id, assetKey(t.asset));
    }
    if (assets.size === 0) return [];

    const rows = await this.prisma.priceHistory.findMany({
      where: { assetId: { in: [...assets.keys()] } },
      orderBy: [{ assetId: 'asc' }, { date: 'asc' }],
    });

    const byAsset = new Map<string, NonNullable<DataExport['prices']>[number]>();
    for (const r of rows) {
      const asset = assets.get(r.assetId);
      if (!asset) continue;
      let group = byAsset.get(r.assetId);
      if (!group) {
        group = { asset, points: [] };
        byAsset.set(r.assetId, group);
      }
      group.points.push({
        date: r.date.toISOString().slice(0, 10),
        price: r.price.toString(),
        currency: r.currency,
      });
    }
    return [...byAsset.values()];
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
