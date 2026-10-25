import { Controller, Post, UnprocessableEntityException } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { SnapshotsService } from './snapshots.service';

@Controller('snapshots')
export class SnapshotsController {
  constructor(private readonly snapshots: SnapshotsService) {}

  /**
   * Manually record a snapshot for the current user (the scheduler does this daily). The
   * one caller that refuses when there is nothing to record; elsewhere a snapshot is a
   * side effect and a figure too wide to store is a remark.
   */
  @Post('run')
  async run(@CurrentUser() user: AuthUser) {
    const outcome = await this.snapshots.runForUser(user.id);
    if (!outcome.recorded) throw new UnprocessableEntityException(outcome.reason);
    return { ok: true };
  }

  /**
   * Reconstruct historical net worth from crypto/ETF price history.
   *
   * `unavailable` names each source that did not answer, since a shortened curve looks
   * like a true one. `unpriced` names each security still unpriced, for a source whose
   * history simply does not reach back and reports no outage.
   */
  @Post('backfill')
  async backfill(@CurrentUser() user: AuthUser) {
    return this.snapshots.backfillForUser(user.id);
  }
}
