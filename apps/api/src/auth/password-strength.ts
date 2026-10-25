import { BadRequestException } from '@nestjs/common';
import { ZxcvbnFactory, type MatchExtended, type ZxcvbnResult } from '@zxcvbn-ts/core';
import { dictionary as commonWords, adjacencyGraphs } from '@zxcvbn-ts/language-common';
import { dictionary as frenchWords } from '@zxcvbn-ts/language-fr';
import { msg, msgWith, type ParameterizedKey } from '../common/errors';

/**
 * The rule a length bound cannot express: "motdepasse12345" is fifteen characters and
 * worthless. NIST SP 800-63B-4 makes a comparison against known and guessable secrets a
 * SHALL; this scores with zxcvbn-ts, embedded, no network call.
 *
 * Weak as a string, never resembling the reader: no `userInputs`. The resemblance is
 * only said, by `passwordEchoes` in `@badlen/shared`, as the reader types.
 *
 * In the service, not a DTO decorator: it is expensive and must run after the cheap
 * length bounds. Measured settings: `useLevenshteinDistance` off (ten times slower, no
 * decision changed); no `language-en` (`language-common` carries English); `language-fr`
 * on (it changed a quarter of the French decisions).
 */

/**
 * The score below which a password is refused: 4, not the usual 3. Both are about an
 * offline attack on a slow hash, and 3 accepts `motdepasse1234!` and `jetaimemonamour`.
 * The price: some two-word French passphrases are refused, and the sign-up text
 * recommends no method.
 */
export const PASSWORD_MIN_SCORE = 4;

/**
 * Built once, on first use: not a provider, because tests construct `AuthService` by
 * hand, and not at module load, which every test process would pay for.
 */
let checker: ZxcvbnFactory | undefined;

function strengthChecker(): ZxcvbnFactory {
  checker ??= new ZxcvbnFactory({
    dictionary: { ...commonWords, ...frenchWords },
    graphs: adjacencyGraphs,
  });
  return checker;
}

/**
 * The longest non-brute-force piece of the estimate: it does the most damage, and
 * `bruteforce` marks the stretches zxcvbn found nothing in.
 */
function mostTellingPattern(sequence: MatchExtended[]): MatchExtended | undefined {
  return sequence
    .filter((m) => m.pattern !== 'bruteforce' && m.pattern !== 'separator')
    .sort((a, b) => b.token.length - a.token.length)[0];
}

/** Dictionaries whose hits are worth naming as what they are rather than as "a word". */
const NAMES = new Set(['firstnames-fr', 'lastnames-fr']);
const LEAKED = new Set(['passwords-common']);

/** One sentence per shape: naming the repeated word tells the reader what to stop doing. */
function explain(match: MatchExtended): { key: ParameterizedKey; fragment: string } {
  const token = match.token;
  switch (match.pattern) {
    case 'dictionary':
      if (LEAKED.has(String(match.dictionaryName)))
        return { key: 'auth.passwordIsLeaked', fragment: token };
      if (NAMES.has(String(match.dictionaryName)))
        return { key: 'auth.passwordHasName', fragment: token };
      return { key: 'auth.passwordHasCommonWord', fragment: token };
    case 'spatial':
      return { key: 'auth.passwordIsKeyboardWalk', fragment: token };
    case 'repeat':
      return {
        key: 'auth.passwordRepeats',
        fragment: Array.isArray(match.baseToken) ? match.baseToken.join('') : match.baseToken,
      };
    case 'sequence':
      return { key: 'auth.passwordIsSequence', fragment: token };
    case 'date':
      return { key: 'auth.passwordHasDate', fragment: token };
    case 'regex':
      return { key: 'auth.passwordHasDate', fragment: token };
    default:
      return { key: 'auth.passwordHasCommonWord', fragment: token };
  }
}

/**
 * The estimate, exported for tests. No context parameter: a caller able to pass one could
 * refuse a password for resembling its owner.
 */
export function scorePassword(password: string): ZxcvbnResult {
  return strengthChecker().check(password);
}

/**
 * Refuses a guessable password, naming the part that gives it away. Called after the DTO
 * bounds and before argon2.
 */
export function assertPasswordStrength(password: string): void {
  const result = scorePassword(password);
  if (result.score >= PASSWORD_MIN_SCORE) return;

  const telling = mostTellingPattern(result.sequence);
  // Under the bar with nothing nameable: say the general thing, invent no culprit.
  if (!telling) throw new BadRequestException(msg('auth.passwordGuessable'));
  const { key, fragment } = explain(telling);
  throw new BadRequestException(msgWith(key, fragment));
}
