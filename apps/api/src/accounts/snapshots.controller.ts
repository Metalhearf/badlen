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

  /** Reconstruct historical net worth from crypto/ETF price history. */
  @Post('backfill')
  async backfill(@CurrentUser() user: AuthUser) {
    return this.snapshots.backfillForUser(user.id);
  }
}
