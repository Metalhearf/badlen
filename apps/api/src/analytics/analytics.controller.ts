import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto, PerformanceQueryDto } from './dto';
import { currentLocale } from '../common/request-locale';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  // Both DTOs keep declaring `lang`: the app sends it and the global pipe runs with
  // forbidNonWhitelisted, so dropping the property would answer 400 rather than
  // ignore it. Reading it is what moved: `currentLocale()` has already resolved that
  // same parameter, and falls back to the `Accept-Language` a caller outside the app
  // is likelier to set.
  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: AnalyticsQueryDto) {
    return this.analytics.build(user.id, query.rate, currentLocale());
  }

  @Get('performance')
  performance(@CurrentUser() user: AuthUser, @Query() query: PerformanceQueryDto) {
    return this.analytics.performance(user.id, query.rate, currentLocale(), query.benchmark);
  }
}
