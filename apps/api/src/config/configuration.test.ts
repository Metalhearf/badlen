import { describe, it, expect } from 'vitest';
import { validateEnv } from './configuration';

/**
 * The environment is the only thing a self-hoster writes by hand before the first
 * start, so what it rejects and how it says so is part of the install. These tests
 * pin the three values the README asks for, and the shape of connection URL the
 * compose file can produce from a password that was never meant for a URL.
 */
const base = {
  DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  SECRET_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

describe('validateEnv', () => {
  it('accepts the three secrets the README asks for', () => {
    const cfg = validateEnv(base);
    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.PORT).toBe(3001);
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

  it('refuses an encryption key that does not decode to 32 bytes', () => {
    // What `openssl rand -hex 32` gives, which is the other line of the README:
    // 64 characters that base64-decode to 48 bytes, not 32.
    const hex = Buffer.alloc(32).toString('hex');
    expect(() => validateEnv({ ...base, SECRET_ENCRYPTION_KEY: hex })).toThrow(
      /SECRET_ENCRYPTION_KEY.*32 bytes/s,
    );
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

  it('reads "false" as false rather than as a non-empty string', () => {
    expect(validateEnv({ ...base, REGISTRATION_ENABLED: 'false' }).REGISTRATION_ENABLED).toBe(
      false,
    );
    expect(validateEnv({ ...base, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
  });
});
