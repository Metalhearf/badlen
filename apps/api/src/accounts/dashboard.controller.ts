import { Controller, Get, Query } from '@nestjs/common';
import { ACCOUNT_CATEGORY, TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { DashboardService } from './dashboard.service';

/** The categories a request may name: the values of ACCOUNT_CATEGORY, nothing else. */
const KNOWN_CATEGORIES = new Set(Object.values(ACCOUNT_CATEGORY));

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  async get(
    @CurrentUser() user: AuthUser,
    @Query('window') windowParam?: string,
    @Query('category') categoryParam?: string,
  ) {
    const window: TimeWindow = TIME_WINDOWS.includes(windowParam as TimeWindow)
      ? (windowParam as TimeWindow)
      : '1y';
    // Filtered like `window` above, and falling back the same way: an unknown value
    // means "everything" rather than a dashboard of silent zeros, which is what a
    // typo used to return since no account could match the string.
    //
    // The set is ACCOUNT_CATEGORY's values, not the six the dashboard's own selector
    // offers: `passif`, `immobilier` and `objets` hold real accounts and stay
    // reachable here even though no screen asks for them.
    const category = categoryParam && KNOWN_CATEGORIES.has(categoryParam) ? categoryParam : null;

    return this.dashboard.build(user.id, window, category);
  }
}
