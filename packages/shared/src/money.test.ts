import { describe, it, expect } from 'vitest';
import { pctChange, formatEur, formatNumber, formatPct } from './money.js';

// Intl uses narrow no-break spaces; compare on plain ones.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('money', () => {
  it('computes percentage change and guards divide-by-zero', () => {
    expect(pctChange('100', '125')).toBe(25);
    expect(pctChange('0', '10')).toBe(0);
  });

  it('formats EUR in French by default, and in English on request', () => {
    expect(plain(formatEur('1234.5'))).toBe('1 234,50 €');
    expect(plain(formatEur('1234.5', { locale: 'en' }))).toBe('€1,234.50');
  });

  it('formats plain numbers and percentages per locale', () => {
    expect(plain(formatNumber('1234.567', { decimals: 2 }))).toBe('1 234,57');
    expect(plain(formatNumber('1234.567', { decimals: 2, locale: 'en' }))).toBe('1,234.57');
    expect(plain(formatPct(12.5))).toBe('12,5 %');
    expect(plain(formatPct(12.5, { sign: true, locale: 'en' }))).toBe('+12.5 %');
    expect(plain(formatPct(-3.2, { sign: true }))).toBe('-3,2 %');
  });

  it('formats EUR compactly', () => {
    expect(formatEur('1500000', { compact: true })).toContain('M');
  });

  // Whole euros for an amount named inside a sentence, in either punctuation.
  it('formats EUR without cents on request', () => {
    expect(plain(formatEur('154699.66', { decimals: 0 }))).toBe('154 700 €');
    expect(plain(formatEur('154699.66', { decimals: 0, locale: 'en' }))).toBe('€154,700');
  });
});
