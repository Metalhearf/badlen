import { describe, it, expect } from 'vitest';
import { formatPct, signClass } from './format';

describe('formatPct', () => {
  it('adds a sign and French decimal comma', () => {
    expect(formatPct(12.5)).toBe('+12,5 %');
    expect(formatPct(-3.24)).toBe('-3,2 %');
    expect(formatPct(0)).toBe('0,0 %');
  });
});

describe('signClass', () => {
  it('maps sign to a semantic class', () => {
    expect(signClass(5)).toBe('text-positive');
    expect(signClass(-5)).toBe('text-negative');
    expect(signClass(0)).toBe('text-ink-soft');
  });
});
