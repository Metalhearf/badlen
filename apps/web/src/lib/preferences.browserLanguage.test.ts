import { afterEach, describe, expect, it } from 'vitest';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { readLangPref } = await import('./preferences');

const browserLanguages = (languages: string[]) =>
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });

afterEach(() => {
  browserLanguages(['fr-FR', 'fr']);
  localStorage.clear();
});

/** Audit finding: an English browser got the sign-in screens in French. */
describe('the language before one is chosen', () => {
  it('follows the first language of the browser the app is written in', () => {
    browserLanguages(['de-DE', 'en-GB', 'fr']);
    expect(readLangPref()).toBe('en');
  });

  it('falls back to French for a browser the app is not written for', () => {
    browserLanguages(['de-DE', 'ja']);
    expect(readLangPref()).toBe('fr');
  });

  it('lets a language already chosen win over the browser', () => {
    browserLanguages(['en-US']);
    localStorage.setItem('badlen:pref:lang', 'fr');
    expect(readLangPref()).toBe('fr');
  });
});
