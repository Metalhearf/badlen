import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { accountCategoryOf, round2 } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PositionsService } from '../positions/positions.service';
import { lotKey, readLots } from '../common/lot-quantity';
import { projectOngoingCharges } from './projection';
import { isInvestedAccount, isInvestedLine } from './invested-book';

export interface FeesResponse {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  /**
   * `totalPaid` over `investedValue`, as a percentage: every euro of fee paid since the
   * beginning over today's value, not an annual rate. Null when there is no invested value
   * to divide by; "0,00 %" would say the portfolio costs nothing.
   */
  pctOfInvested: number | null;
  avgTer: number | null;
  /**
   * What holding this portfolio costs over `years`: `terAmount`, the funds' ongoing
   * charges at `ter`, plus `platformAmount`, the declared flat annual amounts. `amount` is
   * the sum the tile prints. `platformAmount` is zero when nothing is declared, a floor
   * while `platform.undeclared` is above zero.
   */
  projected: {
    years: number;
    amount: number;
    ter: number;
    terAmount: number;
    platformAmount: number;
  };
  byAccount: { accountId: string; name: string; category: string; fees: number }[];
  /**
   * What was paid each year: the fees and taxes of the operations and the brokerage of the
   * orders. A fee typed on a line carries no date, so these never add up to `totalPaid`.
   */
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    // Null when the line has no known price.
    value: number | null;
    annualCost: number | null;
  }[];
  /**
   * What the reader declared their platforms take, account by account, and how much they
   * have not told us. No schedule of charges ships. A declared zero is an answer; only
   * null is "not told".
   */
  platform: {
    /**
     * Every account, archived ones flagged, declared or not: the rows that say nothing are
     * what makes the gap visible.
     */
    accounts: {
      accountId: string;
      name: string;
      category: string;
      /** Closed: outside `annual`, outside the projection, outside `undeclared`. */
      archived: boolean;
      /** EUR per year, null when not declared. Never zero for "not declared". */
      annual: number | null;
      /** EUR per operation, null when not declared. */
      perOperation: number | null;
      /** Operations on file for this account: its bank operations and its orders. */
      operations: number;
      /** `perOperation` times `operations`, null when no amount is declared. */
      perOperationToDate: number | null;
    }[];
    /** Open accounts declaring neither figure; every total in this block is short of them. */
    undeclared: number;
    /** Open accounts in total, so the count above can be read as a share of something. */
    openAccounts: number;
    /**
     * The declared flat annual amounts of the open accounts, EUR per year, or null when
     * none declares one. A closed account is charged nothing next year.
     */
    annual: number | null;
    /**
     * The declared per-operation amounts times the operations on file, archived accounts
     * included, or null. About the operations this application holds, not what the
     * platform billed: an import starting late undercounts.
     */
    perOperationToDate: number | null;
    /** The operations the figure above was multiplied over. */
    operations: number;
  };
}

/** One account, as `readAccounts` selects it for the whole of this page. */
interface AccountRow {
  id: string;
  name: string;
  type: string;
  /** What sort of property, on the one type that has sorts. `accountCategoryOf` reads it. */
  realEstateKind: string | null;
  archivedAt: Date | null;
  /** Typed by what this file does with them, one `toString`, so tests can pass strings. */
  platformFeeAnnual: { toString(): string } | null;
  platformFeePerOperation: { toString(): string } | null;
}

/**
 * The fees journal: what a portfolio has cost and what holding it will cost. Every euro
 * paid below is the invested book's (`invested-book.ts`); the declared platform fees are
 * the one block listing every account.
 *
 * The per-line fees arrive resolved on the position rows (`heldFees`), so this page and a
 * line's lot table print one total. They are summed after rounding, which is a no-op only
 * because both fee columns hold two decimals.
 *
 * `byYear` reads the orders itself, since a line's fees are one undated figure and
 * brokerage is most of what a portfolio of dated buys pays. Nothing here guesses; the one
 * invented figure is in `projectOngoingCharges`.
 *
 * Declared platform fees stay out of the euros paid (no statement of them is on file,
 * and `pctOfInvested` would inherit the mix). The annual amount enters `projected`; the
 * per-operation amount does not, since the future number of operations is unknown, and
 * answers the past instead with its count beside it.
 */
