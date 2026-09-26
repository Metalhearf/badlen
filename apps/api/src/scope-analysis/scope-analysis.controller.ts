import { Controller, Get, Param } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { ScopeAnalysisService } from './scope-analysis.service';

/**
 * What a category and an account cost to hold, and what they are made of.
 *
 * Two routes and not one taking a kind: the two scopes are addressed by different
 * things, a category by the key the whole product groups by and an account by its id,
 * and a single route would have had to guess which of the two it was handed.
 */
@Controller('analysis')
export class ScopeAnalysisController {
  constructor(private readonly analysis: ScopeAnalysisService) {}

  @Get('category/:key')
  category(@CurrentUser() user: AuthUser, @Param('key') key: string) {
    return this.analysis.forCategory(user.id, key);
  }

  @Get('account/:id')
  account(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.analysis.forAccount(user.id, id);
  }
}
