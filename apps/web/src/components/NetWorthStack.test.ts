// @vitest-environment node
// Nothing here renders: the claim is arithmetic on the points of a band.
import { describe, expect, it } from 'vitest';
import { stackSpan, type StackBand, type StackPoint } from './NetWorthStack';

const band = (key: string): StackBand => ({ key, label: key, color: 'var(--c-1)' });
const point = (value: number, parts: Record<string, number>): StackPoint => ({
  date: '2026-09-01',
  value,
  incomplete: false,
  parts,
});

/**
 * The axis of the stack frames the lines drawn on it, not the zero the stack rests on.
 * recharts draws the bands into a box jsdom gives no width, so what is pinned here is the
 * stretch handed to the axis as its floor.
 */
describe('stackSpan', () => {
  const ORDER = [band('immobilier'), band('investissement'), band('courant')];

  // The demonstration's shape: a net wealth near 221 k then 242 k under a gross stack
  // near 400 k, of which property is 285 k. The net line is the lowest thing drawn.
  it('starts from the lowest line, and never from zero', () => {
    const span = stackSpan(
      [
        point(221155, { immobilier: 280000, investissement: 80000, courant: 2000 }),
        point(242150, { immobilier: 285000, investissement: 85050, courant: 2500 }),
      ],
      ORDER,
    );
    expect(span).toEqual([221155, 372550]);
  });

  // A gross curve rides the top of the stack, so the bottom band's own edge is the floor.
  it('comes down to the edge of the bottom band when it sits under the total', () => {
    const span = stackSpan(
      [
        point(362000, { immobilier: 280000, investissement: 80000, courant: 2000 }),
        point(372550, { immobilier: 285000, investissement: 85050, courant: 2500 }),
      ],
      ORDER,
    );
    expect(span).toEqual([280000, 372550]);
  });

  // Debts heavier than what is owned: the net line runs below zero and the frame follows.
  it('follows a negative net wealth below zero', () => {
    const span = stackSpan(
      [
        point(-12000, { immobilier: 150000, courant: 3000 }),
        point(-8000, { immobilier: 152000, courant: 4000 }),
      ],
      ORDER,
    );
    expect(span).toEqual([-12000, 156000]);
  });

  // A window where nothing moved: a stretch of no height, which the axis widens around its
  // value through recharts' nice ticks rather than drawing an axis zero pixels tall.
  it('answers a flat range without inventing one', () => {
    const flat = point(1000, { immobilier: 1000 });
    expect(stackSpan([flat, flat], [band('immobilier')])).toEqual([1000, 1000]);
  });

  it('answers zero to zero with no point at all', () => {
    expect(stackSpan([], ORDER)).toEqual([0, 0]);
  });
});
