import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import { failureLine } from '../common/unexpected-failure.filter';

/** How long a revoked token is kept before deletion, for after-the-fact reading. */
export const REVOKED_GRACE_DAYS = 2;

/**
 * Every rotation revokes one refresh token and writes another, about a hundred rows a day
 * per session. This drops what can no longer be used: expired, or revoked past the grace.
 */
@Injectable()
export class SessionsCleanupService implements OnModuleInit {
  private readonly logger = new Logger(SessionsCleanupService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Also at boot, without blocking startup. */
  onModuleInit(): void {
    void this.run();
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async handleCron(): Promise<void> {
    await this.run();
  }

  private async run(): Promise<void> {
    try {
      const removed = await this.purge();
      if (removed) this.logger.log(`Purged ${removed} dead refresh tokens`);
    } catch (err) {
      // One line, not a Prisma code frame, so it does not bury why a boot is failing.
      if (isDatabaseUnreachable(err)) {
        this.logger.warn('Database unreachable: refresh token purge skipped');
        return;
      }
      this.logger.warn(`Refresh token purge failed: ${failureLine(err)}`);
    }
  }

  /** Deletes unusable rows and returns how many went. */
  async purge(now: Date = new Date()): Promise<number> {
    const grace = new Date(now.getTime() - REVOKED_GRACE_DAYS * 86_400_000);
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: grace } }],
      },
    });
    return count;
  }
}
