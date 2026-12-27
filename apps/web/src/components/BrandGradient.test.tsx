import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BrandGradient } from './BrandGradient';
import { paletteStops } from '../lib/paletteStops';

afterEach(cleanup);

describe('the brand gradient without WebGL2', () => {
  it('leaves an undrawn canvas, says so and throws nothing, so the screen stays as it was', () => {
    // A browser without WebGL2 answers null; jsdom would log "not implemented" instead.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const onDrawn = vi.fn();
    const { container } = render(
      <BrandGradient stops={paletteStops} className="x" onDrawn={onDrawn} />,
    );
    const canvas = container.querySelector('canvas')!;
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(canvas.width).toBe(300);
    expect(canvas.className).toBe('x');
    expect(onDrawn).toHaveBeenCalledWith(false);
  });
});
