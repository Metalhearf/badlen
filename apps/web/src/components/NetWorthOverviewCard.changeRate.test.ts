// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { changeRate, type WindowChange } from './NetWorthOverviewCard';

const change = (invested: string, endValue: string): WindowChange => ({
  startValue: invested,
  endValue,
  from: null,
  contributions: '0',
  abs: '0',
  invested,
  pct: 12.5,
});

describe('changeRate', () => {
  it('gives the rate over a real base', () => {
    expect(changeRate(change('220268', '244132'))).toBe(12.5);
  });

  it('withholds it over no base, or a base under a twentieth of the end value', () => {
    expect(changeRate(null)).toBeNull();
    expect(changeRate(change('0', '1000'))).toBeNull();
    expect(changeRate(change('2592', '244132'))).toBeNull();
  });
});
