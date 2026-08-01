import { Controller, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { SnapshotsService } from './snapshots.service';

@Controller('snapshots')
export class SnapshotsController {
  constructor(private readonly snapshots: SnapshotsService) {}

  /** Manually record a snapshot for the current user (the scheduler does this daily). */
  @Post('run')
  async run(@CurrentUser() user: AuthUser) {
    await this.snapshots.runForUser(user.id);
    return { ok: true };
  }

  /**
   * Reconstruct historical net worth from crypto/ETF price history.
   *
   * The answer carries `unavailable`, one entry per source that did not answer during
   * the run. A backfill exists to reach back, so a source that was down shortens the
   * curve, and a shortened curve is exactly what nobody can tell from a true one.
   */
  @Post('backfill')
  async backfill(@CurrentUser() user: AuthUser) {
    return this.snapshots.backfillForUser(user.id);
  }
}
