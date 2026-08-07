// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect, afterEach } from 'vitest';
import { formatEur, formatNumber, formatPct, formatPercent, signClass } from './format';
import { PREF_LANG_KEY } from './prefs';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

function setLang(lang: 'fr' | 'en') {
  localStorage.setItem(PREF_LANG_KEY, JSON.stringify(lang));
}

afterEach(() => localStorage.removeItem(PREF_LANG_KEY));

// Intl inserts narrow no-break spaces as group and unit separators; comparing on
// plain spaces keeps the expectations readable.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatPct', () => {
  it('adds a sign, with the French decimal comma', () => {
    setLang('fr');
    expect(plain(formatPct(12.5))).toBe('+12,5 %');
    expect(plain(formatPct(-3.24))).toBe('-3,2 %');
    expect(plain(formatPct(0))).toBe('0,0 %');
  });

  it('uses the decimal point in English', () => {
    setLang('en');
    expect(plain(formatPct(12.5))).toBe('+12.5 %');
    expect(plain(formatPct(-3.24))).toBe('-3.2 %');
  });
});

describe('formatPercent', () => {
  it('never adds a plus, because a share is not a variation', () => {
    setLang('fr');
    expect(plain(formatPercent(12.5))).toBe('12,5 %');
    expect(plain(formatPercent(77.6, 0))).toBe('78 %');
  });

  // Ten screens used to write this figure with a bare toFixed, which spells the
  // decimal point whatever the language: "8.3 mois de charges" sat beside
  // "218 669,67 €" on the dashboard. The separator has to follow the reader, and a
  // share asked for with no decimals keeps none: "78 %", never "78,0 %".
  it('keeps the point, and the space, in English', () => {
    setLang('en');
    expect(plain(formatPercent(12.5))).toBe('12.5 %');
    expect(plain(formatPercent(77.6, 0))).toBe('78 %');
  });
});

describe('formatEur', () => {
  it('follows the language for separators and symbol placement', () => {
    setLang('fr');
    expect(plain(formatEur(1234.5))).toBe('1 234,50 €');
    setLang('en');
    expect(plain(formatEur(1234.5))).toBe('€1,234.50');
  });

  it('compacts large amounts', () => {
    setLang('fr');
    expect(plain(formatEur(462_900, { compact: true }))).toBe('462,9 k €');
  });
});

describe('formatNumber', () => {
  it('honours the requested decimals', () => {
    setLang('en');
    expect(plain(formatNumber(0.0967, { maxDecimals: 4 }))).toBe('0.0967');
    expect(plain(formatNumber(1.5, { decimals: 2 }))).toBe('1.50');
  });
});

describe('signClass', () => {
  it('maps sign to a semantic class', () => {
    expect(signClass(5)).toBe('text-positive');
    expect(signClass(-5)).toBe('text-negative');
    expect(signClass(0)).toBe('text-ink-soft');
  });
});
