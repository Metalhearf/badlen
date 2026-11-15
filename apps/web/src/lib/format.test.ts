// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect, afterEach } from 'vitest';
import {
  formatEstimate,
  formatEur,
  formatNumber,
  formatPct,
  formatPercent,
  progressPercent,
  signClass,
} from './format';
import { PREF_LANG_KEY } from './preferences';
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
    expect(plain(formatPct(12.5))).toBe('+12.5%');
    expect(plain(formatPct(-3.24))).toBe('-3.2%');
  });
});

describe('formatPercent', () => {
  it('never adds a plus, because a share is not a variation', () => {
    setLang('fr');
    expect(plain(formatPercent(12.5))).toBe('12,5 %');
    expect(plain(formatPercent(77.6, 0))).toBe('78 %');
  });

  // A bare toFixed spells the decimal point whatever the language, which puts
  // "8.3 mois de charges" beside "218 669,67 €" on one dashboard. The separator has to
  // follow the reader, and a share asked for with no decimals keeps none: "78 %", never
  // "78,0 %".
  it('keeps the point, and no space before the sign, in English', () => {
    setLang('en');
    expect(plain(formatPercent(12.5))).toBe('12.5%');
    expect(plain(formatPercent(77.6, 0))).toBe('78%');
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
    expect(plain(formatEur(462_900, { compact: true }))).toBe('462,9 k€');
  });
});

describe('formatEstimate', () => {
  it('rounds to the euro, and to the hundred from 10 k€', () => {
    setLang('fr');
    expect(plain(formatEstimate(9765.31))).toBe('9 765 €');
    expect(plain(formatEstimate(818_367))).toBe('818 400 €');
    expect(plain(formatEstimate(-12_349.99))).toBe('-12 300 €');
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

describe('progressPercent', () => {
  it('reads 100 only once the target is reached', () => {
    expect(progressPercent(0.996)).toBe(99);
    expect(progressPercent(1)).toBe(100);
    expect(progressPercent(0.294)).toBe(29);
    expect(progressPercent(0)).toBe(0);
  });
});
