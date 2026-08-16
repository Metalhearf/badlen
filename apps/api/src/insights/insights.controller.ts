import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { InsightsService } from './insights.service';
import { currentLocale } from '../common/request-locale';

@Controller('insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  // The web app appends `?lang=` here, so this route reads correctly from the app
  // either way; `currentLocale()` resolves that same parameter first and adds the
  // `Accept-Language` fallback, which is all a script or an MCP client ever sends.
  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.insights.build(user.id, currentLocale());
  }
}
