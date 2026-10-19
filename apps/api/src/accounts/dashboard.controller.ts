import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ACCOUNT_CATEGORIES, isAccountCategory } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { msgWith } from '../common/errors';
import { DashboardService } from './dashboard.service';
import { periodAsked } from './period-param';

/**
 * The word that names the absence of a filter, and the one value of `category` that is not
 * a category. A word rather than the list of every category, because "no restriction" and
 * "every one of them ticked" are the same answer only until a category is added.
 */
const NO_FILTER = 'all';

/** The one decomposition `composition` can ask for. See the parameter's own comment. */
const COMPOSITION_ACCOUNTS = 'accounts';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /**
   * Every parameter of this route is refused when it is not understood, and none of them
   * is quietly replaced by something else.
   *
   * A fallback is what makes a wrong answer silent: the caller asks a question, gets an
   * answer to a different one, and nothing in the payload says so. A category the route
   * does not know answered with the reader's entire net worth under the heading of one
   * holding. So the parameters are validated against what the application really displays
   * (`ACCOUNT_CATEGORIES`, derived from `accountCategoryOf`), and anything else is a 400
   * naming the value and what was expected.
   *
   * Absent is not unknown: a request naming no period asks for this route's default, and
   * one naming no category asks for no filter. Only a value that was typed and is not
   * understood is refused.
   *
   * The period is `?window=` or the pair `?from=&to=`, never both: see `periodAsked`.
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
    // A shortcut or two days, a year when neither is named, and a refusal on anything
    // else. Read by the same function the `/accounts/:id/performance` route reads it
    // with, which is where that decision and the reason for it are written.
    const period = periodAsked({ window: windowParam, from: fromParam, to: toParam }, '1y');

    // One name or several, comma-separated, because the reader can tick more than one
    // box. Order and repeats are dropped: the answer is a set, and two spellings of one
    // request would split the cache in two for nothing.
    //
    // `all` is the grammar's one exception and stands alone: `all,livret` is a request
    // for everything that would be answered with one category, so it is refused.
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

    // One spelling and one meaning, `accounts`, rather than a boolean: the drawn points
    // can already be taken apart by asset category without asking, and the day a third
    // decomposition exists this parameter names which one is wanted instead of being
    // read as "the other one". The parameter absent is no; a parameter naming a
    // decomposition this route does not draw is refused rather than read as no, because
    // a caller asking for bands and handed a curve without them has no way to tell that
    // from a curve with nothing to decompose.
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
 * The refusal this route's own two parameters make, phrased the same way: what was sent,
 * and what this route understands instead. The third, `window`, is refused in the same
 * words by `windowAsked`, which three routes share.
 *
 * The accepted values are handed in rather than spelled in the sentence, and they are
 * always somebody else's derived list: the categories the application displays, the
 * windows the shared package defines, so a refusal cannot come to enumerate a set the
 * route no longer serves.
 *
 * `never` as the return type is what lets it stand inside an expression rather than only
 * as a statement before one: a refusal is one of the outcomes of resolving a parameter.
 */
function refuse(
  key: 'dashboard.unknownCategory' | 'dashboard.unknownComposition',
  sent: string,
  accepted: readonly string[],
): never {
  throw new BadRequestException(msgWith(key, [sent, accepted.join(', ')]));
}
