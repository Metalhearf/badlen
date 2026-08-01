import { Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { PositionsService } from './positions.service';
import { QuoteRefreshService } from './quote-refresh.service';

@Controller('positions')
export class PositionsController {
  constructor(
    private readonly positions: PositionsService,
    private readonly quotes: QuoteRefreshService,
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
   */
  @Post(':id/refresh')
  refresh(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quotes.refreshForHolding(user.id, id);
  }
}
