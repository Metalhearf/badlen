import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { SegmentedBar } from './SegmentedBar';

afterEach(cleanup);

function bar(pct: number) {
  const { container } = render(<SegmentedBar pct={pct} color="var(--c-cash)" />);
  const rail = container.firstElementChild as HTMLElement;
  return { rail, fill: rail.firstElementChild as HTMLElement | null };
}

describe('SegmentedBar', () => {
  it('draws the rail whatever the share, so two bars can be compared', () => {
    expect(bar(3).rail).toBeTruthy();
    expect(bar(97).rail).toBeTruthy();
  });

  /**
   * The grid is on the rail, not on the fill, and this is the assertion that says so.
   * Both are cut by one mask box, which is what keeps the lit segments sitting exactly
   * on the unlit ones; masking the fill separately would resolve the same percentage
   * steps against a narrower box and slide the two grids apart.
   */
  it('carries the grid on the rail, so the unlit segments are drawn too', () => {
    const { rail, fill } = bar(50);
    expect(rail.style.maskImage).toContain('repeating-linear-gradient');
    expect(rail.style.backgroundColor).toContain('var(--c-cash)');
    expect(fill!.style.maskImage).toBe('');
  });

  /**
   * Both spellings of the mask. Chromium and Safari have shipped the standard property
   * for years, but the `-webkit-` one is what a WebKit build a version or two behind
   * still reads, and the difference between the two is the whole look of this component:
   * without a mask there is no grid at all, only a plain fill over a plain track.
   */
  it('masks the rail under both the standard and the -webkit- property', () => {
    const { rail } = bar(50);
    expect(rail.style.getPropertyValue('-webkit-mask-image')).toContain(
      'repeating-linear-gradient',
    );
  });

  /**
   * The trade this component is built on: the drawn length is quantised to whole
   * segments, the value is not. 12.4 % is 2.48 segments of twenty, and 2.48 segments
   * cannot be counted, so two whole ones are lit and the card writes 12,4 % beside them.
   * Nearest rather than upward, so the length errs in both directions.
   */
  it('lights a whole number of segments rather than drawing a partial one', () => {
    expect(bar(12.4).fill!.style.width).toBe('10%');
    expect(bar(13).fill!.style.width).toBe('15%');
    expect(bar(25).fill!.style.width).toBe('25%');
  });

  it('never lights more segments than the rail holds', () => {
    expect(bar(140).fill!.style.width).toBe('100%');
  });

  /**
   * The floor, and the reason it exists: 0.06 % rounds to no segment at all, and an
   * empty rail under a category the reader can see named above it denies the very thing
   * the bar is there to show. One lit segment is the least that can be counted, and it
   * replaces the six-pixel minimum the striped fill needed. The percentage stays exact;
   * only the drawn length is lifted.
   */
  it('keeps a share too small to round up to a segment visible', () => {
    expect(bar(0.06).fill!.style.width).toBe('5%');
    expect(bar(0.3).fill!.style.width).toBe('5%');
  });

  it('leaves the rail unlit at nothing rather than lighting the floor', () => {
    expect(bar(0).fill).toBeNull();
  });

  /**
   * Square corners, on both boxes. A radius on the rail would clip the first and last
   * segments into crescents, which is nineteen units and two offcuts; a radius on the
   * fill would round the one segment that happens to be last.
   */
  it('rounds neither the rail nor the fill, so no segment is clipped into a crescent', () => {
    const { rail, fill } = bar(50);
    expect(rail.className).not.toContain('rounded');
    expect(fill!.className).not.toContain('rounded');
  });

  /**
   * The flat colour under the gradient. A browser that cannot parse the relative-colour
   * stop drops `background-image` alone, and what is left has to be the category's own
   * colour rather than nothing at all.
   */
  it('falls back to the flat colour when the gradient cannot be parsed', () => {
    const { fill } = bar(50);
    expect(fill!.style.backgroundColor).toContain('var(--c-cash)');
    expect(fill!.style.backgroundImage).toContain('var(--c-cash)');
  });
});
