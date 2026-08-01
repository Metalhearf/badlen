import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { BudgetService } from './budget.service';
import { BudgetQueryDto } from './dto';
import { currentLocale } from '../common/request-locale';

@Controller('budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: BudgetQueryDto) {
    // `?lang=` cannot be added here: the query is validated against BudgetQueryDto
    // with forbidNonWhitelisted, so an unknown parameter would 400. The middleware
    // has already resolved the language from Accept-Language, which is what the web
    // app sends on every call.
    return this.budget.build(user.id, query, new Date(), currentLocale());
  }

  @Get('series')
  series(@CurrentUser() user: AuthUser) {
    return this.budget.series(user.id, 24, new Date());
  }
}
