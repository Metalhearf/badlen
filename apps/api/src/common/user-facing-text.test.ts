import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH } from '@badlen/shared';
import { msg, msgWith } from './errors';
import { READABLE_VERSIONS } from '../data-io/data-io.service';

/**
 * Every sentence the API puts in front of a person exists in both languages.
 *
 * errors.ts already makes that a type error for anything routed through `msg()`:
 * the English table is typed against the French one, so a key added to one and not
 * the other does not compile. What the compiler cannot see is a throw site that
 * skipped the table and spelled its sentence inline, which is how
 * "Utilisateur introuvable" and "Succès inconnu" reached an English reader. This
 * test is the part the type system cannot do.
 */

const API_SRC = join(__dirname, '..');

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [p] : [];
  });
}

describe('user-facing sentences', () => {
  it('are never spelled at the throw site', () => {
    // The message of an HTTP exception is serialised into the response body and
    // the web app renders it as is, so a literal here is a sentence in one
    // language. A non-string first argument (an object with extra fields, a value
    // built by msg()) is out of scope: only a bare literal is caught.
    const inlineMessage = /new [A-Za-z]*Exception\(\s*(['"`])/g;
    const offenders: string[] = [];

    for (const file of tsFiles(API_SRC)) {
      const source = readFileSync(file, 'utf8');
      const rel = file.slice(API_SRC.length + 1);
      for (const m of source.matchAll(inlineMessage)) {
        const line = source.slice(0, m.index).split('\n').length;
        offenders.push(`${rel}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('are never spelled in a validation decorator either', () => {
    // class-validator renders in English by default, so every DTO that overrides a
    // message has to go through the table rather than write the sentence itself.
    const offenders: string[] = [];

    for (const file of tsFiles(API_SRC)) {
      const source = readFileSync(file, 'utf8');
      const rel = file.slice(API_SRC.length + 1);
      for (const m of source.matchAll(/\bmessage:\s*(['"`])/g)) {
        const line = source.slice(0, m.index).split('\n').length;
        offenders.push(`${rel}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('name the export versions this build actually reads', () => {
    // The refusal enumerates the versions, and the list it enumerates lives in
    // another file. It was already one version behind, in both languages, from the
    // day version 3 was added.
    const readable = READABLE_VERSIONS.join(', ').replace(/, (\d+)$/, ' et $1');
    expect(msgWith('restore.unknownVersion', '9', 'fr')).toContain(`versions ${readable}`);
    expect(msgWith('restore.unknownVersion', '9', 'en')).toContain(
      `versions ${READABLE_VERSIONS.join(', ').replace(/, (\d+)$/, ' and $1')}`,
    );
  });

  it('answer the sign-up form in the language of the reader', () => {
    expect(msg('auth.usernameFormat', 'fr')).not.toBe(msg('auth.usernameFormat', 'en'));
    // The figure is the decorator's, so the sentence is asserted through the same door
    // `saysLimit` uses rather than as a frozen string.
    const min = String(PASSWORD_MIN_LENGTH);
    expect(msgWith('auth.passwordTooShort', min, 'en')).toBe(
      `The password is ${min} characters at the shortest.`,
    );
    expect(msgWith('auth.passwordTooShort', min, 'fr')).toBe(
      `Le mot de passe fait ${min} caractères au minimum.`,
    );
  });

  it('let no controller resolve the reader language for itself', () => {
    // Five handlers used to narrow a bare `@Query('lang')` into a locale, and a
    // parameter is not what the app sends: `lib/api.ts` puts the language on screen
    // into `Accept-Language`, on every call. Two of the five were sent no parameter
    // at all, and answered in French whatever the reader had picked, /recommendations
    // for the whole of the advice page. `currentLocale()` reads the parameter first
    // and the header after it, so it is the only correct answer and this keeps it the
    // only one written. `request-locale.ts` is where it is defined.
    const offenders: string[] = [];

    for (const file of tsFiles(API_SRC)) {
      const rel = file.slice(API_SRC.length + 1);
      if (rel === join('common', 'request-locale.ts')) continue;
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(/\btoLocale\s*\(/g)) {
        const line = source.slice(0, m.index).split('\n').length;
        offenders.push(`${rel}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('say "1 caractère" and not "1 caractères" when the bound is one', () => {
    // A bound of 1 is the common case on a required text field, so the sentence that
    // quotes it is the one a reader meets most: it has to read like a sentence.
    expect(msgWith('account.nameTooShort', '1', 'fr')).toBe(
      'Le nom du compte fait 1 caractère au minimum.',
    );
    expect(msgWith('account.nameTooShort', '1', 'en')).toBe(
      'The account name is 1 character at the shortest.',
    );
    expect(msgWith('account.nameTooLong', '80', 'fr')).toBe(
      'Le nom du compte fait 80 caractères au maximum.',
    );
  });
});
