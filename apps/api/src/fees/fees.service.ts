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
   * `totalPaid` over `investedValue`, as a percentage, and null when there is no invested
   * value to divide by. Null and not zero: a reader whose securities are all unpriced has
   * nothing to divide by, and "0,00 %" would tell them their portfolio costs them nothing.
   *
   * What it is, since the reader will take one figure for a rate: every euro of fee the
   * invested book has paid since the beginning over the value it has today. Not an annual
   * rate, but over one set of lines on both sides: see `invested-book.ts`.
   */
  pctOfInvested: number | null;
  avgTer: number | null;
  /**
   * What holding this portfolio costs over `years`, and the two things it is made of.
   *
   * `terAmount` is the funds' ongoing charges, straight out of `projectOngoingCharges`,
   * and `ter` is the rate it ran at. `platformAmount` is the flat annual amounts the
   * reader declared, over the same horizon. `amount` is the two together and the only one
   * a tile prints.
   *
   * `platformAmount` is zero rather than null when nothing is declared, which makes it a
   * floor and not a total: while `platform.undeclared` is above zero this projection is
   * missing whatever those accounts charge, and the screen says so.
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
   * Declared and never derived: no schedule of charges is shipped, because what a broker
   * takes differs per platform and changes when it is renegotiated, so a table of rates
   * would be wrong for most readers and stale for the rest.
   *
   * A declared zero is not the same row as an undeclared one: a reader who read their
   * statement and found no custody fee has answered. Only null is "not told".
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
     * when no open account declares one, there is no annual pace to state, and zero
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
     * sees what it was multiplied by. A statement about the operations this application
     * holds and not about what the platform billed, since an import that starts years
     * after the account opened undercounts it and nothing here can know that.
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
   * file does with them, one `toString` into a `Decimal`, so a test can hand plain
   * strings and a Prisma decimal still fits.
   */
  platformFeeAnnual: { toString(): string } | null;
  platformFeePerOperation: { toString(): string } | null;
}

