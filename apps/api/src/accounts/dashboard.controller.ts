import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ACCOUNT_CATEGORIES, isAccountCategory } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { msgWith } from '../common/errors';
import { DashboardService } from './dashboard.service';
import { periodAsked } from './period-param';

/**
 * The one value of `category` that is not a category. A word, not the list of every
 * category, which stops meaning "no filter" once a category is added.
 */
const NO_FILTER = 'all';

/** The one decomposition `composition` can ask for. See the parameter's own comment. */
const COMPOSITION_ACCOUNTS = 'accounts';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /**
   * Every parameter is refused when not understood, never replaced: an unknown category
   * once answered with the whole net worth under one holding's heading. Absent is not
   * unknown: no period means the default, no category means no filter. The period is
   * `?window=` or `?from=&to=`, never both (`periodAsked`).
   */
  @Get()
  async get(
    @CurrentUser() user: AuthUser,
    @Query('window') windowParam?: string,
    @Query('from') fromParam?: string,
    @Query('to') toParam?: string,
    @Query('category') categoryParam?: string,
    @Query('composition') compositionParam?: string,
  ) {
    const period = periodAsked({ window: windowParam, from: fromParam, to: toParam }, '1y');

    // Several boxes may be ticked; sorted and deduplicated so one request has one cache
    // entry. `all` must stand alone.
    const categories = ((): string[] | null => {
      if (!categoryParam || categoryParam === NO_FILTER) return null;
      const named = categoryParam.split(',');
      for (const name of named) {
        if (!isAccountCategory(name)) {
          refuse('dashboard.unknownCategory', name, [NO_FILTER, ...ACCOUNT_CATEGORIES]);
        }
      }
      return [...new Set(named)].sort();
    })();

    // A name rather than a boolean, so a third decomposition can be asked for. An unknown
    // one is refused: a caller handed a curve without bands could not tell why.
    if (compositionParam && compositionParam !== COMPOSITION_ACCOUNTS) {
      refuse('dashboard.unknownComposition', compositionParam, [COMPOSITION_ACCOUNTS]);
    }

    return this.dashboard.build(
      user.id,
      period,
      categories,
      compositionParam === COMPOSITION_ACCOUNTS,
    );
  }
}

/**
 * The refusal this route's own two parameters make: what was sent, and the accepted
 * values from somebody else's derived list. `never` lets it stand inside an expression.
 */
function refuse(
  key: 'dashboard.unknownCategory' | 'dashboard.unknownComposition',
  sent: string,
  accepted: readonly string[],
): never {
  throw new BadRequestException(msgWith(key, [sent, accepted.join(', ')]));
}
