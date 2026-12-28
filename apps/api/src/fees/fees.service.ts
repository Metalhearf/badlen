import { Inject, Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { Decimal } from 'decimal.js';
import { accountCategoryOf, round2 } from '@badlen/shared';
import { toDecimal } from '../prisma/columns';
import { DB, type Db } from '../prisma/db';
import { PositionsService } from '../positions/positions.service';
import { ValuationService } from '../accounts/valuation.service';
import { lotKey } from '../common/lot-quantity';
import { FUND_KINDS, projectOngoingCharges } from './projection';
import { isInvestedAccount, isInvestedLine } from './invested-book';

/**
 * The categories whose accounts a platform can bill: securities envelopes, crypto,
 * crowdlending, paper real estate and the current account. Property, loans and regulated
 * savings carry no custody fee, so asking for one only inflates the count of what is
 * undeclared.
 */
const PLATFORM_FEE_CATEGORIES = ['investissement', 'crypto', 'crowdlending', 'papier', 'courant'];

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
   * charges at `ter`, plus `platformAmount`, the declared annual platform fees. `amount` is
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
      /**
       * EUR per year, null when not declared. Never zero for "not declared". When the fee
       * is declared as `annualPct`, that rate of the account's value today.
       */
      annual: number | null;
      /** The declared percentage of the account's value per year, null when in euros. */
      annualPct: number | null;
    }[];
    /** Open accounts declaring nothing; every total in this block is short of them. */
    undeclared: number;
    /** Open accounts in total, so the count above can be read as a share of something. */
    openAccounts: number;
    /**
     * The declared annual fees of the open accounts, EUR per year, or null when none
     * declares one. A closed account is charged nothing next year.
     */
    annual: number | null;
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
  platformFeeAnnualPct: { toString(): string } | null;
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
 * and `pctOfInvested` would inherit the mix). The annual amount enters `projected`, a
 * percentage at today's value of the account, held flat like the funds' own charges.
 */
