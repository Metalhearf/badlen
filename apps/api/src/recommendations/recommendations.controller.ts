import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { RecommendationsService } from './recommendations.service';
import { currentLocale } from '../common/request-locale';

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  // This handler used to read `?lang=` and nothing else, and the web app has never
  // sent it here: every piece of advice came out in French on an English screen,
  // even though `messages.ts` had held both languages all along. `currentLocale()`
  // resolves the same parameter first and the `Accept-Language` the app sends on
  // every call second, so a caller that spells the language out still wins and one
  // that only sets the header is finally heard.
  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.recommendations.build(user.id, currentLocale());
  }
}
