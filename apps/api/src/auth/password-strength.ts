import { BadRequestException } from '@nestjs/common';
import { ZxcvbnFactory, type MatchExtended, type ZxcvbnResult } from '@zxcvbn-ts/core';
import { dictionary as commonWords, adjacencyGraphs } from '@zxcvbn-ts/language-common';
import { dictionary as frenchWords } from '@zxcvbn-ts/language-fr';
import { msg, msgWith, type ParameterizedKey } from '../common/errors';

/**
 * The rule a length bound cannot express: "motdepasse12345" is fifteen characters and
 * worthless.
 *
 * NIST SP 800-63B-4 makes this one normative — verifiers "SHALL compare the prospective
 * secret against a blocklist that contains known commonly used, expected, or compromised
 * passwords", listing breach corpuses, dictionary words and context-specific words. The
 * maintainer's decision of 2026-08-15 was the scoring option rather than a blocklist:
 * zxcvbn-ts, embedded, no network call on any path.
 *
 * ## What this refuses, and what it stopped refusing
 *
 * Two different things were refused here until 2026-08-17, and the maintainer released one
 * of them that day: the password that is **weak as a string** ("motdepasse1234!") stays
 * refused, and the password that merely **resembles the reader** (their username, their
 * name, "badlen", the year) does not.
 *
 * They were separable, which was the question worth answering before touching anything.
 * zxcvbn takes the context as `userInputs` and lowers the score of whatever matches it;
 * scoring against no context at all leaves every other verdict untouched. Measured on
 * this repository on 2026-08-17, over the sample below and 27 more passwords: dropping
 * the context changed the score of exactly the six context cases (all of them from 1–3 up
 * to 4, so all six now pass) and of none of the fourteen weak ones. `motdepasse1234!`
 * scores 3 with the context and 3 without.
 *
 * The half that was released is not gone, it moved: `passwordEchoes` in
 * `@badlen/shared` tells the reader, next to the field and while they are typing, that
 * their password holds their username or the year. It warns, it does not refuse, and
 * nothing on the server reads it. A bad password the reader chose knowingly is theirs.
 *
 * ## Where it runs
 *
 * In the service and not in a DTO decorator. It no longer needs the identity a decorator
 * cannot see, so that reason has expired; what remains is that it is expensive and must
 * run after the cheap length bounds have refused what they can, which is an ordering a
 * decorator does not give.
 *
 * ## The settings, each one measured rather than assumed
 *
 * Measured on this repository on 2026-08-15, over 10 legitimate passwords of fifteen
 * characters or more and 49 weak ones:
 *
 *   - `useLevenshteinDistance` is **off**. It multiplied the time by 10 to 60 (up to
 *     6 s for one password, against 16 ms without) and changed no decision at all.
 *   - `@zxcvbn-ts/language-en` is **not installed**. It changed 0 of 12 decisions on
 *     English weak passwords — `language-common` already carries the English lists — and
 *     roughly doubled the time.
 *   - `@zxcvbn-ts/language-fr` **is**. It changed 5 decisions out of 20 on French weak
 *     passwords (`lundimardimercredi` 4 → 0, `printempsetehiver` 4 → 3), which is the
 *     whole point on a French product.
 *
 * What that leaves costs 127 ms to build once and 14 MB of heap, then a mean of 76 ms and
 * a worst case of 287 ms per password. It runs on three routes a person visits a handful
 * of times, behind the rate limiter and after the length bounds, so a caller cannot make
 * the server spend it in a loop.
 */

