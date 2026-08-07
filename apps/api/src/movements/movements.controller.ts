import { Controller, Get, Query } from '@nestjs/common';
import { MOVEMENTS_PAGE_SIZE } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { MovementsService } from './movements.service';
import { ListMovementsQueryDto, perimeterIds } from './dto';

@Controller('movements')
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  /**
   * What happened inside a set of accounts, month by month, newest first.
   *
   * The perimeter travels in the query string and never in the path, which is the point
   * of this route existing at all: the question is asked about one account and about a
   * whole category of them, and a path segment would have forced one of the two to be
   * assembled client-side out of several answers.
   *
   * Every id is checked against the caller inside the service rather than here, and both
   * reads carry it, so an id lifted from somebody else's address matches nothing. There is
   * no 404 to give: a perimeter is a set, and a set may legitimately be empty.
   */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListMovementsQueryDto) {
    return this.movements.list(user.id, {
      accountIds: perimeterIds(query.accounts),
      limit: query.limit ?? MOVEMENTS_PAGE_SIZE,
    });
  }
}
