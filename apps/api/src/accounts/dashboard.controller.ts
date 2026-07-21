import { Controller, Get, Query } from '@nestjs/common';
import {
  computeWindowChange,
  windowStart,
  ACCOUNT_CATEGORY,
  TIME_WINDOWS,
  type TimeWindow,
  type AccountType,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from './valuation.service';

@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly valuation: ValuationService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  async get(
    @CurrentUser() user: AuthUser,
    @Query('window') windowParam?: string,
    @Query('category') categoryParam?: string,
  ) {
    const window: TimeWindow = TIME_WINDOWS.includes(windowParam as TimeWindow)
      ? (windowParam as TimeWindow)
      : '1y';
    const category = categoryParam && categoryParam !== 'all' ? categoryParam : null;

    const valuation = await this.valuation.computeForUser(user.id);

    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId: user.id },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, gross: true, breakdown: true },
    });
    // Series value = total net, or the selected category (from the stored per-category breakdown).
    const series = snapshots.map((s) => {
      const byCat = (s.breakdown as { byCat?: Record<string, string> } | null)?.byCat;
      const value = category ? (byCat?.[category] ?? '0') : s.net.toString();
      return { date: s.date.toISOString().slice(0, 10), net: value, gross: value };
    });

    const change = computeWindowChange(
      series.map((s) => ({ date: s.date, value: s.net })),
      window,
      new Date(),
    );

    const start = windowStart(new Date(), window);
    const startStr = start ? start.toISOString().slice(0, 10) : null;
    const visibleSeries = startStr ? series.filter((s) => s.date >= startStr) : series;

    // Accounts in the selected category (grouped by account type).
    const accounts = category
      ? valuation.accounts.filter((a) => ACCOUNT_CATEGORY[a.type as AccountType] === category)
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
    };
  }
}
