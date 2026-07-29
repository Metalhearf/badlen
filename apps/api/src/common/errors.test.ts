import { describe, expect, it, vi } from 'vitest';
import { msg, msgWith } from './errors';
import { currentLocale, localeContext, runWithLocale } from './request-locale';

describe('user-facing messages', () => {
  it('falls back to French outside a request', () => {
    expect(currentLocale()).toBe('fr');
    expect(msg('account.notFound')).toBe('Compte introuvable');
  });

  it('follows the locale of the request being served', () => {
    runWithLocale('en', () => {
      expect(msg('account.notFound')).toBe('Account not found');
      expect(msg('auth.invalidCode')).toBe('Invalid code');
    });
    runWithLocale('fr', () => {
      expect(msg('auth.invalidCode')).toBe('Code invalide');
    });
  });

  it('quotes the offending value in either language', () => {
    runWithLocale('en', () => {
      expect(msgWith('asset.invalidIsin', 'FR00X')).toBe('Invalid ISIN: FR00X');
    });
    runWithLocale('fr', () => {
      expect(msgWith('asset.invalidIsin', 'FR00X')).toBe('ISIN invalide: FR00X');
    });
  });

  it('accepts an explicit locale, for text composed outside a request', () => {
    expect(msg('user.notFound', 'en')).toBe('User not found');
  });
});

describe('locale middleware', () => {
  const run = (query: Record<string, unknown>, headers: Record<string, unknown> = {}) => {
    let seen: string | undefined;
    const next = vi.fn(() => {
      seen = currentLocale();
    });
    // Only `query` and `headers` are read; the rest of the request is irrelevant.
    localeContext()({ query, headers } as never, {} as never, next);
    expect(next).toHaveBeenCalledOnce();
    return seen;
  };

  it('prefers the explicit lang parameter', () => {
    expect(run({ lang: 'en' })).toBe('en');
    expect(run({ lang: 'fr' }, { 'accept-language': 'en-GB' })).toBe('fr');
  });

  it('falls back to Accept-Language, then to French', () => {
    expect(run({}, { 'accept-language': 'en-GB,en;q=0.9' })).toBe('en');
    expect(run({}, { 'accept-language': 'de-DE' })).toBe('fr');
    expect(run({})).toBe('fr');
  });
});
