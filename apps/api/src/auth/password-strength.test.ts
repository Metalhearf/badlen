import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { assertPasswordStrength, scorePassword, PASSWORD_MIN_SCORE } from './password-strength';
import { runWithLocale } from '../common/request-locale';

/**
 * The rule the length bound cannot express: the threshold is argued rather than picked,
 * and the refusal names what is wrong with *this* password.
 *
 * ## The two things this check keeps apart
 *
 * A password that is weak as a string is refused; a password that merely resembles the
 * reader (their username, their name, "badlen", the year) is not, because the reader owns
 * their own password. The separability of the two is what this file holds: every weak
 * password here is refused whether or not the context is scored, `motdepasse1234!`
 * included.
 *
 * The threshold is the reason this file is long. `PASSWORD_MIN_SCORE` is one number in
 * one file and nothing else in the repository would notice it moving, so the sample that
 * justified it lives here as assertions: every password a reader might reasonably choose
 * must clear it, and the weak ones must not.
 */
const refusal = (password: string, locale: 'fr' | 'en' = 'fr') =>
  runWithLocale(locale, () => {
    try {
      assertPasswordStrength(password);
      return null;
    } catch (err) {
      return err instanceof BadRequestException ? String(err.message) : `wrong error: ${err}`;
    }
  });

describe('the password strength check', () => {
  /**
   * Passwords of at least the minimum length that a reader would actually type, from a
   * password manager's twelve-character output up to a four-word French passphrase. The
   * last five sit at the minimum of twelve, which is the length where this check bites
   * hardest: everything shorter is already refused by the bound.
   */
  it('accepts every password a reader would reasonably choose', async () => {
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
      'xK7#mQ2$vL9!',
      'JmT4qXw9Zb2R',
      'Kp3!vXn8Qw6L',
      'zqf-mule-042x',
      'petit dejeuner',
    ];
    for (const password of legitimate) {
      expect(password.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect(`${password}: ${refusal(password) ?? 'accepted'}`).toBe(`${password}: accepted`);
    }
  });

  /**
   * Each of these resembles the reader: `ada`, `Ada Lovelace`, `ada@exemple.fr`, or the
   * product name and the year. None is weak as a string, which is exactly why they are
   * here: with no context scored, zxcvbn has no reason to mark them down and the score
   * reflects what they are.
   *
   * `badlenbadlenbadlen` is deliberately absent: it is refused, but as a repeat, and no
   * relaxation of the context would save a password that says one word three times.
   */
  it('no longer refuses a password for resembling the reader', () => {
    const fromContext = [
      'AdaLovelace2026!',
      'ada@exemple.fr!!',
      'badlen2026badlen',
      'Lovelace-Lovelace',
      'AdaLovelaceada',
      'ada-badlen-2026',
    ];
    for (const password of fromContext) {
      expect(`${password}: ${refusal(password) ?? 'accepted'}`).toBe(`${password}: accepted`);
    }
  });

  /**
   * The half that is refused, held on its own. This is the assertion separability rests
   * on: not one of these owes its refusal to the reader's context, so none of them can be
   * let through by relaxing it.
   */
  it('still refuses a password that is weak as a string', () => {
    const weak = [
      'motdepasse1234!',
      'motdepasse12',
      'azertyuiopqs',
      'bonjour12345',
      'password1234',
      'qwertyuiop12',
      'soleilsoleil',
      'football2026',
      'abcdefghijkl',
      'jetaimemonamour',
      'badlenbadlenbadlen',
    ];
    for (const password of weak) {
      expect(`${password}: ${refusal(password) ? 'refused' : 'ACCEPTED'}`).toBe(
        `${password}: refused`,
      );
    }
  });

  /**
   * The threshold, held from both sides. Lower it to the 3 most products use and
   * `motdepasse1234!` is accepted.
   */
  it('sits at the score that separates the sample, and not one below', () => {
    expect(PASSWORD_MIN_SCORE).toBe(4);
    for (const password of ['motdepasse1234!', 'jetaimemonamour']) {
      const score = scorePassword(password).score;
      expect(`${password} scores ${score}`).toBe(`${password} scores 3`);
    }
    for (const password of ['xK7#mQ2$vL9!', 'girafe cuivre parapluie lundi']) {
      const score = scorePassword(password).score;
      expect(`${password} scores ${score}`).toBe(`${password} scores 4`);
    }
  });

  /**
   * What 4 costs at twelve characters, recorded rather than discovered later: a two-word
   * French passphrase is refused where a three-word one is not. It is the price of keeping
   * `motdepasse1234!` out, and nothing in the product recommends the shape that pays it:
   * the sign-up text names no method.
   */
  it('refuses a two-word passphrase at the new minimum, knowingly', () => {
    expect(scorePassword('girafe cuivre').score).toBe(3);
    expect(refusal('girafe cuivre')).not.toBeNull();
    expect(scorePassword('trois girafes').score).toBe(4);
    expect(refusal('trois girafes')).toBeNull();
  });

  /**
   * Each of these is refused for a different reason, and the refusal has to quote the
   * offending piece of the reader's own password: a score, or "trop faible", sends a
   * reader off to add an exclamation mark.
   */
  it('says which part of the password gives it away', () => {
    const cases: Array<[string, string]> = [
      ['badlenbadlenbadlen', 'badlen'],
      ['azertyuiopqsdfg', 'azertyuiop'],
      ['motdepasse12345', 'motdepasse'],
      ['aaaaaaaaaaaaaaa', 'a'],
      ['12/03/1815-ete', '12/03/1815'],
    ];
    for (const [password, fragment] of cases) {
      const said = refusal(password);
      expect(`${password} -> ${said}`).toContain(fragment);
      // And never a score, a percentage or a bar: those are the things it replaces.
      expect(`${password} -> ${said}`).not.toMatch(/\bscore\b|\/4|%/);
    }
  });

  /**
   * The refusal is the reason and nothing else, in both languages: no general rule is
   * appended, here or on the sign-up form. A refusal says what is wrong with the password
   * in the box, and a reader who has just been turned down is not in the mood for a
   * lesson. The actionable half is the piece of their own password quoted back to them.
   */
  it('says the reason and does not append a method for choosing another', () => {
    for (const [locale, word] of [
      ['fr', 'déjà éventés'],
      ['en', 'already-leaked'],
    ] as const) {
      const said = refusal('motdepasse12345', locale);
      expect(`${locale}: ${said}`).toContain('motdepasse');
      expect(`${locale}: ${said}`).toContain(word);
      expect(`${locale}: ${said}`).not.toMatch(/quatre mots|four words|Prenez|Take four/);
    }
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
    scorePassword('warm up the matchers');
    const worst = [
      'une phrase de passe bien assez longue',
      '123456789012345',
      'motdepasseoublie1',
      'a'.repeat(200),
    ].reduce((max, password) => {
      const started = process.hrtime.bigint();
      scorePassword(password);
      return Math.max(max, Number(process.hrtime.bigint() - started) / 1e6);
    }, 0);
    expect(`slowest ${worst.toFixed(0)} ms, under 1000: ${worst < 1000}`).toContain('true');
  }, 30_000);
});
