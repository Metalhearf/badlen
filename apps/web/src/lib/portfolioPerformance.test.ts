// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect } from 'vitest';
import { perfPct, perfPctSigned, perfNum2 } from './portfolioPerformance';

describe('perfPct', () => {
  it('returns a dash for null or undefined', () => {
    expect(perfPct(null)).toBe('—');
    expect(perfPct(undefined)).toBe('—');
  });

  it('formats with one decimal and a French comma, no sign', () => {
    expect(perfPct(12.34)).toBe('12,3 %');
    expect(perfPct(0)).toBe('0,0 %');
  });

  it('keeps the minus sign but never adds a plus', () => {
    expect(perfPct(-3.28)).toBe('-3,3 %');
    expect(perfPct(5)).toBe('5,0 %');
  });
});

describe('perfPctSigned', () => {
  it('returns a dash for null or undefined', () => {
    expect(perfPctSigned(null)).toBe('—');
    expect(perfPctSigned(undefined)).toBe('—');
  });

  it('prefixes positive values with a plus', () => {
    expect(perfPctSigned(12.34)).toBe('+12,3 %');
  });

  it('keeps the minus sign for negatives and no sign for zero', () => {
    expect(perfPctSigned(-3.28)).toBe('-3,3 %');
    expect(perfPctSigned(0)).toBe('0,0 %');
  });
});

describe('perfNum2', () => {
  it('returns a dash for null or undefined', () => {
    expect(perfNum2(null)).toBe('—');
    expect(perfNum2(undefined)).toBe('—');
  });

  it('formats with two decimals and a French comma', () => {
    expect(perfNum2(432.1278)).toBe('432,13');
    expect(perfNum2(5)).toBe('5,00');
    expect(perfNum2(-5.5)).toBe('-5,50');
  });
});
