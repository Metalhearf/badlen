import { BadRequestException } from '@nestjs/common';
import { ZxcvbnFactory, type MatchExtended, type ZxcvbnResult } from '@zxcvbn-ts/core';
import { dictionary as commonWords, adjacencyGraphs } from '@zxcvbn-ts/language-common';
import { dictionary as frenchWords } from '@zxcvbn-ts/language-fr';
import { msg, msgWith, type ParameterizedKey } from '../common/errors';

// What a length bound cannot express: "motdepasse12345" is fifteen characters and worthless
// (NIST SP 800-63B-4 makes the check a SHALL). Scored with zxcvbn-ts, embedded, no network.
// No `userInputs`: resembling the reader only warns, in `@badlen/shared`. In the service, after
// the cheap DTO bounds. Measured: Levenshtein off (ten times slower, no decision changed),
// `language-fr` on (it changed a quarter of the French decisions).

/** 4, not the usual 3: 3 accepts `motdepasse1234!` and `jetaimemonamour`. */
export const PASSWORD_MIN_SCORE = 4;

/** Built on first use: not a provider (tests build `AuthService` by hand), not at module load. */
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

const NAMES = new Set(['firstnames-fr', 'lastnames-fr']);
const LEAKED = new Set(['passwords-common']);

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

/** Refuses a guessable password, naming the part that gives it away. */
export function assertPasswordStrength(password: string): void {
  const result = scorePassword(password);
  if (result.score >= PASSWORD_MIN_SCORE) return;

  const telling = mostTellingPattern(result.sequence);
  // Under the bar with nothing nameable: say the general thing, invent no culprit.
  if (!telling) throw new BadRequestException(msg('auth.passwordGuessable'));
  const { key, fragment } = explain(telling);
  throw new BadRequestException(msgWith(key, fragment));
}
