import { Controller, Get, Query } from '@nestjs/common';
import { computeWindowChange, TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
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
  async get(@CurrentUser() user: AuthUser, @Query('window') windowParam?: string) {
    const window: TimeWindow = TIME_WINDOWS.includes(windowParam as TimeWindow)
      ? (windowParam as TimeWindow)
      : '1y';

    const valuation = await this.valuation.computeForUser(user.id);

    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId: user.id },
      orderBy: { date: 'asc' },
      select: { date: true, net: true, gross: true },
    });
    const series = snapshots.map((s) => ({
      date: s.date.toISOString().slice(0, 10),
      net: s.net.toString(),
      gross: s.gross.toString(),
    }));

    const change = computeWindowChange(
      series.map((s) => ({ date: s.date, value: s.net })),
      window,
      new Date(),
    );

    return {
      window,
      netWorth: valuation.netWorth,
      allocation: valuation.allocation,
      accounts: valuation.accounts,
      series,
      change,
    };
  }
}
