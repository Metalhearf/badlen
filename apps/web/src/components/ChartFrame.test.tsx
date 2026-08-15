import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { ChartFrame } from './ChartFrame';

// jsdom has no ResizeObserver, which recharts' ResponsiveContainer constructs on
// mount. It measures a box of zero here either way; what is compared below is the
// markup around the chart, which is the whole point of the component.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;

const chart = (
  <AreaChart data={[{ x: 1, value: 10 }]} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
    <Area dataKey="value" />
  </AreaChart>
);

afterEach(cleanup);

/**
 * The twenty-seven charts that now go through <ChartFrame> used to write the box and
 * the container by hand. This holds the two spellings side by side and asserts they
 * render the same thing, so the deduplication stays a rewrite of the source and not a
 * change on the reader's screen.
 */
describe('ChartFrame', () => {
  it('renders what the hand-written box rendered', () => {
    const framed = render(<ChartFrame className="h-56">{chart}</ChartFrame>);
    const byHand = render(
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          {chart}
        </ResponsiveContainer>
      </div>,
    );
    expect(framed.container.innerHTML).toBe(byHand.container.innerHTML);
  });

  it('passes the rest of the box through, as the aria-hidden ring needs', () => {
    const { container } = render(
      <ChartFrame aria-hidden className="h-full w-full">
        {chart}
      </ChartFrame>,
    );
    const box = container.firstElementChild!;
    expect(box.tagName).toBe('DIV');
    expect(box.getAttribute('aria-hidden')).toBe('true');
    expect(box.className).toBe('h-full w-full');
  });
});
