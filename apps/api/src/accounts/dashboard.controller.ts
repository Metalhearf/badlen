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
    @Query('composition') compositionParam?: string,
  ) {
    const window: TimeWindow = TIME_WINDOWS.includes(windowParam as TimeWindow)
      ? (windowParam as TimeWindow)
      : '1y';
    // Filtered like `window` above, and falling back the same way: an unknown value
    // means "everything" rather than a dashboard of silent zeros, which is what a
    // typo gets when no account can match the string.
    //
    // The set is ACCOUNT_CATEGORY's values, not the six the dashboard's own selector
    // offers: `passif`, `immobilier` and `objets` hold real accounts and stay
    // reachable here even though no screen asks for them.
    //
    // One name or several, comma-separated, because the reader can now tick more than
    // one box: `livret,crypto` is the pair the multi-select was asked for. Order and
    // repeats are dropped rather than honoured -- the answer is a set, and letting two
    // spellings of one request through would split the cache in two for nothing. A list
    // where nothing survives the filter is the same fallback as a single typo: the whole
    // wealth, which is also what an empty tick-list means on screen.
    const named = (categoryParam ?? '')
      .split(',')
      .filter((c) => KNOWN_CATEGORIES.has(c))
      .sort();
    const categories = named.length > 0 ? [...new Set(named)] : null;

    // One spelling and one meaning, `accounts`, rather than a boolean: the drawn points
    // can already be taken apart by asset category without asking, and the day a third
    // decomposition exists this parameter names which one is wanted instead of being
    // read as "the other one". Anything else, the parameter absent included, is no.
    return this.dashboard.build(user.id, window, categories, compositionParam === 'accounts');
  }
}
