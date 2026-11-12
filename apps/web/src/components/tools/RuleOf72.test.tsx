import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';

installLocalStorage();

const { RuleOf72 } = await import('./RuleOf72');

// A phone's card: the plot is what is left of 320px once the 44px year axis is drawn.
stubElementRect(320, 320);

describe('RuleOf72 on a narrow card', () => {
  it('paints only the rates its axis has room for', () => {
    const { container } = render(<RuleOf72 />);
    const rates = [...container.querySelectorAll('.recharts-cartesian-axis-tick-value')].filter(
      (tick) => /%$/.test(tick.textContent ?? ''),
    );
    expect(rates.length).toBeGreaterThan(0);
    // A rate at the axis' 11px is about 26px wide: more than eight cannot sit side by side.
    expect(rates.length).toBeLessThanOrEqual(8);
  });
});
