import { BadRequestException } from '@nestjs/common';
import { ZxcvbnFactory, type MatchExtended, type ZxcvbnResult } from '@zxcvbn-ts/core';
import { dictionary as commonWords, adjacencyGraphs } from '@zxcvbn-ts/language-common';
import { dictionary as frenchWords } from '@zxcvbn-ts/language-fr';
import { msg, msgWith, type ParameterizedKey } from '../common/errors';

/**
 * The rule a length bound cannot express: "motdepasse12345" is fifteen characters and
 * worthless. NIST SP 800-63B-4 makes a comparison against known and guessable secrets a
 * SHALL; the option taken is scoring rather than a blocklist, with zxcvbn-ts embedded and
 * no network call on any path.
 *
 * It refuses a password that is weak as a string, and never one that merely resembles the
 * reader. zxcvbn would take that context as `userInputs`, and it is deliberately not
 * passed: the resemblance half is said out loud instead, by `passwordEchoes` in
 * `@badlen/shared`, next to the field and while the reader is typing. A bad password
 * somebody chose knowingly is theirs.
 *
 * It runs in the service and not in a DTO decorator, because it is expensive and must run
 * after the cheap length bounds, which is an ordering a decorator does not give.
 *
 * The settings, measured over legitimate and weak passwords: `useLevenshteinDistance` is
 * off, since it multiplied the time by an order of magnitude and changed no decision;
 * `@zxcvbn-ts/language-en` is not installed, since `language-common` already carries the
 * English lists and it changed no decision either; `@zxcvbn-ts/language-fr` is, since it
 * changed a quarter of the French decisions, which is the point on a French product.
 */

/**
 * The score below which a password is refused: 4, and not the 3 most products use.
 *
 * zxcvbn calls 3 "safely unguessable" and 4 "very unguessable", both about an offline
 * attack on a slow hash, which is the scenario here. 3 accepts `motdepasse1234!` and
 * `jetaimemonamour`, which is the whole class this check exists for.
 *
 * What 4 costs at twelve characters is that some two-word French passphrases are refused.
 * The price is paid knowingly, and the sign-up text recommends no method, so nothing in
 * the product tells a reader to choose a password this check will turn down.
 *
 * It refuses what is guessable; it does not certify what is left.
 */
export const PASSWORD_MIN_SCORE = 4;

/**
 * Built once, on first use. Not a provider, because `AuthService` is constructed by hand
 * in the tests and another constructor argument would redden all of them for a dependency
 * none of them is about. Not at module load, because building it costs real time every
 * test process would pay for a checker most never call.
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
 * The one pattern out of the estimate worth telling the reader about: the longest one
 * that is not brute force. The estimate partitions the password, so the longest piece
 * does the most damage, and `bruteforce` names the stretches zxcvbn found nothing in,
 * which are the good parts.
 */
function mostTellingPattern(sequence: MatchExtended[]): MatchExtended | undefined {
  return sequence
    .filter((m) => m.pattern !== 'bruteforce' && m.pattern !== 'separator')
    .sort((a, b) => b.token.length - a.token.length)[0];
}

/** Dictionaries whose hits are worth naming as what they are rather than as "a word". */
const NAMES = new Set(['firstnames-fr', 'lastnames-fr']);
const LEAKED = new Set(['passwords-common']);

/**
 * What to say about a pattern, as a message key and the fragment it is about. One
 * sentence per shape rather than one generic sentence: "too weak" tells a reader to add
 * an exclamation mark, naming the repeated word tells them what to stop doing.
 */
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
 * The estimate itself, exported so a test can assert scores without going through a
 * throw. No context parameter, and that absence is the rule: a caller able to pass one
 * would be able to refuse a password for resembling its owner.
 */
export function scorePassword(password: string): ZxcvbnResult {
  return strengthChecker().check(password);
}

/**
 * Refuses a password that is guessable, saying which part of it gives it away. Called
 * after the DTO bounds and before argon2, since a password already refused for its length
 * has nothing to be scored.
 *
 * The sentence thrown is the reason alone: a method for choosing a better password is a
 * lecture delivered to somebody who is trying to get in.
 */
export function assertPasswordStrength(password: string): void {
  const result = scorePassword(password);
  if (result.score >= PASSWORD_MIN_SCORE) return;

  const telling = mostTellingPattern(result.sequence);
  // Under the bar with no nameable pattern: nothing honest to point at, so say the
  // general thing rather than invent a culprit.
  if (!telling) throw new BadRequestException(msg('auth.passwordGuessable'));
  const { key, fragment } = explain(telling);
  throw new BadRequestException(msgWith(key, fragment));
}
