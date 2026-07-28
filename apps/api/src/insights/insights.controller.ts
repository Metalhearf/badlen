import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { InsightsService } from './insights.service';
import { toLocale } from '../common/locale';

@Controller('insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query('lang') lang?: string) {
    return this.insights.build(user.id, toLocale(lang));
  }
}
