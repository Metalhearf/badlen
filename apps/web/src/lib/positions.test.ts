import { describe, expect, it } from 'vitest';
import { formatQty } from './positions';

describe('formatQty', () => {
  it('writes a coin to the satoshi, as the movements do', () => {
    expect(formatQty('0.00004')).toBe('0,00004');
    expect(formatQty('0.00005')).toBe('0,00005');
    expect(formatQty('0.12345678')).toBe('0,12345678');
  });
});