@Injectable()
export class FeesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly positions: PositionsService,
    private readonly valuation: ValuationService,
  ) {}

  async build(userId: string): Promise<FeesResponse> {
    const [{ positions }, accounts] = await Promise.all([
      this.positions.computeForUser(userId),
      this.readAccounts(userId),
    ]);
    /** One category map from `accountCategoryOf`, so three columns and the wealth screen agree. */
    const categoryOf = new Map(accounts.map((a) => [a.id, accountCategoryOf(a)]));

    let holdingsFees = new Decimal(0);
    let bookValue = new Decimal(0);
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
      if (p.value !== null) bookValue = bookValue.plus(p.value);
      // A share has no ongoing charge: it stays in the fees paid and the book's value, out
      // of the funds' list and of the projection.
      if (!FUND_KINDS.includes(p.kind)) continue;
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
    const txs = await this.db.orm.public.Transaction.where((t) => t.account.some({ userId }))
      .where((t) => or(t.fee.isNotNull(), t.tax.isNotNull()))
      .select('fee', 'tax', 'date')
      .include('account', (a) => a.select('id', 'name', 'type'))
      .all();
    let transactionFees = new Decimal(0);
    const byYear = new Map<number, Decimal>();
    for (const t of txs) {
      // A refined include is typed nullable whatever the relation; `accountId` is required.
      const account = t.account!;
      if (!isInvestedAccount(account.type)) continue;
      const amount = (toDecimal(t.fee) ?? new Decimal(0)).plus(toDecimal(t.tax) ?? 0);
      if (amount.isZero()) continue;
      transactionFees = transactionFees.plus(amount);
      const year = t.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
      const acc = byAccount.get(account.id) ?? {
        name: account.name,
        category: categoryOf.get(account.id) ?? 'autre',
        fees: new Decimal(0),
      };
      acc.fees = acc.fees.plus(amount);
      byAccount.set(account.id, acc);
    }

    /**
     * The dated brokerage, added to the years alone: `holdingsFees` already holds these
     * euros. Only orders of an invested line that still exists: deleting a line leaves
     * its orders on file (accounts.service.ts).
     */
    const [heldLines, orders] = await Promise.all([
      this.db.orm.public.Holding.where((h) => h.account.some({ userId }))
        .select('accountId', 'assetId')
        .include('account', (a) => a.select('type'))
        .include('asset', (a) => a.select('kind'))
        .all(),
      // Unordered: a sum of fees.
      this.db.orm.public.Trade.where((t) => t.account.some({ userId }))
        .where((t) => t.fee.isNotNull())
        .select('accountId', 'assetId', 'fee', 'date')
        .all(),
    ]);
    const held = new Set(
      heldLines
        .filter((h) => isInvestedLine({ accountType: h.account!.type, kind: h.asset!.kind }))
        .map((h) => lotKey(h.accountId, h.assetId)),
    );
    for (const o of orders) {
      if (!o.assetId || !held.has(lotKey(o.accountId, o.assetId))) continue;
      const amount = toDecimal(o.fee) ?? new Decimal(0);
      if (amount.isZero()) continue;
      const year = o.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
    }

    const totalPaid = holdingsFees.plus(transactionFees);
    const { avgTer, projected } = projectOngoingCharges(funds);
    const investedValue = bookValue;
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
   * The annual figure counts open accounts only.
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
    // The wealth screen's own value of each account, read only when a rate needs it.
    const valueOf = new Map<string, string>();
    if (accounts.some((a) => a.platformFeeAnnualPct != null)) {
      for (const v of (await this.valuation.computeForUser(userId)).accounts) {
        valueOf.set(v.id, v.valueEur);
      }
    }

    let annual: Decimal | null = null;
    let undeclared = 0;
    let openAccounts = 0;
    const rows: FeesResponse['platform']['accounts'] = [];

    for (const a of accounts) {
      const archived = a.archivedAt !== null;
      // An account that cannot carry a fee stays listed only if a fee was declared on it, so
      // the figure is not lost.
      if (
        !PLATFORM_FEE_CATEGORIES.includes(categoryOf.get(a.id) ?? 'autre') &&
        a.platformFeeAnnual == null &&
        a.platformFeeAnnualPct == null
      )
        continue;
      // Against null, not truthiness: a declared zero is a declaration.
      const pct =
        a.platformFeeAnnualPct != null ? new Decimal(a.platformFeeAnnualPct.toString()) : null;
      const declaredAnnual =
        pct !== null
          ? pct.mul(valueOf.get(a.id) ?? 0).div(100)
          : a.platformFeeAnnual != null
            ? new Decimal(a.platformFeeAnnual.toString())
            : null;

      if (!archived) {
        openAccounts += 1;
        if (declaredAnnual === null) undeclared += 1;
        else annual = (annual ?? new Decimal(0)).plus(declaredAnnual);
      }

      rows.push({
        accountId: a.id,
        name: a.name,
        category: categoryOf.get(a.id) ?? 'autre',
        archived,
        annual: declaredAnnual !== null ? round2(declaredAnnual) : null,
        annualPct: pct !== null ? pct.toNumber() : null,
      });
    }

    return {
      response: {
        accounts: rows,
        undeclared,
        openAccounts,
        annual: annual !== null ? round2(annual) : null,
      },
      // Zero, not null: a term of a sum; `undeclared` carries what is missing.
      projected: annual !== null ? round2(annual.mul(years)) : 0,
    };
  }

  /**
   * Every account with what the page needs; `type` and `realEstateKind` travel together
   * because `accountCategoryOf` reads both.
   */
  private async readAccounts(userId: string): Promise<AccountRow[]> {
    return await this.db.orm.public.Account.where({ userId })
      .select(
        'id',
        'name',
        'type',
        'realEstateKind',
        'archivedAt',
        'platformFeeAnnual',
        'platformFeeAnnualPct',
      )
      .orderBy((a) => a.name.asc())
      .all();
  }
}
