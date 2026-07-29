import { Controller, Get, Query } from '@nestjs/common';
import { toLocale } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { RecommendationsService } from './recommendations.service';

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query('lang') lang?: string) {
    return this.recommendations.build(user.id, toLocale(lang));
  }
}