@Injectable()
export class FeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly positions: PositionsService,
  ) {}

  async build(userId: string): Promise<FeesResponse> {
    const [{ positions }, accounts] = await Promise.all([
      this.positions.computeForUser(userId),
      this.readAccounts(userId),
    ]);
    /** One category map from `accountCategoryOf`, so three columns and the wealth screen agree. */
    const categoryOf = new Map(accounts.map((a) => [a.id, accountCategoryOf(a)]));

    let holdingsFees = new Decimal(0);
    const byAccount = new Map<string, { name: string; category: string; fees: Decimal }>();
    const funds: FeesResponse['funds'] = [];

    // One gate for the fees and the base they are divided by (`invested-book.ts`).
    for (const p of positions) {
      if (!isInvestedLine(p)) continue;
      const lineFees = p.feesTotal === null ? null : new Decimal(p.feesTotal);
      if (lineFees && !lineFees.isZero()) {
        holdingsFees = holdingsFees.plus(lineFees);
        const acc = byAccount.get(p.accountId) ?? {
          name: p.accountName,
          category: categoryOf.get(p.accountId) ?? 'autre',
          fees: new Decimal(0),
        };
        acc.fees = acc.fees.plus(lineFees);
        byAccount.set(p.accountId, acc);
      }
      const annualCost =
        p.ter != null && p.value !== null ? new Decimal(p.value).mul(p.ter).div(100) : null;
      funds.push({
        holdingId: p.id,
        accountId: p.accountId,
        name: p.name,
        accountName: p.accountName,
        ter: p.ter,
        // `round2` converts to a number and rounds nothing: the figure is already in cents.
        value: p.value === null ? null : round2(p.value),
        annualCost: annualCost ? round2(annualCost) : null,
      });
    }

    // Transaction-level fees and taxes (dated), grouped by year and by account.
    const txs = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        OR: [{ fee: { not: null } }, { tax: { not: null } }],
      },
      select: {
        fee: true,
        tax: true,
        date: true,
        account: { select: { id: true, name: true, type: true } },
      },
    });
    let transactionFees = new Decimal(0);
    const byYear = new Map<number, Decimal>();
    for (const t of txs) {
      if (!isInvestedAccount(t.account.type)) continue;
      const amount = new Decimal(t.fee?.toString() ?? '0').plus(t.tax?.toString() ?? '0');
      if (amount.isZero()) continue;
      transactionFees = transactionFees.plus(amount);
      const year = t.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
      const acc = byAccount.get(t.account.id) ?? {
        name: t.account.name,
        category: categoryOf.get(t.account.id) ?? 'autre',
        fees: new Decimal(0),
      };
      acc.fees = acc.fees.plus(amount);
      byAccount.set(t.account.id, acc);
    }

    /**
     * The dated brokerage, added to the years alone: `holdingsFees` already holds these
     * euros. Only orders of an invested line that still exists: deleting a line leaves
     * its orders on file (accounts.service.ts).
     */
    const [heldLines, orders] = await Promise.all([
      this.prisma.holding.findMany({
        where: { account: { userId } },
        select: {
          accountId: true,
          assetId: true,
          account: { select: { type: true } },
          asset: { select: { kind: true } },
        },
      }),
      // Unordered: a sum of fees.
      readLots(this.prisma, {
        where: { account: { userId }, fee: { not: null } },
        order: 'unordered',
        select: { accountId: true, assetId: true, fee: true, date: true },
      }),
    ]);
    const held = new Set(
      heldLines
        .filter((h) => isInvestedLine({ accountType: h.account.type, kind: h.asset.kind }))
        .map((h) => lotKey(h.accountId, h.assetId)),
    );
    for (const o of orders) {
      if (!o.assetId || !held.has(lotKey(o.accountId, o.assetId))) continue;
      const amount = new Decimal(o.fee?.toString() ?? '0');
      if (amount.isZero()) continue;
      const year = o.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
    }

    const totalPaid = holdingsFees.plus(transactionFees);
    const { investedValue, avgTer, projected } = projectOngoingCharges(funds);
    const platform = await this.declaredPlatformFees(userId, accounts, categoryOf, projected.years);

    return {
      totalPaid: round2(totalPaid),
      holdingsFees: round2(holdingsFees),
      transactionFees: round2(transactionFees),
      investedValue: round2(investedValue),
      pctOfInvested: investedValue.gt(0) ? round2(totalPaid.div(investedValue).mul(100)) : null,
      avgTer: avgTer != null ? round2(avgTer) : null,
      // The two parts travel beside the sum so the screen can name what it is made of.
      projected: {
        ...projected,
        terAmount: projected.amount,
        platformAmount: platform.projected,
        amount: round2(new Decimal(projected.amount).plus(platform.projected)),
      },
      byAccount: [...byAccount.entries()]
        .map(([accountId, v]) => ({
          accountId,
          name: v.name,
          category: v.category,
          fees: round2(v.fees),
        }))
        .sort((a, b) => b.fees - a.fees),
      byYear: [...byYear.entries()]
        .map(([year, v]) => ({ year, fees: round2(v) }))
        .sort((a, b) => a.year - b.year),
      // Biggest lines first; the ones we cannot value sit at the end.
      funds: funds.sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
      platform: platform.response,
    };
  }

  /**
   * What the reader declared their platforms take, per account, and what that adds up to.
   * Rows and categories are handed in so the two cards cannot spell an account two ways.
   *
   * Operations are `Transaction` and `Trade` together: per-movement and per-order billing
   * are the same tariff line. The annual figure counts open accounts only; the
   * per-operation figure counts archived ones too, since their operations happened.
   */
  private async declaredPlatformFees(
    userId: string,
    accounts: AccountRow[],
    categoryOf: Map<string, string>,
    years: number,
  ): Promise<{
    response: FeesResponse['platform'];
    /** The declared annual amounts over `years`, rounded once. Zero when none is declared. */
    projected: number;
  }> {
    const [txCounts, tradeCounts] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['accountId'],
        where: { account: { userId } },
        _count: { _all: true },
      }),
      this.prisma.trade.groupBy({
        by: ['accountId'],
        where: { account: { userId } },
        _count: { _all: true },
      }),
    ]);

    const operationsPerAccount = new Map<string, number>();
    for (const row of [...txCounts, ...tradeCounts]) {
      operationsPerAccount.set(
        row.accountId,
        (operationsPerAccount.get(row.accountId) ?? 0) + row._count._all,
      );
    }

    let annual: Decimal | null = null;
    let perOperationToDate: Decimal | null = null;
    let operations = 0;
    let undeclared = 0;
    let openAccounts = 0;
    const rows: FeesResponse['platform']['accounts'] = [];

    for (const a of accounts) {
      const archived = a.archivedAt !== null;
      // Against null, not truthiness: a declared zero is a declaration.
      const declaredAnnual =
        a.platformFeeAnnual != null ? new Decimal(a.platformFeeAnnual.toString()) : null;
      const declaredPerOp =
        a.platformFeePerOperation != null
          ? new Decimal(a.platformFeePerOperation.toString())
          : null;
      const accountOperations = operationsPerAccount.get(a.id) ?? 0;

      if (!archived) {
        openAccounts += 1;
        if (declaredAnnual === null && declaredPerOp === null) undeclared += 1;
        if (declaredAnnual !== null) annual = (annual ?? new Decimal(0)).plus(declaredAnnual);
      }

      let toDate: Decimal | null = null;
      if (declaredPerOp !== null) {
        toDate = declaredPerOp.mul(accountOperations);
        perOperationToDate = (perOperationToDate ?? new Decimal(0)).plus(toDate);
        operations += accountOperations;
      }

      rows.push({
        accountId: a.id,
        name: a.name,
        category: categoryOf.get(a.id) ?? 'autre',
        archived,
        annual: declaredAnnual !== null ? round2(declaredAnnual) : null,
        perOperation: declaredPerOp !== null ? round2(declaredPerOp) : null,
        operations: accountOperations,
        perOperationToDate: toDate !== null ? round2(toDate) : null,
      });
    }

    return {
      response: {
        accounts: rows,
        undeclared,
        openAccounts,
        annual: annual !== null ? round2(annual) : null,
        perOperationToDate: perOperationToDate !== null ? round2(perOperationToDate) : null,
        operations,
      },
      // Zero, not null: a term of a sum; `undeclared` carries what is missing.
      projected: annual !== null ? round2(annual.mul(years)) : 0,
    };
  }

  /**
   * Every account with what the page needs; `type` and `realEstateKind` travel together
   * because `accountCategoryOf` reads both.
   */
  private readAccounts(userId: string): Promise<AccountRow[]> {
    return this.prisma.account.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        type: true,
        realEstateKind: true,
        archivedAt: true,
        platformFeeAnnual: true,
        platformFeePerOperation: true,
      },
      orderBy: { name: 'asc' },
    });
  }
}
