// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { drawdownTicks } from './DrawdownCard';

describe('drawdownTicks', () => {
  it('lands on round values below the deepest fall', () => {
    expect(drawdownTicks(-26.1)).toEqual([-30, -20, -10, 0]);
    expect(drawdownTicks(-12)).toEqual([-15, -10, -5, 0]);
    expect(drawdownTicks(-100)).toEqual([-100, -80, -60, -40, -20, 0]);
  });

  it('keeps one step under a book that never fell', () => {
    expect(drawdownTicks(0)).toEqual([-5, 0]);
  });
});
