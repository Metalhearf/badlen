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
 * zxcvbn-ts, embedded, no network call on any path, which also covers the third of those
 * three categories that a list of leaked passwords cannot — the reader's own name.
 *
 * ## Where it runs
 *
 * In the service and not in a DTO decorator, because two thirds of the context is not in
 * the body. Sign-up carries the email and the username it is creating; the change card
 * and the reset form carry a password and nothing else, and the identity they must be
 * scored against is the row the service has already loaded. A decorator cannot see it.
 *
 * ## The settings, each one measured rather than assumed
 *
 * Measured on this repository on 2026-08-15, over 10 legitimate passwords of fifteen
 * characters or more and 49 weak ones, scored with the same context this file builds:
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
 * The score below which a password is refused, and why it is 4 and not the 3 that most
 * products use.
 *
 * zxcvbn's own scale calls 3 "safely unguessable" (10^8 guesses) and 4 "very
 * unguessable" (10^10). Both readings are about an offline attack on a slow hash, which
 * is the right scenario here since the hash is argon2id and the stored rows are what a
 * breach would carry.
 *
 * The measurement is what settles it. At fifteen characters and above — which is where
 * this check runs at all, the length bound having already refused everything shorter —
 * almost nothing scores below 3, so a threshold of 3 barely does anything. It let through
 * both of the cases the maintainer named when asking for this: `badlen2026badlen` scores 3,
 * and `AdaLovelace2026!` scores 3. A rule asked to catch the product name, the year and
 * the reader's own name, that catches none of the three, is not a rule.
 *
 * Against 4: all ten legitimate passwords in the sample reach it, including the four-word
 * French passphrases the help text recommends (10^16 to 10^34 guesses, an order of
 * magnitude clear of the bar) and a password manager's fifteen-character output. Fifteen
 * of the seventeen weak ones are refused.
 *
 * The two that survive are recorded rather than argued away: `Ada.Lovelace.1815` (10^11.5)
 * and `bonjourlemonde12`. Both are seventeen and sixteen characters of separated words
 * with a year zxcvbn has no reason to expect, and both sit above the bar on the estimate
 * itself. This check refuses what is *guessable*; it does not certify what is left.
 *
 * One blind spot is worth naming because it is in the middle of what this was asked to
 * do: `Ada-Lovelace-ada` is the reader's own name twice and scores 4. zxcvbn matches the
 * middle `Lovelace` against the context, then reads `Ada-` and `-ada` as brute force
 * rather than the same name again, because of the capital and the dash. Without the
 * dashes it scores 3 and is refused. `password-strength.test.ts` pins both, so an upgrade
 * that closes it fails the suite and this paragraph goes with it.
 */
export const PASSWORD_MIN_SCORE = 4;

/**
 * What a password must not be built out of, beyond the dictionaries: the things a person
 * who knows the reader — or who is simply looking at the product — would try first.
 *
 * The year is here because it is the single most common suffix and the one a dictionary
 * cannot hold: it moves. Next year is included because a password chosen in December is
 * about as likely to carry it as this one.
 */
function productAndCalendarContext(now: Date): string[] {
  const year = now.getFullYear();
  return ['badlen', 'Badlen', 'BADLEN', String(year), String(year + 1), String(year - 1)];
}

/** Who the reader is, as far as anything on the three routes knows. */
export interface PasswordOwner {
  email?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

/**
 * The identity a password is scored against, flattened into the strings zxcvbn matches on.
 *
 * The email is split as well as kept whole: `ada@exemple.fr` as one string only catches
 * the reader who types their whole address, while `ada` and `exemple` catch the far more
 * common "local part plus something". Empty strings are dropped, or zxcvbn spends its
 * time matching nothing.
 */
export function passwordContext(owner: PasswordOwner, now = new Date()): string[] {
  const email = owner.email ?? '';
  const parts = [
    owner.username,
    owner.firstName,
    owner.lastName,
    email,
    ...email.split(/[@.]/),
    ...productAndCalendarContext(now),
  ];
  return [...new Set(parts.filter((p): p is string => typeof p === 'string' && p.length > 0))];
}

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
      if (match.dictionaryName === 'userInputs')
        return { key: 'auth.passwordFromYourDetails', fragment: token };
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

/** The estimate itself, exported so a test can assert scores without going through a throw. */
export function scorePassword(password: string, context: string[]): ZxcvbnResult {
  return strengthChecker().check(password, context);
}

/**
 * Refuses a password that is guessable, saying which part of it gives it away.
 *
 * Called by `register`, `changePassword` and `resetPassword`, after the DTO bounds and
 * before argon2: the length rules are cheap and this one is not, and a password already
 * refused for its length has nothing to be scored.
 */
export function assertPasswordStrength(password: string, owner: PasswordOwner): void {
  const result = scorePassword(password, passwordContext(owner));
  if (result.score >= PASSWORD_MIN_SCORE) return;

  const telling = mostTellingPattern(result.sequence);
  // No nameable pattern and still under the bar means the password is short-ish random
  // or a shape zxcvbn scores low without matching: there is nothing honest to point at,
  // so it says the general thing instead of inventing a culprit.
  const reason = telling
    ? msgWith(explain(telling).key, explain(telling).fragment)
    : msg('auth.passwordGuessable');
  // The advice half is added by the message table, so nothing here is a sentence.
  throw new BadRequestException(msgWith('auth.passwordRefused', reason));
}
