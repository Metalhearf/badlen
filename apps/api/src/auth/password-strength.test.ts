import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import {
  assertPasswordStrength,
  passwordContext,
  scorePassword,
  PASSWORD_MIN_SCORE,
  type PasswordOwner,
} from './password-strength';
import { runWithLocale } from '../common/request-locale';

/**
 * The rule the length bound cannot express, and the three things the maintainer asked of it
 * when approving zxcvbn-ts on 2026-08-15: the score sees the reader's context, the
 * threshold is argued rather than picked, and the refusal names what is wrong with *this*
 * password.
 *
 * The threshold is the reason this file is long. `PASSWORD_MIN_SCORE` is one number in
 * one file and nothing else in the repository would notice it moving, so the sample that
 * justified it lives here as assertions: every password a policy-abiding reader might
 * choose must clear it, and the weak ones it was raised to catch must not. Lower it to 3
 * and the two cases that prompted this — the product name with the year, and the reader's
 * own name — go green again.
 */
const ADA: PasswordOwner = {
  email: 'ada@exemple.fr',
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
};

const refusal = (password: string, owner: PasswordOwner = ADA, locale: 'fr' | 'en' = 'fr') =>
  runWithLocale(locale, () => {
    try {
      assertPasswordStrength(password, owner);
      return null;
    } catch (err) {
      return err instanceof BadRequestException ? String(err.message) : `wrong error: ${err}`;
    }
  });

