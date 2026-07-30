import { Injectable } from '@nestjs/common';
import {
  computeWindowChange,
  windowStart,
  ACCOUNT_CATEGORY,
  type TimeWindow,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from './valuation.service';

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
      if (category) {
        const value = byCat?.[category] ?? '0';
        return { date, net: value, gross: value };
      }
      return { date, net: s.net.toString(), gross: s.gross.toString() };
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

    // Accounts in the selected category (grouped by account type).
    const accounts = category
      ? valuation.accounts.filter((a) => ACCOUNT_CATEGORY[a.type] === category)
      : valuation.accounts;

    // Current headline value: total, or the sum of the category's accounts.
    const netWorth = category
      ? (() => {
          const sum = accounts.reduce((s, a) => s.plus(a.valueEur), new Decimal(0)).toFixed(2);
          return { gross: sum, liabilities: '0', net: sum };
        })()
      : valuation.netWorth;

    return {
      window,
      category: category ?? 'all',
      netWorth,
      allocation: valuation.allocation,
      accounts,
      series: visibleSeries,
      change,
      changeGross,
    };
  }
}
