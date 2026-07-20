import { describe, it, expect } from 'vitest';
import { money, toDecimal, convert, pctChange, formatMoney } from './money.js';

describe('money', () => {
  it('keeps decimal precision as string', () => {
    expect(money('1234.56', 'EUR')).toEqual({ amount: '1234.56', currency: 'EUR' });
    expect(toDecimal({ amount: '0.1', currency: 'EUR' }).plus('0.2').toString()).toBe('0.3');
  });

  it('converts using an FX rate', () => {
    const usd = money('100', 'USD');
    expect(convert(usd, 'EUR', '0.92')).toEqual({ amount: '92', currency: 'EUR' });
  });

  it('returns the same object when currency matches', () => {
    const eur = money('50', 'EUR');
    expect(convert(eur, 'EUR', '1')).toBe(eur);
  });

  it('computes percentage change and guards divide-by-zero', () => {
    expect(pctChange('100', '125')).toBe(25);
    expect(pctChange('0', '10')).toBe(0);
  });

  it('formats currency for fr-FR', () => {
    const out = formatMoney(money('1234.5', 'EUR'));
    expect(out).toContain('1');
    expect(out).toContain('234');
  });
});
