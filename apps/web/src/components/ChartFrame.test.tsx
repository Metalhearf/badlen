import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AreaChart, Area, ResponsiveContainer } from 'recharts';
import { ChartFrame } from './ChartFrame';

const chart = (
  <AreaChart data={[{ x: 1, value: 10 }]} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
    <Area dataKey="value" />
  </AreaChart>
);

afterEach(cleanup);

/**
 * The element `ChartFrame` returns, obtained from inside a render.
 *
 * Called rather than rendered, because jsdom measures a box of zero: `ResponsiveContainer`
 * draws no child at all here, so there is no `<svg>` in the document to ask about the two
 * props below, and the element it would have been handed is the only place they exist.
 * Called from inside a component and not at the top level, because `ChartFrame` reads a
 * context (`useInGhost`, so a skeleton mounts no chart), and a hook needs a render in
 * progress. The hooks belong to `Capture`; the context it reads is the default, which is
 * what every one of these assertions is about.
 */
function frameOf(props: Parameters<typeof ChartFrame>[0]): ReactElement {
  let out!: ReactElement;
  function Capture() {
    out = ChartFrame(props) as ReactElement;
    return null;
  }
  render(<Capture />);
  return out;
}

/**
 * The twenty-seven charts that go through <ChartFrame> would each otherwise write the box
 * and the container by hand. This holds the two spellings side by side and asserts they
 * render the same thing, so the shared frame stays a rewrite of the source and not a
 * change on the reader's screen.
 */
describe('ChartFrame', () => {
  it('renders what the hand-written box rendered', () => {
    const framed = render(
      <ChartFrame className="h-56" name="Patrimoine net">
        {chart}
      </ChartFrame>,
    );
    const byHand = render(
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%" debounce={100}>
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

  /**
   * The one decision the shared frame adds to what a hand-written box did: a chart is not
   * redrawn while its box is still being dragged or resized. Read off the element, as the
   * two below are, because jsdom measures a box of zero and no `<svg>` is ever drawn here.
   * What it buys is measured in a browser, not here.
   */
  it('makes a chart wait for its box to settle before redrawing', () => {
    const container = (frame: ReactElement) => (frame.props as { children: ReactElement }).children;

    const shown = container(
      frameOf({ className: 'h-52', name: 'Patrimoine net', children: chart }),
    );
    const hidden = container(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));

    expect((shown.props as { debounce?: number }).debounce).toBe(100);
    expect((hidden.props as { debounce?: number }).debounce).toBe(100);
  });

  /**
   * The chart element itself is what carries the answer, since recharts reads `tabIndex`
   * off the chart's props and puts it on the `<svg>` it draws.
   *
   * Read off the element rather than off the markup, and that is not a shortcut: jsdom
   * measures a box of zero, so `ResponsiveContainer` renders no child at all here (see
   * the stub above) and there is no `<svg>` in the document to ask. What the browser then
   * does with the prop is measured in the browser, by `tools/a11y.mjs`.
   */
  it('takes a hidden chart out of the tab order, and only a hidden one', () => {
    const chartOf = (frame: ReactElement) => {
      const box = (frame.props as { children: ReactElement }).children;
      return (box.props as { children: ReactElement }).children;
    };

    const hidden = chartOf(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));
    const shown = chartOf(frameOf({ className: 'h-52', name: 'Patrimoine net', children: chart }));

    expect((hidden.props as { tabIndex?: number }).tabIndex).toBe(-1);
    expect((shown.props as { tabIndex?: number }).tabIndex).toBeUndefined();
  });

  /**
   * The other half of the same rule. recharts puts `aria-label` on the `<svg>` it draws,
   * and that is the whole mechanism by which a chart announces anything; what the browser
   * then makes of it is measured in the browser, by `tools/a11y.mjs`. Here, as above, the
   * prop is read off the element, since jsdom draws no `<svg>` at all.
   *
   * A hidden chart is left untitled on purpose: it is not in the accessibility tree, so a
   * name would be one nobody is ever given.
   */
  it('gives the chart the name it was handed, and no name to a hidden one', () => {
    const chartOf = (frame: ReactElement) => {
      const box = (frame.props as { children: ReactElement }).children;
      return (box.props as { children: ReactElement }).children;
    };

    const shown = chartOf(frameOf({ className: 'h-52', name: 'Patrimoine net', children: chart }));
    const hidden = chartOf(frameOf({ 'aria-hidden': true, className: 'h-52', children: chart }));

    expect((shown.props as { 'aria-label'?: string })['aria-label']).toBe('Patrimoine net');
    expect((hidden.props as { 'aria-label'?: string })['aria-label']).toBeUndefined();
  });
});
