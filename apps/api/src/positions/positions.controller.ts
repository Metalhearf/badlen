import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { SnapshotsService } from '../accounts/snapshots.service';
import { PositionsService } from './positions.service';
import { QuoteRefreshService } from './quote-refresh.service';
import { LotsService } from './lots.service';
import { CreateLotDto, PatchLotDto } from './dto';

@Controller('positions')
export class PositionsController {
  constructor(
    private readonly positions: PositionsService,
    private readonly quotes: QuoteRefreshService,
    private readonly lots: LotsService,
    private readonly snapshots: SnapshotsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.positions.computeForUser(user.id);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.positions.getPosition(user.id, id);
  }

  @Get(':id/composition')
  composition(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.positions.getComposition(user.id, id);
  }

  /**
   * Refresh the quote of this one line, from the row that carries the staleness
   * warning. It fetches one security and writes nothing else; resynchronising the whole
   * account is still `POST /accounts/:id/sync`.
   *
   * Asked for again before its wait is up, it answers 429 with the number of seconds
   * left rather than pretending to have done something.
   *
   * A quote that came back takes the point of the day: without it the header climbed on
   * the new price while the curve and the variation pill stayed on the one it replaced.
   * No rewrite of the past beside it, unlike the three routes below, because a quote is
   * filed under today and no earlier point rests on it.
   */
  @Post(':id/refresh')
  async refresh(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const { result, wrote } = await this.quotes.refreshForHolding(user.id, id);
    if (wrote) await this.snapshots.runForUser(user.id);
    return result;
  }

  /**
   * The dated lots of one line: add, correct, delete. Without them a reader who typed
   * their lines by hand is shown a zero realized gain, a curve starting at the first
   * price known rather than at their purchase, and a performance page of dashes.
   *
   * All three rewrite the stored history from the day the change reached, like the
   * repair routes on the account do: a lot is what the reconstruction reads to know
   * what was held when, and leaving the old points in place would leave the charts
   * showing the quantity of a portfolio that no longer describes anything.
   */
  @Post(':id/lots')
  async addLot(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateLotDto) {
    const { result, from } = await this.lots.create(user.id, id, dto);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  @Patch(':id/lots/:lotId')
  async patchLot(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('lotId') lotId: string,
    @Body() dto: PatchLotDto,
  ) {
    const { result, from } = await this.lots.update(user.id, id, lotId, dto);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  @Delete(':id/lots/:lotId')
  async removeLot(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('lotId') lotId: string,
  ) {
    const { result, from } = await this.lots.remove(user.id, id, lotId);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }
}
