import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { isDatabaseUnreachable } from '../prisma/unreachable';

/** How long a revoked token is kept before deletion, for after-the-fact reading. */
export const REVOKED_GRACE_DAYS = 2;

/**
 * Refresh tokens are write-once: every rotation revokes one row and writes
 * another, so an active session leaves roughly a hundred rows a day behind it.
 * Nothing ever read them again, so the table grew forever and the session list
 * filled with dead entries. This drops what can no longer be used: anything
 * expired, and anything revoked long enough ago to be past forensic interest.
 */
@Injectable()
export class SessionsCleanupService implements OnModuleInit {
  private readonly logger = new Logger(SessionsCleanupService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Also runs at boot, so an instance upgrading to this clears its backlog
   *  without waiting for the small hours. Never blocks startup. */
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
      // A database that is not up yet is one line, not a Prisma code frame: this
      // runs at every boot, so the operator watching a stack come back who is
      // reading the logs for the reason their instance will not start finds the
      // reason rather than this.
      if (isDatabaseUnreachable(err)) {
        this.logger.warn('Database unreachable: refresh token purge skipped');
        return;
      }
      this.logger.warn(`Refresh token purge failed: ${String(err)}`);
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