/**
 * The score below which a password is refused, and why it is still 4 and not the 3 that
 * most products use, now that the argument that put it there has been retired.
 *
 * zxcvbn's own scale calls 3 "safely unguessable" (10^8 guesses) and 4 "very
 * unguessable" (10^10). Both readings are about an offline attack on a slow hash, which
 * is the right scenario here since the hash is argon2id and the stored rows are what a
 * breach would carry.
 *
 * 4 was chosen on 2026-08-15 because 3 let the context cases through: `badlen2026badlen`
 * and `AdaLovelace2026!` both score 3. That reason expired on 2026-08-17 with the context
 * itself, so the figure was re-measured from scratch against the only thing it is now
 * asked to do — refuse a password that is weak as a string, at the new minimum of twelve
 * characters rather than the old fifteen.
 *
 * It survives on one case, which happens to be the one the maintainer named: `motdepasse1234!`
 * scores 3, so a threshold of 3 would accept it. So would `jetaimemonamour`. Every one of
 * the fourteen weak twelve-to-fifteen character passwords measured scores 3 or below, and
 * every generated password of twelve characters measured scores 4.
 *
 * What 4 costs at twelve characters is a two-word French passphrase: `girafe cuivre` and
 * `quatre chevaux` score 3 and are refused, where `trois girafes` and `petit dejeuner`
 * score 4 and are not. That price is paid knowingly, and it is smaller than it was: the
 * sign-up text no longer recommends a method, so nothing in the product tells a reader to
 * choose a password this check will turn down.
 *
 * This check refuses what is *guessable*; it does not certify what is left.
 * `Ada.Lovelace.1815` (10^11.5) and `bonjourlemonde12` both clear the bar on the estimate
 * itself and always did.
 */
export const PASSWORD_MIN_SCORE = 4;

/**
 * Built once, on first use, rather than at module load or in a Nest provider.
 *
 * Not a provider because `AuthService` is constructed by hand in five test files, and a
 * seventh constructor argument would redden all of them for a dependency none of them is
 * about. Not at module load because that is 127 ms every test process pays for a checker
 * most of them never call.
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
 * The one pattern out of the estimate that is worth telling the reader about: the longest
 * one that is not brute force.
 *
 * Longest, because the estimate is a partition of the password and the piece covering the
 * most characters is the piece doing the most damage. `bruteforce` is what zxcvbn calls
 * the stretches it found nothing in — the good parts — so naming one would be telling a
 * reader that the strongest thing they typed is the problem.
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
 * What to say about a pattern, as a message key and the fragment it is about.
 *
 * One sentence per shape rather than one generic sentence, because the maintainer asked for
 * a refusal that says what is wrong with *this* password. "Trop faible" tells a reader to
 * add an exclamation mark; "vous répétez badlen" tells them what to stop doing.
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
 * The estimate itself, exported so a test can assert scores without going through a throw.
 *
 * No context parameter any more, and that absence is the rule: a caller that could pass
 * one would be a caller that could bring back the refusal the maintainer removed on
 * 2026-08-17.
 */
export function scorePassword(password: string): ZxcvbnResult {
  return strengthChecker().check(password);
}

/**
 * Refuses a password that is guessable, saying which part of it gives it away.
 *
 * Called by `register`, `changePassword` and `resetPassword`, after the DTO bounds and
 * before argon2: the length rules are cheap and this one is not, and a password already
 * refused for its length has nothing to be scored.
 *
 * The sentence thrown is the reason alone. It used to carry a second half — "take four
 * unrelated words instead" — and the maintainer removed it on 2026-08-17 along with the same
 * advice on the sign-up form: a refusal says what is wrong with *this* password, and a
 * method for choosing a different one is a lecture delivered to somebody who is trying to
 * get in.
 */
export function assertPasswordStrength(password: string): void {
  const result = scorePassword(password);
  if (result.score >= PASSWORD_MIN_SCORE) return;

  const telling = mostTellingPattern(result.sequence);
  // No nameable pattern and still under the bar means the password is short-ish random
  // or a shape zxcvbn scores low without matching: there is nothing honest to point at,
  // so it says the general thing instead of inventing a culprit.
  if (!telling) throw new BadRequestException(msg('auth.passwordGuessable'));
  const { key, fragment } = explain(telling);
  throw new BadRequestException(msgWith(key, fragment));
}
