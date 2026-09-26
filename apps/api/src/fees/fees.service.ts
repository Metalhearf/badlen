import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { accountCategoryOf } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PositionsService } from '../positions/positions.service';
import { lotKey, readLots } from '../common/lot-quantity';
import { round2 } from '../common/num';
import { INVESTED_KINDS, projectOngoingCharges } from './projection';

export interface FeesResponse {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  /**
   * `totalPaid` over `investedValue`, as a percentage, and null when there is no invested
   * value to divide by.
   *
   * Null and not zero, which is the whole reason it is nullable. A reader holding coins and
   * a livret pays brokerage and account fees and holds no fund: their `investedValue` is
   * zero, and a tile reading "0,00 %" told them their portfolio costs them nothing, which
   * is a claim, and a false one. There is no ratio to state and the screen says so.
   *
   * What it is, said here because the tile is one figure and the reader will take it for a
   * rate: the numerator is every euro of fee on file since the beginning and the
   * denominator is the value of the invested lines today. It is not an annual rate, and the
   * two are not even over the same accounts, since a fee paid on a crypto or a crowdlending
   * account counts above while that account's value counts nowhere below. The screen says
   * both of those in its own words.
   */
  pctOfInvested: number | null;
  avgTer: number | null;
  /**
   * What holding this portfolio costs over `years`, and the two things it is made of.
   *
   * `terAmount` is the funds' ongoing charges, straight out of `projectOngoingCharges`
   * and unchanged: `ter` is the rate it ran at. `platformAmount` is the flat annual
   * amounts the reader declared their platforms take, carried over the same horizon.
   * `amount` is the two together, and it is the only one of them a tile prints.
   *
   * `platformAmount` is zero rather than null when nothing is declared, and that is the
   * one figure in this block that needs a sentence beside it rather than beneath it: it
   * is a floor and not a total. `platform.undeclared` says how many accounts the reader
   * has told us nothing about, and while it is above zero this projection is missing
   * whatever those accounts charge. The screen says so instead of letting a complete
   * looking figure stand.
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
   * What was paid each year, from the two things on file that carry a date: the fees and
   * taxes of the operations, and the brokerage of the orders. A fee typed on a line itself
   * carries no date and is in no bar, which is why these never add up to `totalPaid`.
   */
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    // Null when the line has no known price: its value, and therefore the annual
    // cost its TER represents, cannot be stated.
    value: number | null;
    annualCost: number | null;
  }[];
  /**
   * What the reader declared their platforms take, account by account, and how much of
   * that they have not told us.
   *
   * Declared and never derived. This application ships no bareme: what a broker charges
   * for holding an account differs per platform, changes when it is renegotiated, and a
   * self-hoster has neither of this repository's own banks -- a table of rates in here
   * would be wrong for most readers and stale for the rest. So the two figures are the
   * reader's own, read off their statement, and an account they have said nothing about
   * has unknown fees rather than none.
   *
   * A declared zero is therefore not the same row as an undeclared one, and both exist: a
   * reader who read their statement and found no custody fee has answered, and this block
   * counts them among the answered. Only null is "not told".
   */
  platform: {
    /**
     * Every account this reader holds, archived ones included and flagged, whether or not
     * anything is declared for it. All of them, because an account missing from this list
     * is an account the reader cannot declare anything for, and because the rows that say
     * nothing are the point of the card: they are what makes the gap visible.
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
    /**
     * Open accounts for which neither figure is declared. The count the screen prints
     * rather than a zero: it is how much of the cost of holding this portfolio the
     * application has not been told, and every total in this block is short of it.
     */
    undeclared: number;
    /** Open accounts in total, so the count above can be read as a share of something. */
    openAccounts: number;
    /**
     * The declared flat annual amounts of the accounts still open, EUR per year. Null
     * when no open account declares one -- there is no annual pace to state, and zero
     * would state that the platforms take nothing.
     *
     * Archived accounts are left out: a closed account is charged nothing next year, and
     * this figure exists to be multiplied by years to come.
     */
    annual: number | null;
    /**
     * What the declared per-operation amounts come to over the operations on file, EUR,
     * archived accounts included. Null when no account declares one.
     *
     * Derived from a count and said to be: `operations` travels beside it so the reader
     * sees what it was multiplied by. It is a statement about the operations this
     * application holds and not about what the platform billed -- an import that starts
     * in 2021 undercounts a portfolio opened in 2014, and nothing here can know that.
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
  /**
   * The two declared tariffs, read for their digits and nothing else. Named by what this
   * file does with them -- one `toString` into a `Decimal` -- so a test can hand plain
   * strings and a Prisma decimal still fits.
   */
  platformFeeAnnual: { toString(): string } | null;
  platformFeePerOperation: { toString(): string } | null;
}

