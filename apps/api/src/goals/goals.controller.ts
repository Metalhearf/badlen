import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { GoalsService } from './goals.service';
import { CreateGoalDto, CushionDto, PatchGoalDto } from './dto';

/**
 * The cushion answers on its own two routes rather than through the project ones.
 *
 * `cushion` is a literal segment and not an identifier: a reader has exactly one, so
 * naming it by id would only be a way of asking the browser to remember which row it
 * was. It also keeps the two figures that produce the cushion's target out of the
 * project body, where there would be nothing sensible for them to mean.
 */
@Controller('goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.goals.list(user.id);
  }

  @Put('cushion')
  saveCushion(@CurrentUser() user: AuthUser, @Body() dto: CushionDto) {
    return this.goals.saveCushion(user.id, dto);
  }

  @Delete('cushion')
  deleteCushion(@CurrentUser() user: AuthUser) {
    return this.goals.deleteCushion(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGoalDto) {
    return this.goals.create(user.id, dto);
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchGoalDto) {
    return this.goals.patch(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.goals.remove(user.id, id);
  }
}
