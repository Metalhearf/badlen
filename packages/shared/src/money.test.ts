import { describe, it, expect } from 'vitest';
import { pctChange, formatEur } from './money.js';

describe('money', () => {
  it('computes percentage change and guards divide-by-zero', () => {
    expect(pctChange('100', '125')).toBe(25);
    expect(pctChange('0', '10')).toBe(0);
  });

  it('formats EUR for fr-FR', () => {
    const out = formatEur('1234.5');
    expect(out).toContain('1');
    expect(out).toContain('234');
  });

  it('formats EUR compactly', () => {
    expect(formatEur('1500000', { compact: true })).toContain('M');
  });
});
