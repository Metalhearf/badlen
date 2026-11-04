import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as argon2 from 'argon2';
import { cheapHash } from '../common/cheap-hash';
import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, passwordLength } from '@badlen/shared';
import {
  RegisterDto,
  ChangePasswordDto,
  ResetPasswordDto,
  LoginDto,
  DeleteAccountDto,
  DisableTotpDto,
} from './dto';
import { runWithLocale } from '../common/request-locale';

/**
 * The password policy, one test per rule.
 *
 * Three screens choose a password and four fields read one as proof, so there are seven
 * chances for a rule to be copied wrong or left out. Each rule is asserted on every route
 * `CHOICES` and `PROOFS` name, and, the half that is easy to forget, on the routes that
 * must not carry it. The field outside those two lists is
 * `ChangePasswordDto.currentPassword`, which spells its ceiling by hand rather than
 * taking `IsPasswordProof()`.
 *
 * The figures are read from `@badlen/shared` rather than typed, so lowering the minimum
 * cannot leave a green suite asserting the old one. What the sentences quote is checked
 * against the same constants for the same reason.
 */
async function refusals(dto: object, locale: 'fr' | 'en' = 'en'): Promise<string[]> {
  return runWithLocale(locale, async () => {
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    return errors.flatMap((e) => Object.values(e.constraints ?? {}));
  });
}

const long = (n: number) => 'p'.repeat(n);

/** A body of each shape that is valid but for the password under test. */
const CHOICES = {
  'sign-up': (password: string) =>
    plainToInstance(RegisterDto, { email: 'a@example.test', username: 'reader', password }),
  'the change card': (password: string) =>
    plainToInstance(ChangePasswordDto, { currentPassword: 'whatever', newPassword: password }),
  'the reset form': (password: string) =>
    plainToInstance(ResetPasswordDto, { token: 'a-token', password }),
};

const PROOFS = {
  'sign-in': (password: string) => plainToInstance(LoginDto, { identifier: 'reader', password }),
  'deleting the account': (password: string) => plainToInstance(DeleteAccountDto, { password }),
  'turning 2FA off': (password: string) => plainToInstance(DisableTotpDto, { password }),
};

