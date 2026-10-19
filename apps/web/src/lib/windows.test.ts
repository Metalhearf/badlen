// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect, afterEach } from 'vitest';
import { TIME_WINDOWS } from '@badlen/shared';
import { windowLabelsShort, windowLabelsLong } from './windows';
import { PREF_LANG_KEY } from './preferences';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

function setLang(lang: 'fr' | 'en') {
  localStorage.setItem(PREF_LANG_KEY, JSON.stringify(lang));
}

afterEach(() => localStorage.removeItem(PREF_LANG_KEY));

describe('windowLabelsShort', () => {
  it('labels the chips in French', () => {
    setLang('fr');
    const l = windowLabelsShort();
    expect(l['24h']).toBe('1J');
    expect(l['7d']).toBe('7J');
    expect(l['1y']).toBe('1A');
    expect(l.all).toBe('Tout');
  });

  it('labels the chips in English', () => {
    setLang('en');
    const l = windowLabelsShort();
    expect(l['24h']).toBe('1D');
    expect(l['7d']).toBe('7D');
    expect(l['1y']).toBe('1Y');
    expect(l.all).toBe('All');
    // YTD reads the same in both languages, so it is deliberately unchanged.
    expect(l.ytd).toBe('YTD');
  });
});

describe('windowLabelsLong', () => {
  it('spells the windows out per language', () => {
    setLang('fr');
    expect(windowLabelsLong().ytd).toBe('Depuis janvier');
    setLang('en');
    expect(windowLabelsLong().ytd).toBe('Year to date');
  });

  it('covers every window in both languages and both lengths', () => {
    for (const lang of ['fr', 'en'] as const) {
      setLang(lang);
      const short = windowLabelsShort();
      const long = windowLabelsLong();
      for (const w of TIME_WINDOWS) {
        expect(short[w], `${w} short in ${lang}`).toBeTruthy();
        expect(long[w], `${w} long in ${lang}`).toBeTruthy();
      }
      expect(Object.keys(short).sort()).toEqual(Object.keys(long).sort());
    }
  });
});