describe('the password strength check', () => {
  /**
   * Ten passwords of at least the minimum length that a reader following the help text
   * would actually type, including the four-word French passphrase it recommends and a
   * password manager's fifteen-character output. If the threshold ever refuses one of
   * these, it is refusing the advice the product gives.
   */
  it('accepts every password the help text tells a reader to choose', async () => {
    const legitimate = [
      'girafe cuivre parapluie lundi',
      'brouette lampe quarante deux',
      'le vieux moulin tourne encore',
      'xK7#mQ2$vL9!pR4',
      'Rt8vNq3zLm5wJc2',
      'saumon-quai-1867-bd',
      'une phrase de passe bien assez longue',
      'correct horse battery',
      'vacances a la montagne',
      'trois cafes et un croissant',
    ];
    for (const password of legitimate) {
      expect(password.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect(`${password}: ${refusal(password) ?? 'accepted'}`).toBe(`${password}: accepted`);
    }
  });

  /**
   * The maintainer's first requirement: the score sees who is asking. None of these is weak
   * as a string — each is fifteen characters or more of mixed content — and each is the
   * first thing somebody who knows the reader, or who has merely read the product's name
   * off the page, would try.
   */
  it('refuses a password built out of the reader’s own context', () => {
    const fromContext = [
      'AdaLovelace2026!',
      'ada@exemple.fr!!',
      'badlen2026badlen',
      'Lovelace-Lovelace',
      'badlenbadlenbadlen',
      'AdaLovelaceada',
    ];
    for (const password of fromContext) {
      expect(`${password}: ${refusal(password) ? 'refused' : 'ACCEPTED'}`).toBe(
        `${password}: refused`,
      );
    }
  });

  /**
   * Where the estimate stops, written down rather than left for somebody to discover.
   *
   * `Ada-Lovelace-ada` is the reader's own name twice and scores 4 (10^10.5), half an
   * order of magnitude over the bar: zxcvbn matches the middle `Lovelace` against the
   * context and then reads `Ada-` and `-ada` as brute force rather than as the same name
   * again, because of the capital and the dash. Drop the dashes and it scores 3 and is
   * refused, which is the version above.
   *
   * Pinned as a known limit, not as a wish: if a zxcvbn upgrade starts catching it, this
   * test fails and the limit gets deleted from the docblock at the same time.
   */
  it('has a known blind spot: the same name split by punctuation and case', () => {
    expect(scorePassword('Ada-Lovelace-ada', passwordContext(ADA)).score).toBe(4);
    expect(scorePassword('AdaLovelaceada', passwordContext(ADA)).score).toBe(3);
  });

  /** The context is the reader's, not a fixed list: another account's details are not theirs. */
  it('scores each reader against their own details and nobody else’s', () => {
    const bob: PasswordOwner = { username: 'bob', email: 'bob@ailleurs.fr', firstName: 'Bob' };
    expect(refusal('AdaLovelace2026!', ADA)).not.toBeNull();
    expect(scorePassword('AdaLovelace2026!', passwordContext(bob)).score).toBeGreaterThan(
      scorePassword('AdaLovelace2026!', passwordContext(ADA)).score,
    );
  });

  /** The year moves, so it cannot live in a dictionary. It is built from the clock. */
  it('knows the current year without anybody updating a list', () => {
    const year = String(new Date().getFullYear());
    expect(passwordContext(ADA)).toContain(year);
    // Asked as if it were three years from now: the context follows the clock rather
    // than a literal somebody has to remember to bump.
    const later = new Date(Date.UTC(2029, 5, 1));
    expect(passwordContext(ADA, later)).toContain('2029');
    expect(passwordContext(ADA, later)).not.toContain(year === '2029' ? 'never' : year);
  });

  /**
   * The threshold, held from both sides. This is the assertion that fails if anybody
   * lowers `PASSWORD_MIN_SCORE` to the 3 most products use: at fifteen characters and up,
   * 3 lets the context cases through.
   */
  it('sits at the score that separates the sample, and not one below', () => {
    expect(PASSWORD_MIN_SCORE).toBe(4);
    for (const password of ['badlen2026badlen', 'AdaLovelace2026!']) {
      const score = scorePassword(password, passwordContext(ADA)).score;
      expect(`${password} scores ${score}`).toBe(`${password} scores 3`);
    }
  });

  /**
   * The maintainer's third requirement. Each of these is refused for a different reason, and
   * the refusal has to quote the offending piece of the reader's own password: a score, or
   * "trop faible", sends a reader off to add an exclamation mark.
   */
  it('says which part of the password gives it away', () => {
    const cases: Array<[string, string]> = [
      ['badlenbadlenbadlen', 'badlen'],
      ['azertyuiopqsdfg', 'azertyuiop'],
      ['motdepasse12345', 'motdepasse'],
      ['aaaaaaaaaaaaaaa', 'a'],
      ['AdaLovelace2026!', 'Lovelace'],
    ];
    for (const [password, fragment] of cases) {
      const said = refusal(password);
      expect(`${password} -> ${said}`).toContain(fragment);
      // And never a score, a percentage or a bar: those are the things it replaces.
      expect(`${password} -> ${said}`).not.toMatch(/\bscore\b|\/4|%/);
    }
  });

  /** The advice comes with every refusal, so a reader is never told no without a way out. */
  it('always says what to do instead, in the language of the reader', () => {
    expect(refusal('motdepasse12345', ADA, 'fr')).toContain('quatre mots');
    expect(refusal('motdepasse12345', ADA, 'en')).toContain('four words');
    // The French half is written to the reader, in the vouvoiement the product uses.
    expect(refusal('motdepasse12345', ADA, 'fr')).toContain('Prenez');
  });

  /**
   * A password with nothing nameable in it still has to be refused with a sentence rather
   * than an empty one. `'0000000000000000'` matches as a repeat, so the fallback is
   * reached by scoring something with no pattern at all under the bar — which the length
   * rule would catch first in production, and which is exactly why this is a unit test.
   */
  it('refuses with a sentence even when it has no pattern to point at', () => {
    const said = refusal('qx7z');
    expect(said).not.toBeNull();
    expect(said!.length).toBeGreaterThan(20);
  });

  /**
   * No network, ever. The whole reason this option was chosen over an HIBP lookup: a
   * self-hosted instance behind no outbound route must refuse a weak password exactly the
   * way a connected one does.
   */
  it('reaches no network', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error('the strength check made a network call');
    }) as typeof fetch;
    try {
      expect(refusal('motdepasse12345')).not.toBeNull();
      expect(refusal('girafe cuivre parapluie lundi')).toBeNull();
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  /**
   * It runs on three routes a person visits a handful of times, but it runs before argon2
   * and inside the request, so a pathological password must not hold the event loop for
   * seconds. The bound is loose on purpose — this is a regression pin against a setting
   * (Levenshtein matching, an extra dictionary) that multiplies the cost, not a benchmark.
   */
  it('costs milliseconds and not seconds, even at the length ceiling', () => {
    scorePassword('warm up the matchers', ['x']);
    const worst = [
      'une phrase de passe bien assez longue',
      '123456789012345',
      'motdepasseoublie1',
      'a'.repeat(200),
    ].reduce((max, password) => {
      const started = process.hrtime.bigint();
      scorePassword(password, passwordContext(ADA));
      return Math.max(max, Number(process.hrtime.bigint() - started) / 1e6);
    }, 0);
    expect(`slowest ${worst.toFixed(0)} ms, under 1000: ${worst < 1000}`).toContain('true');
  }, 30_000);
});
