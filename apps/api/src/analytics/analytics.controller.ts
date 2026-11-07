import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto, PerformanceQueryDto } from './dto';
import { currentLocale } from '../common/request-locale';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  // The DTOs still declare `lang` (forbidNonWhitelisted would refuse it), but
  // `currentLocale()` is what reads it, with an `Accept-Language` fallback.
  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: AnalyticsQueryDto) {
    return this.analytics.build(user.id, query.rate, currentLocale());
  }

  @Get('performance')
  performance(@CurrentUser() user: AuthUser, @Query() query: PerformanceQueryDto) {
    return this.analytics.performance(user.id, query.rate, currentLocale(), query.benchmark);
  }
}