describe('the password policy', () => {
  it('refuses a password under the minimum wherever one is chosen', async () => {
    for (const [where, body] of Object.entries(CHOICES)) {
      const said = await refusals(body(long(PASSWORD_MIN_LENGTH - 1)));
      expect(`${where}: ${said.join(' / ')}`).toBe(
        `${where}: The password is ${PASSWORD_MIN_LENGTH} characters at the shortest.`,
      );
    }
  });

  it('accepts a password exactly at the minimum wherever one is chosen', async () => {
    for (const [where, body] of Object.entries(CHOICES)) {
      expect(`${where}: ${(await refusals(body(long(PASSWORD_MIN_LENGTH)))).join(' / ')}`).toBe(
        `${where}: `,
      );
    }
  });

  it('refuses a password over the maximum wherever one is chosen', async () => {
    for (const [where, body] of Object.entries(CHOICES)) {
      const said = await refusals(body(long(PASSWORD_MAX_LENGTH + 1)));
      expect(`${where}: ${said.join(' / ')}`).toBe(
        `${where}: The password is ${PASSWORD_MAX_LENGTH} characters at the longest.`,
      );
    }
  });

  /**
   * The bound that matters most where it is easiest to forget. Without a ceiling on
   * sign-in the body parser's 25 MB is the real one and argon2 is handed whatever
   * arrives, on the one route an unauthenticated caller can reach at will.
   */
  it('refuses an oversized password wherever one is read as proof', async () => {
    for (const [where, body] of Object.entries(PROOFS)) {
      const said = await refusals(body(long(PASSWORD_MAX_LENGTH + 1)));
      expect(`${where}: ${said.join(' / ')}`).toBe(
        `${where}: The password is ${PASSWORD_MAX_LENGTH} characters at the longest.`,
      );
    }
  });

  /**
   * The other half of that rule, and the one a careless tightening would break: raising
   * the minimum must never lock out an account whose password predates it. The demo
   * account's is four characters and its stored hash is perfectly good.
   */
  it('holds no minimum where a password is read as proof', async () => {
    for (const [where, body] of Object.entries(PROOFS)) {
      expect(`${where}: ${(await refusals(body('demo'))).join(' / ')}`).toBe(`${where}: `);
    }
  });

  /**
   * NIST SP 800-63B-4 §3.1.1.1: "Each Unicode code point SHALL be counted as a single
   * character when evaluating password length." JavaScript's `.length` does not, and
   * these decorators are not written here: validator.js subtracts surrogate pairs before
   * it compares, which is what makes the server side already right.
   *
   * That is a property of a dependency, invisible in the DTO and free to change under a
   * minor upgrade, so it is pinned rather than assumed. Both ends, because miscounting
   * is a hole in the floor at one and a refused legal password at the other: eight emoji
   * measure sixteen under `.length` and would clear a minimum they are half of, and two
   * hundred measure four hundred and would be refused by a ceiling they sit exactly on.
   */
  it('counts code points and not UTF-16 units', async () => {
    const short = '🔒'.repeat(8);
    expect(short.length).toBe(16);
    expect(passwordLength(short)).toBe(8);
    expect((await refusals(CHOICES['sign-up'](short))).join(' / ')).toBe(
      `The password is ${PASSWORD_MIN_LENGTH} characters at the shortest.`,
    );

    const atTheCeiling = '🔒'.repeat(PASSWORD_MAX_LENGTH);
    expect(atTheCeiling.length).toBe(PASSWORD_MAX_LENGTH * 2);
    expect(await refusals(CHOICES['sign-up'](atTheCeiling))).toEqual([]);
  });

  /**
   * NIST: verifiers "SHALL NOT impose other composition rules (e.g., requiring mixtures
   * of different character types)". Nothing here does, and this is what keeps it that
   * way: every one of these is long enough and nothing else, and each would be refused
   * by one of the composition rules a well-meaning change tends to add back.
   */
  it('imposes no composition rule', async () => {
    const accepted = [
      'correcthorsebatteryst', // lower case only, no digit, no symbol
      '123456789012345678901', // digits only
      'trois mots suffisent ici', // spaces
      'où-êtes-vous-passé-2026', // accents
      '🐌🐌🐌 phrase de passe', // mixed planes
      '                     ', // nothing but spaces, and nothing trims it
    ];
    for (const password of accepted) {
      expect(`${password}: ${(await refusals(CHOICES['sign-up'](password))).join(' / ')}`).toBe(
        `${password}: `,
      );
    }
  });

  it('quotes the bound it enforces, in the language of the reader', async () => {
    const short = CHOICES['the reset form'](long(PASSWORD_MIN_LENGTH - 1));
    expect(await refusals(short, 'fr')).toEqual([
      `Le mot de passe fait ${PASSWORD_MIN_LENGTH} caractères au minimum.`,
    ]);
    const over = CHOICES['the reset form'](long(PASSWORD_MAX_LENGTH + 1));
    expect(await refusals(over, 'fr')).toEqual([
      `Le mot de passe fait ${PASSWORD_MAX_LENGTH} caractères au maximum.`,
    ]);
  });

  /**
   * Why the ceiling is 200 and not 72.
   *
   * bcrypt truncates at 72 bytes, which is the usual reason a product caps a password,
   * and it would make everything past that point decorative. This application hashes
   * with argon2id, which does not: two strings differing only at position 250 produce
   * different hashes, so every character a reader types is load-bearing all the way to
   * the bound. The ceiling here is about the cost of one attempt, not about the hash.
   */
  it('hashes every character it accepts, with no silent truncation', async () => {
    const typed = 'x'.repeat(249) + 'A' + 'y'.repeat(50);
    const nearly = 'x'.repeat(249) + 'B' + 'y'.repeat(50);
    const hash = await cheapHash(typed);
    expect(await argon2.verify(hash, typed)).toBe(true);
    expect(await argon2.verify(hash, nearly)).toBe(false);
  }, 20_000);
});
