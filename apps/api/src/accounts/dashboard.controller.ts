import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ACCOUNT_CATEGORIES, isAccountCategory, type TimeWindow } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { msgWith } from '../common/errors';
import { DashboardService } from './dashboard.service';
import { windowAsked } from './window-param';

/**
 * The word that names the absence of a filter, and the one value of `category` that is
 * not a category. It stays a word rather than becoming the list of every category,
 * because "no restriction" and "all ten of them ticked" are the same answer only until
 * a category is added, and the caller would then have to recognise a list it cannot
 * predict.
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
   * All three used to fall back: an unknown window became `1y`, an unknown category
   * became the whole wealth, and any spelling of `composition` but one became "no". The
   * category one was a real defect for as long as the Pierre-papier screen existed --
   * `papier` is a category `accountCategoryOf` produces and `ACCOUNT_CATEGORY` does not
   * carry, so the route this screen asks for its own figures did not know the word and
   * answered with the reader's entire net worth. 234 000 to 247 000 EUR, and a
   * "+20 995,17 EUR" of variation, over the heading of one SCPI worth a fiftieth of it.
   *
   * A fallback is what made that silent, and it is the shape and not the missing word
   * that is the defect: the caller asked a question, got an answer to a different one,
   * and nothing in the payload said so. On a screen where a reader decides what to do
   * with their money, a refusal is the only honest answer to a question this route
   * cannot answer -- so the parameters are validated against what the application really
   * displays (`ACCOUNT_CATEGORIES`, derived from `accountCategoryOf`), and anything else
   * is a 400 naming the value and what was expected.
   *
   * Absent is not unknown, and the two are deliberately not treated alike: a request
   * that names no window is asking for this route's default, and one that names no
   * category is asking for no filter. Only a value that was typed and is not understood
   * is refused.
   */
  @Get()
  async get(
    @CurrentUser() user: AuthUser,
    @Query('window') windowParam?: string,
    @Query('category') categoryParam?: string,
    @Query('composition') compositionParam?: string,
  ) {
    // A year when none is named, and a refusal on a word this application has no window
    // for. Read by the same function the two `/accounts` routes read it with, which is
    // where that decision and the reason for it are written.
    const window: TimeWindow = windowAsked(windowParam, '1y');

    // One name or several, comma-separated, because the reader can now tick more than
    // one box: `livret,crypto` is the pair the multi-select was asked for. Order and
    // repeats are dropped rather than honoured -- the answer is a set, and letting two
    // spellings of one request through would split the cache in two for nothing.
    //
    // `all` is the whole grammar's one exception and it stands alone: `all,livret` was
    // read as `livret`, which is a request for everything answered with one category and
    // silent about it, so it is refused like any other list this route cannot honour.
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
      window,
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
 * always somebody else's derived list -- the categories the application displays, the
 * windows the shared package defines -- so a refusal cannot come to enumerate a set the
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
