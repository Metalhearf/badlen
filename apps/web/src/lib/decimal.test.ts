import { describe, expect, it } from 'vitest';
import { countInput, decimalInput, decimalNumber, optionalDecimalInput } from './decimal';

describe('decimalInput', () => {
  it('reads the comma as the decimal separator', () => {
    expect(decimalInput('1234,56')).toBe('1234.56');
    expect(decimalInput('-12,30')).toBe('-12.30');
    expect(decimalInput(',5')).toBe('0.5');
    expect(decimalInput('12,')).toBe('12');
  });

  it('drops the three spaces an amount is grouped with', () => {
    expect(decimalInput('1 234,56')).toBe('1234.56');
    expect(decimalInput('1\u00a0234,56')).toBe('1234.56');
    expect(decimalInput('1\u202f234,56')).toBe('1234.56');
    expect(decimalInput('  1 234 567  ')).toBe('1234567');
  });

  it('drops a trailing euro sign, so an amount copied off a Badlen screen pastes back', () => {
    expect(decimalInput('1\u202f234,56\u00a0€')).toBe('1234.56');
    expect(decimalInput('-12,30€')).toBe('-12.30');
  });

  it('passes the ambiguous forms through unread, for the API to refuse', () => {
    for (const typed of ['1.234,56', '1,234.56', '1,234,567', '€12']) {
      expect(decimalInput(typed)).not.toMatch(/^-?\d+(\.\d+)?$/);
    }
  });

  it('answers undefined for a blank field', () => {
    expect(decimalInput('')).toBeUndefined();
    expect(decimalInput(' \u202f')).toBeUndefined();
    expect(optionalDecimalInput('0,00 €')).toBeUndefined();
  });
});

describe('decimalNumber', () => {
  it('reads what decimalInput reads', () => {
    expect(decimalNumber('1 234,56 €')).toBe(1234.56);
    expect(decimalNumber('-0,5')).toBe(-0.5);
    expect(decimalNumber('')).toBeUndefined();
  });

  it('is NaN for anything that is not a plain decimal', () => {
    for (const typed of ['1.234,56', '1,234.56', 'abc', '1e5', '0x10', '12 %']) {
      expect(decimalNumber(typed)).toBeNaN();
    }
  });
});

describe('countInput', () => {
  it('reads digits', () => {
    expect(countInput(' 240 ')).toBe(240);
    expect(countInput('-1')).toBe(-1);
    expect(countInput('')).toBeUndefined();
  });

  it('refuses a grouped or fractional count rather than reading it as 1200, 12 or 15', () => {
    for (const typed of ['1 200', '1\u202f200', '1,5', '1.5', '12 €', 'abc']) {
      expect(countInput(typed)).toBeNaN();
    }
  });
});
