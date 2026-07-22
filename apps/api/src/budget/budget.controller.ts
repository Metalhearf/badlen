import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { BudgetService } from './budget.service';
import { BudgetQueryDto } from './dto';

@Controller('budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: BudgetQueryDto) {
    return this.budget.build(user.id, query, new Date());
  }

  @Get('series')
  series(@CurrentUser() user: AuthUser) {
    return this.budget.series(user.id, 24, new Date());
  }
}
