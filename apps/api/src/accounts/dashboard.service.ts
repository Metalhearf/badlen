import { Injectable } from '@nestjs/common';
import {
  computeWindowChange,
  windowStart,
  ACCOUNT_CATEGORY,
  type TimeWindow,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { freshnessOf, ValuationService } from './valuation.service';
import { isIncomplete, seriesGapOf, seriesAssumptionOf } from './snapshot-pricing';

/** Builds the dashboard payload: valuation plus the net-worth series for the selected window/category. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly valuation: ValuationService,
    private readonly prisma: PrismaService,
  ) {}

  async build(userId: string, window: TimeWindow, category: string | null) {
    const valuation = await this.valuation.computeForUser(userId);

    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, gross: true, breakdown: true },
    });
    // Series value = the whole net worth and the whole gross (two distinct stored
    // columns: the header's net/gross toggle switches between these two curves),
    // or the selected category, which carries no debt of its own and is therefore
    // the same number on both sides.
    const series = snapshots.map((s) => {
      const byCat = (s.breakdown as { byCat?: Record<string, string> } | null)?.byCat;
      const date = s.date.toISOString().slice(0, 10);
      // Whether the sources answered for every line the day this point was taken.
      // The curve draws such a point differently, because a figure understated by a
      // source that was down is otherwise indistinguishable from a real fall.
      const incomplete = isIncomplete(s.breakdown);
      if (category) {
        const value = byCat?.[category] ?? '0';
        return { date, net: value, gross: value, incomplete };
      }
      return { date, net: s.net.toString(), gross: s.gross.toString(), incomplete };
    });

    // One change per curve, so the pill matches the curve the header is showing.
    const now = new Date();
    const changeOver = (pick: (p: (typeof series)[number]) => string) =>
      computeWindowChange(
        series.map((s) => ({ date: s.date, value: pick(s) })),
        window,
        now,
      );
    const change = changeOver((s) => s.net);
    const changeGross = changeOver((s) => s.gross);

    const start = windowStart(new Date(), window);
    const startStr = start ? start.toISOString().slice(0, 10) : null;
    const visibleSeries = startStr ? series.filter((s) => s.date >= startStr) : series;

    // What the drawn curve rests on, read back from the freshness each point
    // recorded on the day it was taken. Scoped to the visible window, like the
    // headline freshness just below: a dip left by a source that was down two
    // years ago says nothing about the month on screen.
    const visibleDates = new Set(visibleSeries.map((s) => s.date));
    const visiblePoints = snapshots
      .map((s) => ({ date: s.date.toISOString().slice(0, 10), breakdown: s.breakdown }))
      .filter((s) => visibleDates.has(s.date));
    const seriesGap = seriesGapOf(visiblePoints);
    // The other thing the drawn curve does not say by itself: how much of it was
    // never held. A reconstructed point values a line with no dated lot at today's
    // quantity, so the left end of the curve, and the change pill measured from it,
    // can describe a portfolio the reader did not own yet.
    const seriesAssumption = seriesAssumptionOf(visiblePoints);

    // Accounts in the selected category (grouped by account type).
    const accounts = category
      ? valuation.accounts.filter((a) => ACCOUNT_CATEGORY[a.type] === category)
      : valuation.accounts;

    // Current headline value: total, or the category's accounts split by sign into
    // the same three honest columns a whole-portfolio valuation carries. This used
    // to assume a category holds no debt and write `gross = net` with liabilities
    // at zero, which read a negative gross for the one category that is nothing but
    // debt. Splitting costs nothing for the asset categories — every balance is
    // positive there, so the numbers are unchanged.
    const netWorth = category
      ? (() => {
          let assets = new Decimal(0);
          let debts = new Decimal(0);
          for (const a of accounts) {
            const v = new Decimal(a.valueEur);
            if (v.isNegative()) debts = debts.plus(v.abs());
            else assets = assets.plus(v);
          }
          return {
            gross: assets.toFixed(2),
            liabilities: debts.toFixed(2),
            net: assets.minus(debts).toFixed(2),
          };
        })()
      : valuation.netWorth;

    return {
      window,
      category: category ?? 'all',
      netWorth,
      // The freshness of the headline figure, recomputed on the filtered accounts
      // so it describes the number actually on screen and not the whole portfolio.
      pricing: category ? freshnessOf(accounts) : valuation.pricing,
      allocation: valuation.allocation,
      accounts,
      series: visibleSeries,
      // What the curve rests on, as opposed to `pricing`, which describes the
      // headline figure of today. Null when no drawn point is known incomplete.
      seriesGap,
      // Null when every drawn point rested on a quantity that was really held.
      seriesAssumption,
      change,
      changeGross,
    };
  }
}
