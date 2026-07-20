import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from './valuation.service';

/** Records a daily net-worth point per user, powering the evolution charts. */
@Injectable()
export class SnapshotsService {
  private readonly logger = new Logger(SnapshotsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
  ) {}

  async runForUser(userId: string): Promise<void> {
    const v = await this.valuation.computeForUser(userId);
    const date = this.utcToday();
    const breakdown = {
      allocation: v.allocation,
      accounts: v.accounts,
    } as unknown as Prisma.InputJsonValue;
    await this.prisma.netWorthSnapshot.upsert({
      where: { userId_date: { userId, date } },
      create: {
        userId,
        date,
        gross: v.netWorth.gross,
        liabilities: v.netWorth.liabilities,
        net: v.netWorth.net,
        breakdown,
      },
      update: {
        gross: v.netWorth.gross,
        liabilities: v.netWorth.liabilities,
        net: v.netWorth.net,
        breakdown,
      },
    });
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async runForAll(): Promise<void> {
    const users = await this.prisma.user.findMany({ select: { id: true } });
    for (const u of users) {
      try {
        await this.runForUser(u.id);
      } catch (err) {
        this.logger.error(`Snapshot failed for user ${u.id}`, err as Error);
      }
    }
  }

  private utcToday(): Date {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
}
