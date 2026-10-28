import { describe, expect, it } from 'vitest';
import {
  countInput,
  decimalInput,
  decimalNumber,
  decimalText,
  optionalDecimalInput,
} from './decimal';

/** What a reader can type, and what each language reads, `null` for refused. */
const READINGS: [typed: string, fr: string | null, en: string | null][] = [
  // The decimal separator of each language.
  ['1234,56', '1234.56', null],
  ['1234.56', '1234.56', '1234.56'],
  ['-12,30', '-12.30', null],
  [',5', '0.5', null],
  ['.5', '0.5', '0.5'],
  ['12,', '12', null],
  // French groups with spaces, all three kinds of them.
  ['1 234,56', '1234.56', null],
  ['1\u00a0234,56', '1234.56', null],
  ['1\u202f234,56', '1234.56', null],
  ['  1 234 567  ', '1234567', '1234567'],
  // English groups with a comma, every three digits and nowhere else; French reads the
  // same comma as its decimal separator.
  ['6,000', '6.000', '6000'],
  ['1,234.56', null, '1234.56'],
  ['1,234,567.5', null, '1234567.5'],
  ['-1,234', '-1.234', '-1234'],
  ['12,5', '12.5', null],
  ['12,50', '12.50', null],
  ['1,23,456', null, null],
  ['1,234.5,6', null, null],
  // Two separators that form no grouping of the language.
  ['1.234,56', null, null],
  ['1.234.567', null, null],
  // A euro sign at either end, as Badlen prints an amount in each language.
  ['1\u202f234,56\u00a0€', '1234.56', null],
  ['€1,234.56', null, '1234.56'],
  ['-12,30€', '-12.30', null],
  ['-€12.30', '-12.30', '-12.30'],
  ['12 %', null, null],
];

const plain = /^-?\d+(\.\d+)?$/;

describe('decimalInput', () => {
  it.each(READINGS)('reads %j as %j in French and %j in English', (typed, fr, en) => {
    for (const [locale, expected] of [
      ['fr', fr],
      ['en', en],
    ] as const) {
      const read = decimalInput(typed, locale);
      if (expected === null) expect(read).not.toMatch(plain);
      else expect(read).toBe(expected);
    }
  });

  it('answers undefined for a blank field, in both languages', () => {
    for (const locale of ['fr', 'en'] as const) {
      expect(decimalInput('', locale)).toBeUndefined();
      expect(decimalInput(' \u202f', locale)).toBeUndefined();
    }
    expect(optionalDecimalInput('0,00 €', 'fr')).toBeUndefined();
    expect(optionalDecimalInput('€0.00', 'en')).toBeUndefined();
  });
});

describe('decimalNumber', () => {
  it('reads what decimalInput reads, and is NaN for what it refuses', () => {
    expect(decimalNumber('1 234,56 €', 'fr')).toBe(1234.56);
    expect(decimalNumber('€1,234.56', 'en')).toBe(1234.56);
    expect(decimalNumber('', 'en')).toBeUndefined();
    for (const typed of ['1.234,56', 'abc', '1e5', '0x10']) {
      expect(decimalNumber(typed, 'fr')).toBeNaN();
      expect(decimalNumber(typed, 'en')).toBeNaN();
    }
    expect(decimalNumber('12,5', 'en')).toBeNaN();
    expect(decimalNumber('6,000', 'fr')).toBe(6);
  });
});

describe('countInput', () => {
  it('reads digits', () => {
    expect(countInput(' 240 ')).toBe(240);
    expect(countInput('-1')).toBe(-1);
    expect(countInput('')).toBeUndefined();
  });

  it('refuses a grouped or fractional count rather than reading it as 1200, 12 or 15', () => {
    for (const typed of ['1 200', '1\u202f200', '1,200', '1,5', '1.5', '12 €', 'abc']) {
      expect(countInput(typed)).toBeNaN();
    }
  });
});

describe('decimalText', () => {
  it('writes a stored figure back in the notation decimalInput reads', () => {
    expect(decimalText(0.2, 'fr')).toBe('0,2');
    expect(decimalText(0.2, 'en')).toBe('0.2');
    expect(decimalText(12, 'fr')).toBe('12');
    expect(decimalInput(decimalText(1.65, 'fr'), 'fr')).toBe('1.65');
  });
});
