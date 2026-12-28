// @vitest-environment node
// Nothing here renders: the claim is arithmetic on the points of a band.
import { describe, expect, it } from 'vitest';
import { stackFloor, stackSpan, type StackBand, type StackPoint } from './NetWorthStack';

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

  /**
   * The legend's filter takes the total's curve off the drawing, and the frame has to stop
   * reaching for it: the two bands a reader picked out of the demonstration are worth 19 k
   * under a net worth of 242 k, so framing on the curve drew them as a rule along the foot
   * of the plot. Which is the filter answering a request to see those two bands with a
   * picture of neither.
   */
  it('leaves the total out of the frame when the total is not drawn', () => {
    const points = [
      point(242150, { livret: 18000, crypto: 1000 }),
      point(243000, { livret: 18500, crypto: 1200 }),
    ];
    const chosen = [band('livret'), band('crypto')];
    // The ceiling is the top of the two bands, 19 700, and not the 243 000 of a curve
    // that is not on the drawing. The floor is the lowest edge either way, as always.
    expect(stackSpan(points, chosen, false)).toEqual([18000, 19700]);
    expect(stackSpan(points, chosen)).toEqual([18000, 243000]);
  });
});

// Source: audit finding "Stacked view clips its bottom band". Net 221 155 over a stack
// whose bottom band is property at 280 000: framing on the lowest line drew property thinner
// than the investments above it.
describe('stackFloor', () => {
  it('rests the stack on zero when every line is positive', () => {
    const span = stackSpan(
      [point(221155, { immobilier: 280000, investissement: 80000, courant: 2000 })],
      [band('immobilier'), band('investissement'), band('courant')],
    );
    expect(stackFloor(span)).toBe(0);
  });

  it('goes down to a total below zero', () => {
    expect(stackFloor([-12000, 156000])).toBe(-12000);
  });
});
