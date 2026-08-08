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

  it('gives the fill the share as its width, to the decimal', () => {
    expect(bar(12.4).fill!.style.width).toBe('12.4%');
  });

  it('never lets the fill run past the rail', () => {
    expect(bar(140).fill!.style.width).toBe('100%');
  });

  /**
   * The floor, and the reason it exists: 0.06 % of a 400px rail is a quarter of a pixel,
   * and a quarter of a pixel under a dash mask is an empty rail for a category that is
   * really there. The percentage stays exact; only the drawn length is lifted.
   */
  it('keeps a share too small to draw visible', () => {
    const { fill } = bar(0.06);
    expect(fill!.style.width).toBe('0.06%');
    expect(fill!.style.minWidth).toBe('6px');
  });

  it('leaves the rail empty at nothing rather than drawing the floor', () => {
    expect(bar(0).fill).toBeNull();
  });

  /**
   * Both spellings of the mask. Chromium and Safari have shipped the standard property
   * for years, but the `-webkit-` one is what a WebKit build a version or two behind
   * still reads, and the difference between the two is the whole look of this component:
   * without a mask the bar is a plain fill and nothing says it was meant to be striped.
   */
  it('masks the fill under both the standard and the -webkit- property', () => {
    const { fill } = bar(50);
    expect(fill!.style.maskImage).toContain('repeating-linear-gradient');
    expect(fill!.style.getPropertyValue('-webkit-mask-image')).toContain(
      'repeating-linear-gradient',
    );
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
