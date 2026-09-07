import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { BudgetService } from './budget.service';
import { BUDGET_SERIES_DEFAULT_MONTHS, BudgetQueryDto, BudgetSeriesQueryDto } from './dto';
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

  // `months` is the span the caller wants, so the trend block on the budget page can
  // follow its own period selector instead of always getting two years. Absent means
  // the span this route has always returned, so an older client keeps its answer.
  //
  // `accountId` is handed over the way GET /budget above is handed it, and for the same
  // reason: the trend block and the cards read one screen, so they narrow together.
  @Get('series')
  series(@CurrentUser() user: AuthUser, @Query() query: BudgetSeriesQueryDto) {
    return this.budget.series(
      user.id,
      query.months ?? BUDGET_SERIES_DEFAULT_MONTHS,
      new Date(),
      query.accountId,
    );
  }
}