/**
 * The fees journal: what a portfolio has cost and what holding it will cost, out of the
 * per-line fees, the fees and taxes on operations, the funds' ongoing charges and what
 * the reader declared their platforms take.
 *
 * Every figure of euros paid below is the invested book's, `invested-book.ts`: the fees
 * of its lines, the fees and taxes of its accounts' operations, the brokerage of its
 * orders. The declared platform fees are the one block that still lists every account,
 * for the reason written where they are read.
 *
 * The per-line fees arrive already resolved on the position rows, under the rule the whole
 * domain holds (`heldFees`): the fees a line's dated lots state once every one of them
 * states a fee, the amount typed on the line when none does, and nothing at all in
 * between. Reading `Holding.feesTotal` here instead would let this page and the lot table
 * of one line print two totals.
 *
 * Those per-line figures are summed after each has been rounded, which is safe here and
 * only here: both fee columns hold two decimals, so the rounding is a no-op. Widen either
 * column and this becomes the sum-of-rounded-parts it looks like.
 *
 * `byYear` reads the orders itself, because a line's fees arrive as one cumulative figure
 * and a bar needs a date. Brokerage is where a portfolio of dated buys pays most of what
 * it has paid, so a year card built out of the operations alone draws empty.
 *
 * Nothing on this page guesses: every figure is a sum or a ratio of what the reader
 * entered or a source filled in, and a line missing one contributes nothing rather than a
 * zero. `investedValue`, `avgTer` and the funds' half of `projected` come from
 * `projectOngoingCharges`, which the Analyse tab reads too; what that rule assumes, and
 * the one figure it invents, are written there.
 *
 * What the platform takes is the one thing nothing in this database could have known:
 * custody and account-keeping fees appear on no line and no operation. The reader declares
 * them per account, in the two shapes a platform charges, and where they enter is not
 * where the euros that were paid enter:
 *
 *   - not in `totalPaid`, `holdingsFees`, `transactionFees`, `byAccount` or `byYear`,
 *     which hold euros that are on file. This database holds no statement of account fees
 *     and does not know how many years a platform has been charging them, so adding a rate
 *     to a tally of payments would make one figure out of two natures, and
 *     `pctOfInvested` would inherit it silently;
 *   - in `projected` for the annual amount, which is exactly what a flat amount per year
 *     over that horizon is;
 *   - nowhere in `projected` for the per-operation amount: the projection says nothing
 *     about how many operations the reader will place, and inventing a cadence out of
 *     their file is the one guess this page exists not to make. `perOperationToDate`
 *     answers the past question instead, with its count printed beside it.
 *
 * `projectOngoingCharges` is deliberately not where the annual amount was added: that rule
 * weighs a scope of lines, and an account holding no line at all still pays its platform
 * fee.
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
     * Three places on this screen print a category, and one map built from
     * `accountCategoryOf` off one read of the accounts is what makes them incapable of
     * disagreeing with each other or with the wealth screen.
     */
    const categoryOf = new Map(accounts.map((a) => [a.id, accountCategoryOf(a)]));

    let holdingsFees = new Decimal(0);
    const byAccount = new Map<string, { name: string; category: string; fees: Decimal }>();
    const funds: FeesResponse['funds'] = [];

    // One gate for the fees and for the base they are divided by: see `invested-book.ts`.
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
        // This page states its amounts as numbers; the positions route states them as
        // decimal strings. `round2` is the conversion, and it rounds nothing: the figure
        // is already to the cent.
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
     * The dated brokerage, read off the orders that paid it, and added to the years alone.
     *
     * These are euros `holdingsFees` already holds, so adding them to a total here would
     * count them twice. They are read a second time for the one thing a line's cumulative
     * figure cannot answer: the year each euro left. On a line whose orders state a fee
     * only in part the total holds none of them and these bars still stand: what an order
     * cost in a year is on file either way, and the one figure that is not is the line's
     * cumulative brokerage.
     *
     * Restricted to the orders of an invested line that still exists, because that is
     * what the reading above counts: deleting a held line leaves its orders on file (see
     * accounts.service.ts), and their fees would raise a bar no total here agrees with.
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
      // Unordered: this adds up the brokerage stated on the orders of the lines still
      // held, and a total of fees is the same total whichever order the rows arrive in.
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
    // The lines the projection weighs are exactly the invested ones listed above, so it
    // is handed that list rather than a second tally kept alongside it.
    const { investedValue, avgTer, projected } = projectOngoingCharges(funds);
    const platform = await this.declaredPlatformFees(userId, accounts, categoryOf, projected.years);

    return {
      totalPaid: round2(totalPaid),
      holdingsFees: round2(holdingsFees),
      transactionFees: round2(transactionFees),
      investedValue: round2(investedValue),
      pctOfInvested: investedValue.gt(0) ? round2(totalPaid.div(investedValue).mul(100)) : null,
      avgTer: avgTer != null ? round2(avgTer) : null,
      // The funds' projection and the declared platform fees over the same horizon, kept
      // apart in the shape and added up once, here. The tile prints `amount`; the two
      // parts travel so the screen can name what it is made of instead of asking the
      // reader to take one figure on trust.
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
   *
   * Every account is read and not only the ones carrying a figure: a card listing the
   * declared ones is a card on which nothing is ever missing, and what is missing is what
   * this page has to be able to say.
   *
   * The rows and the categories are handed in rather than read again, so this card's
   * category column and the fees-per-account list cannot spell one account two ways.
   *
   * The operation count is `Transaction` and `Trade` together, because a bank billing its
   * checking account per movement and a broker billing per order are the same tariff line.
   * Counted in the database, since nothing here needs the rows. A deleted operation is not
   * counted: `DeletedTransaction` exists to keep an import from bringing it back rather
   * than to keep a tally.
   *
   * Two scopes, differing on purpose: the annual figure and the projection count the
   * accounts still open, because a closed one is charged nothing next year, and the
   * per-operation figure counts the archived ones too, because their operations happened.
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
      // Zero and not null: this is a term of a sum, and the sentence about what it is
      // missing is carried by `undeclared` rather than by a hole in an amount.
      projected: annual !== null ? round2(annual.mul(years)) : 0,
    };
  }

  /**
   * Every account this reader has, with what the page needs of each: its name, what the
   * platform card prints, and the two columns `accountCategoryOf` reads.
   *
   * One read for the whole page rather than one per card. `type` and `realEstateKind`
   * travel together, because a select short of the kind is a service that cannot answer
   * which category an account is in however carefully its callers ask.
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
