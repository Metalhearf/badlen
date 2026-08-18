import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { RecommendationsService } from './recommendations.service';
import { currentLocale } from '../common/request-locale';

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  // Reading `?lang=` and nothing else would answer in French on an English screen: the
  // web app does not send that parameter here, and `messages.ts` holds both languages.
  // `currentLocale()` resolves the same parameter first and the `Accept-Language` the app
  // sends on every call second, so a caller that spells the language out still wins and
  // one that only sets the header is heard.
  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.recommendations.build(user.id, currentLocale());
  }
}
