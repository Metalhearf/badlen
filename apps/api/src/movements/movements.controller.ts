import { Controller, Get, Query } from '@nestjs/common';
import { MOVEMENTS_PAGE_SIZE } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { MovementsService } from './movements.service';
import { ListMovementsQueryDto, perimeterIds } from './dto';

@Controller('movements')
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  /**
   * What happened inside a set of accounts, month by month, newest first. The perimeter
   * is in the query, not the path, so one account and a whole category are one question.
   * Ownership is checked in the service on both reads; an empty set is no 404.
   */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListMovementsQueryDto) {
    return this.movements.list(user.id, {
      accountIds: perimeterIds(query.accounts),
      limit: query.limit ?? MOVEMENTS_PAGE_SIZE,
      filters: {
        q: query.q,
        categoryId: query.categoryId,
        uncategorized: query.uncategorized,
        from: query.from,
        to: query.to,
        direction: query.direction,
      },
    });
  }
}
