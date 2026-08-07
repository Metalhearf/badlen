import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  computeWindowChange,
  recordsDatedFlows,
  windowStart,
  type PeriodFlow,
  type TimeWindow,
  type WindowChange,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';
import { historyValuer } from '../common/history-valuation';
import { ymd } from '../common/date-utc';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import {
  seriesAssumptionOf,
  seriesGapOf,
  type SeriesAssumption,
  type SeriesGap,
} from './snapshot-pricing';

/** One day of one account's own curve. `incomplete` has the meaning it has everywhere. */
interface AccountSeriesPoint {
  date: string;
  value: string;
  incomplete: boolean;
}

/** What one account answers about its own performance over a window. */
export interface AccountPerformance {
  window: TimeWindow;
  accountId: string;
  /**
   * Whether the money the reader moved in and out of this account is on file with dates,
   * and therefore whether a return can be stated at all. False makes `change.pct` and
   * `change.contributions` meaningless, which is why the surface withholds both and says
   * so; the euro difference between the two ends of the curve stays true either way, and
   * it is the variation of a value rather than a performance.
   */
  flowsKnown: boolean;
  series: AccountSeriesPoint[];
  change: WindowChange | null;
  seriesGap: SeriesGap | null;
  seriesAssumption: SeriesAssumption | null;
}

/**
 * One account's value over time, and its performance over a window.
 *
 * The stored net-worth history breaks a day down by category and by nothing finer, so
 * there is no per-account curve to read: this service values the account instead, through
 * `historyValuer`, which is the same rule the stored history itself is written with. The
 * whole point of it being that function and not a second one is that a reader following a
 * total down from the wealth curve to a category to their PEA must not meet three curves
 * that disagree.
 *
 * The performance is `computeWindowChange` from the shared package, Modified Dietz, the
 * same function the wealth curve's variation pill rests on and with the same flows: the
 * dated lots of the account, a buy being money in and a sell money out. There is one
 * definition of performance in this application, and the day it is corrected it has to be
 * corrected once.
 */
@Injectable()
export class AccountPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async forAccount(
    userId: string,
    accountId: string,
    window: TimeWindow,
  ): Promise<AccountPerformance> {
    // Scoped by user on the way in, like every other route that takes an identifier:
    // an account id is guessable and belongs to exactly one reader.
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, userId },
      select: { id: true, type: true },
    });
    if (!account) throw new NotFoundException(msg('account.notFound'));

    const holdings = await this.prisma.holding.findMany({
      where: { accountId: account.id },
      select: {
        accountId: true,
        assetId: true,
        quantity: true,
        entryDate: true,
        createdAt: true,
        worthlessAt: true,
      },
    });
    const balances = await this.prisma.manualBalance.findMany({
      where: { accountId: account.id },
      orderBy: { date: 'asc' },
      select: { accountId: true, date: true, balance: true },
    });
    const assetIds = [...new Set(holdings.map((h) => h.assetId))];
    const prices =
      assetIds.length > 0
        ? await this.prisma.priceHistory.findMany({
            where: { assetId: { in: assetIds }, currency: VALUATION_CURRENCY },
            orderBy: { date: 'asc' },
            select: { assetId: true, date: true, price: true },
          })
        : [];
    // One read of the lot table for the two questions it answers here: how many units the
    // account held on a past day, and how much money the reader moved through it and when.
    const lots = await this.prisma.trade.findMany({
      where: { accountId: account.id },
      orderBy: { date: 'asc' },
      select: {
        accountId: true,
        assetId: true,
        date: true,
        side: true,
        quantity: true,
        amount: true,
      },
    });

    const valueDay = historyValuer({
      holdings,
      // The type travels with the balance for one reason: a loan's stated balance is a
      // debt and has to come back negative, which is the valuer's rule and not this
      // caller's.
      balances: balances.map((b) => ({ ...b, accountType: account.type })),
      prices,
      lots,
    });

    // The days the account has anything to say about: every day a price of one of its
    // securities is stored, and every day a balance was stated on it. Both, because an
    // account can carry lines and a stated balance at once and the valuation of the day
    // adds the two.
    const days = [
      ...new Set([
        ...prices.map((p) => p.date.getTime()),
        ...balances.map((b) => b.date.getTime()),
      ]),
    ].sort((a, b) => a - b);

    const series: AccountSeriesPoint[] = [];
    // The same two records a stored point carries about what its figure rested on, built
    // here from the same counters the writer of a stored point uses, so the sentence under
    // the chart is rolled up by the one function that rolls up the stored ones.
    const records: { date: string; breakdown: unknown }[] = [];
    for (const t of days) {
      const day = valueDay(t);
      if (day.parts.length === 0) continue;
      let value = new Decimal(0);
      for (const part of day.parts) value = value.plus(part.value);
      const date = ymd(new Date(t));
      series.push({
        date,
        value: value.toFixed(2),
        incomplete: day.unpricedHoldings > 0,
      });
      records.push({
        date,
        breakdown: {
          reconstructed: true,
          quantities: { assumed: day.assumedQuantities, dated: day.datedQuantities },
          pricing: {
            unpricedHoldings: day.unpricedHoldings,
            asOf: day.oldestPriceUsed === null ? null : ymd(new Date(day.oldestPriceUsed)),
          },
        },
      });
    }

    // A buy is money in, a sell money out, and the stored amount is unsigned on both:
    // the same reading `DashboardService.contributions` does of the same table, because a
    // contribution is one thing whichever screen subtracts it.
    const flowsKnown = recordsDatedFlows(account.type);
    // An account carrying a typed balance has none on file. Handing in an empty list
    // leaves `computeWindowChange` measuring the raw difference between two values,
    // which is exactly why `flowsKnown` travels with the answer: that difference is
    // the variation of a value and the surface must not call it a performance.
    const flows: PeriodFlow[] = flowsKnown
      ? lots.map((t) => {
          const amount = new Decimal(t.amount.toString()).abs();
          return { date: t.date, amount: (t.side === 'sell' ? amount.neg() : amount).toString() };
        })
      : [];

    const now = new Date();
    const change = computeWindowChange(series, window, now, flows);

    const start = windowStart(now, window);
    const startStr = start ? ymd(start) : null;
    const visible = startStr ? series.filter((s) => s.date >= startStr) : series;
    const visibleDates = new Set(visible.map((s) => s.date));
    const visibleRecords = records.filter((r) => visibleDates.has(r.date));

    return {
      window,
      accountId: account.id,
      flowsKnown,
      series: visible,
      change,
      seriesGap: seriesGapOf(visibleRecords),
      seriesAssumption: seriesAssumptionOf(visibleRecords),
    };
  }
}
