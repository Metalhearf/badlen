import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto, PerformanceQueryDto } from './dto';
import { toLocale } from '../common/locale';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query() query: AnalyticsQueryDto) {
    return this.analytics.build(user.id, query.rate, toLocale(query.lang));
  }

  @Get('performance')
  performance(@CurrentUser() user: AuthUser, @Query() query: PerformanceQueryDto) {
    return this.analytics.performance(user.id, query.rate, toLocale(query.lang));
  }
}
