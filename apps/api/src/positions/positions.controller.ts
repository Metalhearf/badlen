import { Controller, Get, Param } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { PositionsService } from './positions.service';

@Controller('positions')
export class PositionsController {
  constructor(private readonly positions: PositionsService) {}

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
}
