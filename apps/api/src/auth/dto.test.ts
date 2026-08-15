import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { RegisterDto, ResetPasswordDto, TotpCodeDto } from './dto';
import { runWithLocale } from '../common/request-locale';

/**
 * What the sign-up screen answers, in the reader's language.
 *
 * These are the only checks a person meets before they own an account, and the
 * browser pre-checks none of them except the password length: `username` carries
 * no `pattern` attribute, so a name with a space in it reaches the API and comes
 * back as whatever class-validator decided to say. Its default is English.
 *
 * The messages are read through the same pipeline the request uses, so this also
 * proves the `message` option is evaluated per request and not frozen at import.
 */
async function refusals(dto: object, locale: 'fr' | 'en'): Promise<string[]> {
  return runWithLocale(locale, async () => {
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    return errors.flatMap((e) => Object.values(e.constraints ?? {}));
  });
}

describe('the sign-up form', () => {
  const bad = () =>
    plainToInstance(RegisterDto, { email: 'not-an-email', username: 'a b', password: 'short' });

  it('says why in French', async () => {
    expect(await refusals(bad(), 'fr')).toEqual(
      expect.arrayContaining([
        'Adresse email invalide',
        "L'identifiant n'accepte que lettres, chiffres, point, tiret bas et tiret",
        `Le mot de passe fait ${PASSWORD_MIN_LENGTH} caractères au minimum.`,
      ]),
    );
  });

  it('says why in English', async () => {
    expect(await refusals(bad(), 'en')).toEqual(
      expect.arrayContaining([
        'Invalid email address',
        'The username takes letters, digits, dot, underscore and dash only',
        `The password is ${PASSWORD_MIN_LENGTH} characters at the shortest.`,
      ]),
    );
  });

  it('leaves no English behind when French is asked for', async () => {
    const short = plainToInstance(RegisterDto, {
      email: 'a@example.test',
      username: 'ab',
      password: 'a'.repeat(300),
    });
    for (const said of await refusals(short, 'fr')) {
      expect(`${said} :: ${/\b(must|should|characters|longer|shorter)\b/.test(said)}`).toBe(
        `${said} :: false`,
      );
    }
  });

  it('answers the same way on the password screens', async () => {
    const dto = plainToInstance(ResetPasswordDto, { token: 't', password: 'short' });
    expect(await refusals(dto, 'en')).toContain(
      `The password is ${PASSWORD_MIN_LENGTH} characters at the shortest.`,
    );
    expect(await refusals(dto, 'fr')).toContain(
      `Le mot de passe fait ${PASSWORD_MIN_LENGTH} caractères au minimum.`,
    );
  });

  it('answers the same way on the two-factor code', async () => {
    const dto = plainToInstance(TotpCodeDto, { code: '12' });
    expect(await refusals(dto, 'fr')).toContain('Le code fait 6 chiffres.');
    expect(await refusals(dto, 'en')).toContain('The code is 6 digits.');
  });
});