/**
 * Fees "journal": consolidates what we already know (per-line fees, transaction fees/taxes,
 * fund TER) into one view.
 *
 * The per-line fees arrive already resolved, on the position rows: each line's are the fees
 * its dated lots state as soon as one of them states a fee, and the amount typed on the line
 * otherwise. Reading Holding.feesTotal here instead is what let this page print one total
 * while the lot table of the same line printed its own, with nothing saying which counted;
 * reading "the line has lots" as "the lots answered" is what made this page print a total
 * short of every euro of brokerage a fee-less import had left in the typed column, which on
 * an imported portfolio is most of what it has paid.
 *
 * Those per-line figures are summed after each has been rounded, which is safe here and
 * only here: both fee columns hold two decimals, so the rounding is a no-op and the sum is
 * exact. Widen either column and this becomes the sum-of-rounded-parts it looks like.
 *
 * That resolution is also why `byYear` reads the orders itself. A line's fees arrive as one
 * cumulative figure and a bar needs a date, so the card that shows what each year cost used
 * to be built out of the operations alone: it never saw a euro of brokerage, which is where
 * a portfolio of dated buys pays most of what it has paid, and it drew empty on a
 * demonstration with sixteen years of orders behind it.
 *
 * `totalPaid`, `holdingsFees`, `transactionFees`, `investedValue`, `pctOfInvested`,
 * `avgTer`, `byAccount`, `byYear` and each fund's `annualCost` guess nothing: every one
 * of them is a sum or a ratio of figures the reader entered or a source filled in, and
 * a line that misses one of them contributes nothing rather than a zero.
 *
 * `investedValue`, `avgTer` and the funds' half of `projected` come from
 * `projectOngoingCharges`, which is also what the Analyse tab of the accounts screen
 * reads for one category and for one account. What that rule assumes, and the one figure
 * it invents, are written there.
 *
 * **What the platform takes**, which is the fourth thing this page consolidates and the
 * only one nothing in this database could have known. The three above are read off lines,
 * operations and orders; droits de garde and frais de tenue de compte appear in none of
 * them, and they are charged by name on a statement this application has never seen. So
 * the reader declares them, per account, in the two shapes a platform charges: a flat
 * amount per year and a flat amount per operation. No bareme is shipped -- see the
 * `platform` docblock above for why, and the schema comment on the two columns for the
 * same reason said once more where somebody adding a default would read it.
 *
 * Where they enter, and where they deliberately do not, because a declared tariff is not
 * the same kind of thing as a euro that was paid:
 *
 *   - **Not in `totalPaid`, `holdingsFees`, `transactionFees`, `byAccount` or `byYear`.**
 *     Every one of those holds euros that are on file -- a fee somebody typed on a line,
 *     a fee an operation carries, brokerage an order carries -- and a declared annual rate
 *     is none of them: this database holds no statement of account fees and does not know
 *     how many years the platform has been charging them. Adding a rate to a tally of
 *     payments would make one figure out of two natures, and `pctOfInvested`, which
 *     divides `totalPaid`, would have inherited it silently.
 *   - **In `projected`, for the annual amount only**, as `platformAmount`: that is exactly
 *     what a flat amount per year over twenty years is, and it needs nothing invented.
 *   - **Nowhere in `projected`, for the per-operation amount.** The projection holds
 *     today's value flat and charges a rate against it; it says nothing about how many
 *     operations the reader will place over twenty years, and inventing a cadence out of
 *     the last few years of their file would be the one guess this whole page exists not
 *     to make. It answers a past question instead, `platform.perOperationToDate`, over the
 *     operations on file and with that count printed beside it.
 *
 * And `projected` is a floor whenever `platform.undeclared` is above zero, since an
 * account nobody declared anything for contributes nothing to it. It is not written down
 * as zero anywhere and the screen never lets it read as complete: null and a count are
 * what this page answers with about what it was not told, exactly as `pctOfInvested` does.
 *
 * `projectOngoingCharges` is not where the annual amount was added, on purpose. That rule
 * weighs a scope of *lines* and the Analyse tab reads it for a category and for a single
 * account; a platform fee is charged on an account, and an account holding no line at all
 * still pays it, so it is not a figure that rule could ever have been handed. Its output
 * travels here untouched as `projected.terAmount`, and the two screens still answer
 * identically about the funds.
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
    /**
     * Which category each account of this reader is in, answered once for the whole page.
     *
     * Three places on this screen print a category -- the fees per account, the same rows
     * again in euros, and the declared platform fees -- and until 20 September 2026 each
     * one asked the coarse table, from the type alone. An SCPI therefore read "Immobilier"
     * here while the wealth screen read "Pierre-papier" for the very same account. One map,
     * built from `accountCategoryOf` off one read of the accounts, is what makes the three
     * incapable of disagreeing, and `readAccounts` says why they are read here rather than
     * where the platform card needed them.
     */
    const categoryOf = new Map(accounts.map((a) => [a.id, accountCategoryOf(a)]));

    let holdingsFees = new Decimal(0);
    const byAccount = new Map<string, { name: string; category: string; fees: Decimal }>();
    const funds: FeesResponse['funds'] = [];

    for (const p of positions) {
      if (p.feesTotal) {
        holdingsFees = holdingsFees.plus(p.feesTotal);
        const acc = byAccount.get(p.accountId) ?? {
          name: p.accountName,
          category: categoryOf.get(p.accountId) ?? 'autre',
          fees: new Decimal(0),
        };
        acc.fees = acc.fees.plus(p.feesTotal);
        byAccount.set(p.accountId, acc);
      }
      if (INVESTED_KINDS.includes(p.kind)) {
        const annualCost =
          p.ter != null && p.value !== null ? new Decimal(p.value).mul(p.ter).div(100) : null;
        funds.push({
          holdingId: p.id,
          accountId: p.accountId,
          name: p.name,
          accountName: p.accountName,
          ter: p.ter,
          value: p.value,
          annualCost: annualCost ? round2(annualCost.toNumber()) : null,
        });
      }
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
        account: { select: { id: true, name: true } },
      },
    });
    let transactionFees = new Decimal(0);
    const byYear = new Map<number, Decimal>();
    for (const t of txs) {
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
     * The dated brokerage, read off the orders that paid it, and added to the years alone.
     *
     * These are the very euros `holdingsFees` already holds: a line carrying dated orders
     * has its fees resolved from them, so adding them to a total here would count them
     * twice. They are read a second time for the one thing a line's cumulative figure
     * cannot answer, which is the year each euro left.
     *
     * Restricted to the orders of a line that still exists, because that is exactly what
     * the reading above counts: deleting a held line leaves its orders on file on purpose
     * (accounts.service.ts says why), and their fees would otherwise raise a bar that no
     * total on this page agrees with.
     */
    const [heldLines, orders] = await Promise.all([
      this.prisma.holding.findMany({
        where: { account: { userId } },
        select: { accountId: true, assetId: true },
      }),
      // Unordered: this adds up the brokerage stated on the orders of the lines still
      // held, and a total of fees is the same total whichever order the rows arrive in.
      readLots(this.prisma, {
        where: { account: { userId }, fee: { not: null } },
        order: 'unordered',
        select: { accountId: true, assetId: true, fee: true, date: true },
      }),
    ]);
    const held = new Set(heldLines.map((h) => lotKey(h.accountId, h.assetId)));
    for (const o of orders) {
      if (!o.assetId || !held.has(lotKey(o.accountId, o.assetId))) continue;
      const amount = new Decimal(o.fee?.toString() ?? '0');
      if (amount.isZero()) continue;
      const year = o.date.getUTCFullYear();
      byYear.set(year, (byYear.get(year) ?? new Decimal(0)).plus(amount));
    }

    const totalPaid = holdingsFees.plus(transactionFees);
    // The lines the projection weighs are exactly the invested ones listed above, so it
    // is handed that list rather than a second tally kept alongside it.
    const { investedValue, avgTer, projected } = projectOngoingCharges(funds);
    const platform = await this.declaredPlatformFees(userId, accounts, categoryOf, projected.years);

    return {
      totalPaid: round2(totalPaid.toNumber()),
      holdingsFees: round2(holdingsFees.toNumber()),
      transactionFees: round2(transactionFees.toNumber()),
      investedValue: round2(investedValue.toNumber()),
      pctOfInvested: investedValue.gt(0)
        ? round2(totalPaid.div(investedValue).mul(100).toNumber())
        : null,
      avgTer: avgTer != null ? round2(avgTer) : null,
      // The funds' projection and the declared platform fees over the same horizon, kept
      // apart in the shape and added up once, here. The tile prints `amount`; the two
      // parts travel so the screen can name what it is made of instead of asking the
      // reader to take one figure on trust.
      projected: {
        ...projected,
        terAmount: projected.amount,
        platformAmount: platform.projected,
        amount: round2(new Decimal(projected.amount).plus(platform.projected).toNumber()),
      },
      byAccount: [...byAccount.entries()]
        .map(([accountId, v]) => ({
          accountId,
          name: v.name,
          category: v.category,
          fees: round2(v.fees.toNumber()),
        }))
        .sort((a, b) => b.fees - a.fees),
      byYear: [...byYear.entries()]
        .map(([year, v]) => ({ year, fees: round2(v.toNumber()) }))
        .sort((a, b) => a.year - b.year),
      // Biggest lines first; the ones we cannot value sit at the end.
      funds: funds.sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
      platform: platform.response,
    };
  }

  /**
   * What the reader declared their platforms take, per account, and what that adds up to.
   *
   * Every account is read, not only the ones carrying a figure: a card that listed the
   * declared ones would be a card on which nothing was ever missing, and what is missing
   * is the thing this page has to be able to say. So `readAccounts` filters on nothing and
   * the two columns come back null on the accounts nobody has answered for.
   *
   * The rows and the categories are handed in rather than read again here: they are the
   * ones `build` already resolved, which is what keeps this card's category column and the
   * fees-per-account list from spelling one account's category two ways.
   *
   * The operation count is `Transaction` and `Trade` together, because both are things a
   * platform charging per operation charges for: a bank billing its checking account per
   * movement and a broker billing per order are the same tariff line on two kinds of
   * account. Counted in the database rather than by walking the rows, since nothing here
   * needs the rows themselves. An operation the reader has deleted is not counted: it is
   * off their file, and `DeletedTransaction` exists to keep an import from bringing it
   * back rather than to keep a tally.
   *
   * Two scopes, and they differ on purpose. The annual figure and the projection count the
   * accounts still open, because a closed account is charged nothing next year. The
   * per-operation figure counts every account including the archived ones, because the
   * operations of a closed account happened and cost what they cost. Both are said on the
   * screen; an archived row carries its flag so neither figure has to be explained twice.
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
      // Asked against null and not for truthiness, because a declared zero is a
      // declaration: a reader who read their statement and found no custody fee has told
      // us something, and it is the opposite of the account that says nothing. `0` would
      // be falsy if this column ever came back as a plain number.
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
        annual: declaredAnnual !== null ? round2(declaredAnnual.toNumber()) : null,
        perOperation: declaredPerOp !== null ? round2(declaredPerOp.toNumber()) : null,
        operations: accountOperations,
        perOperationToDate: toDate !== null ? round2(toDate.toNumber()) : null,
      });
    }

    return {
      response: {
        accounts: rows,
        undeclared,
        openAccounts,
        annual: annual !== null ? round2(annual.toNumber()) : null,
        perOperationToDate:
          perOperationToDate !== null ? round2(perOperationToDate.toNumber()) : null,
        operations,
      },
      // Zero and not null: this is a term of a sum, and the sentence about what it is
      // missing is carried by `undeclared` rather than by a hole in an amount.
      projected: annual !== null ? round2(annual.mul(years).toNumber()) : 0,
    };
  }

  /**
   * Every account this reader has, with what the page needs of each: its name, what the
   * platform card prints, and the two columns `accountCategoryOf` reads.
   *
   * One read for the whole page, at the top of `build`, rather than one per card. `type`
   * and `realEstateKind` travel together on purpose -- the type alone is the coarse of the
   * two groupings, and a select short of the kind is a service that *cannot* answer which
   * category an account is in however carefully its callers ask, which is exactly how this
   * screen came to file an SCPI under the walls.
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
