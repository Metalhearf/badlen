import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { ACCOUNT_CATEGORY } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PositionsService } from '../positions/positions.service';
import { lotKey } from '../common/lot-quantity';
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
  projected: { years: number; amount: number; ter: number };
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
 * `investedValue`, `avgTer` and `projected` come from `projectOngoingCharges`, which is
 * also what the Analyse tab of the accounts screen reads for one category and for one
 * account. What that rule assumes, and the one figure it invents, are written there.
 */
@Injectable()
export class FeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly positions: PositionsService,
  ) {}

  async build(userId: string): Promise<FeesResponse> {
    const { positions } = await this.positions.computeForUser(userId);

    let holdingsFees = new Decimal(0);
    const byAccount = new Map<string, { name: string; category: string; fees: Decimal }>();
    const funds: FeesResponse['funds'] = [];

    for (const p of positions) {
      if (p.feesTotal) {
        holdingsFees = holdingsFees.plus(p.feesTotal);
        const acc = byAccount.get(p.accountId) ?? {
          name: p.accountName,
          category: ACCOUNT_CATEGORY[p.accountType] ?? 'autre',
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
        account: { select: { id: true, name: true, type: true } },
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
        category: ACCOUNT_CATEGORY[t.account.type] ?? 'autre',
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
      this.prisma.trade.findMany({
        where: { account: { userId }, fee: { not: null } },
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

    return {
      totalPaid: round2(totalPaid.toNumber()),
      holdingsFees: round2(holdingsFees.toNumber()),
      transactionFees: round2(transactionFees.toNumber()),
      investedValue: round2(investedValue.toNumber()),
      pctOfInvested: investedValue.gt(0)
        ? round2(totalPaid.div(investedValue).mul(100).toNumber())
        : null,
      avgTer: avgTer != null ? round2(avgTer) : null,
      projected,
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
    };
  }
}
