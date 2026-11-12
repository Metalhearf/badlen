import { randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cookieWarning, validateEnv } from './configuration';
import { API_SRC } from '../common/sources';

/**
 * The environment is the only thing a self-hoster writes by hand before the first
 * start, so what it rejects and how it says so is part of the install. These tests
 * pin the three values the README asks for, and the shape of connection URL the
 * compose file can produce from a password that was never meant for a URL.
 */
const base = {
  DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
};

describe('validateEnv', () => {
  it('accepts the three secrets the README asks for', () => {
    const cfg = validateEnv(base);
    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.PORT).toBe(3001);
  });

  it('seeds the demonstration account anywhere but in production', () => {
    const asked = { ...base, DEMO_SEED_ENABLED: 'true', DEMO_RESEED: 'true' };
    expect(validateEnv(asked)).toMatchObject({ DEMO_SEED_ENABLED: true, DEMO_RESEED: true });
    expect(validateEnv({ ...asked, NODE_ENV: 'production' })).toMatchObject({
      DEMO_SEED_ENABLED: false,
      DEMO_RESEED: false,
    });
  });

  it('refuses a JWT secret shorter than 16 characters', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  /**
   * The three lines ship empty in `.env.example`, so an empty value is the ordinary
   * first-start mistake. Booting on one would be worse than the pre-generated secrets
   * that option exists to avoid, and a refusal that only says "invalid" sends the reader
   * back to the README. So each empty secret names itself and the command that fills it.
   */
  it.each([
    ['DATABASE_URL', 'openssl rand -hex 24'],
    ['JWT_ACCESS_SECRET', 'openssl rand -hex 32'],
    ['SECRET_ENCRYPTION_KEY', 'openssl rand -base64 32'],
  ])('refuses an empty %s and names the command that fills it', (key, command) => {
    let thrown: unknown;
    try {
      validateEnv({ ...base, [key]: '' });
    } catch (e) {
      thrown = e;
    }
    const message = thrown instanceof Error ? thrown.message : String(thrown);
    expect(message).toContain(key);
    expect(message).toContain(command);
  });

  /**
   * A length floor that passes a value printed in the repository is not a floor. The
   * development example shipped `JWT_ACCESS_SECRET=change-me-access-secret` for a while,
   * 23 characters, so the only refusal a first start produced named the encryption key;
   * an operator who filled in that one line booted an instance signing every session
   * with a public value, and a token forged with it names whichever account it likes.
   */
  it.each([
    ['change-me-access-secret'],
    ['CHANGE_ME_PLEASE_this_is_long_enough'],
    ['replace-with-your-own-secret'],
    ['your-secret-goes-here-and-is-long'],
    ['example-secret-value-long-enough'],
  ])('refuses %s, which is a placeholder and not a secret', (value) => {
    let thrown: unknown;
    try {
      validateEnv({ ...base, JWT_ACCESS_SECRET: value });
    } catch (e) {
      thrown = e;
    }
    const message = thrown instanceof Error ? thrown.message : String(thrown);
    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).toContain('openssl rand -hex 32');
  });

  /**
   * And the file CONTRIBUTING tells a contributor to copy, read as a contributor fills
   * it in: the one refusal that stands first must not be the only one they ever see.
   */
  it('refuses the development example until every secret in it is filled', () => {
    const example = readFileSync(join(API_SRC, '..', '.env.example'), 'utf8');
    const env = Object.fromEntries(
      example
        .split('\n')
        .filter((line) => /^[A-Z][A-Z0-9_]*=/.test(line))
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );
    expect(env.JWT_ACCESS_SECRET).toBeDefined();

    expect(() => validateEnv(env)).toThrow(/JWT_ACCESS_SECRET/);
    // The encryption key filled in and nothing else: the next refusal is the one that
    // used to be missing.
    expect(() =>
      validateEnv({ ...env, SECRET_ENCRYPTION_KEY: base.SECRET_ENCRYPTION_KEY }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('refuses an encryption key that does not decode to 32 bytes', () => {
    // What `openssl rand -hex 32` gives, which is the other line of the README:
    // 64 characters that base64-decode to 48 bytes, not 32.
    const hex = Buffer.alloc(32).toString('hex');
    expect(() => validateEnv({ ...base, SECRET_ENCRYPTION_KEY: hex })).toThrow(
      /SECRET_ENCRYPTION_KEY.*32 bytes/s,
    );
  });

  it('refuses an encryption key that is one byte repeated, an all-zero one first', () => {
    for (const key of [Buffer.alloc(32), Buffer.alloc(32, 7)]) {
      expect(() => validateEnv({ ...base, SECRET_ENCRYPTION_KEY: key.toString('base64') })).toThrow(
        /SECRET_ENCRYPTION_KEY/,
      );
    }
  });

  it.each([
    ['a hash and a slash', 'postgresql://badlen:p@ss:w#rd/1@db:5432/badlen?schema=public'],
    ['a slash', 'postgresql://badlen:pa/ss@db:5432/badlen'],
    ['a question mark', 'postgresql://badlen:pa?ss@db:5432/badlen'],
  ])('names POSTGRES_PASSWORD when the URL holds %s', (_what, url) => {
    expect(() => validateEnv({ ...base, DATABASE_URL: url })).toThrow(/POSTGRES_PASSWORD/);
  });

  it.each([
    ['a percent-encoded password', 'postgresql://badlen:pa%3Ass@db:5432/badlen'],
    ['a unix socket host', 'postgresql:///badlen?host=/var/run/postgresql'],
    // These two survive: the parser takes the last `@` as the separator and lets the
    // password keep a `:`. Measured against the real stack, not assumed.
    ['an at sign in the password', 'postgresql://badlen:pa@ss@db:5432/badlen'],
    ['a colon in the password', 'postgresql://badlen:pa:ss@db:5432/badlen'],
  ])('accepts %s', (_what, url) => {
    expect(validateEnv({ ...base, DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  /**
   * The variable that decides whether the rate limiter reads X-Forwarded-For at all.
   * Its default is the one value that changes nothing, because an instance that never
   * heard of it must keep counting the address the connection comes from; see the
   * section on it in common/throttling.ts.
   */
  describe('TRUSTED_PROXY_HOPS', () => {
    it('is 0 when nothing says otherwise, and 0 when the line is left empty', () => {
      expect(validateEnv(base).TRUSTED_PROXY_HOPS).toBe(0);
      expect(validateEnv({ ...base, TRUSTED_PROXY_HOPS: '' }).TRUSTED_PROXY_HOPS).toBe(0);
      expect(validateEnv({ ...base, TRUSTED_PROXY_HOPS: '0' }).TRUSTED_PROXY_HOPS).toBe(0);
    });

    it('reads the number of proxies an operator writes', () => {
      expect(validateEnv({ ...base, TRUSTED_PROXY_HOPS: '1' }).TRUSTED_PROXY_HOPS).toBe(1);
      expect(validateEnv({ ...base, TRUSTED_PROXY_HOPS: '2' }).TRUSTED_PROXY_HOPS).toBe(2);
    });

    /**
     * Every rejection says the same sentence, because the three ways of getting it
     * wrong are one misreading of what the variable counts. `true` is the shape of the
     * toggles around it, `8080` the shape of the ports two lines up, and zod's own
     * "received NaN" or "Too big" would leave the reader none the wiser.
     */
    it.each([['true'], ['yes'], ['8080'], ['-1'], ['1.5'], ['one']])(
      'refuses %s and says what the number counts',
      (value) => {
        let thrown: unknown;
        try {
          validateEnv({ ...base, TRUSTED_PROXY_HOPS: value });
        } catch (e) {
          thrown = e;
        }
        const message = thrown instanceof Error ? thrown.message : String(thrown);
        expect(message).toContain('TRUSTED_PROXY_HOPS');
        expect(message).toContain('reverse proxies standing in front of the app');
      },
    );
  });

  it('warns when the public address is https and the session cookie is not marked for it', () => {
    expect(cookieWarning(false, 'https://wealth.example')).toContain('COOKIE_SECURE=true');
    expect(cookieWarning(true, 'https://wealth.example')).toBeUndefined();
    expect(cookieWarning(false, 'http://192.168.1.10:8080')).toBeUndefined();
  });

  it('reads "false" as false rather than as a non-empty string', () => {
    expect(validateEnv({ ...base, REGISTRATION_ENABLED: 'false' }).REGISTRATION_ENABLED).toBe(
      false,
    );
    expect(validateEnv({ ...base, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
  });
});
