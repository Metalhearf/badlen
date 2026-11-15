import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import i18n from '../../i18n';
import { SimTooltip } from './WealthSim';

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

describe('the simulator tooltip on a real loss', () => {
  it('totals the net value the headline shows, its interest negative', () => {
    // 100 000 plus 120 000 paid in, worth 183 970 net in today's euros, shown to the hundred.
    const point = { year: 20, initial: 100000, contributions: 120000, interest: 0, net: 183970 };
    const { container } = render(<SimTooltip active payload={[{ payload: point }]} label={20} />);
    const text = (container.textContent ?? '').replace(/\s/g, ' ');

    expect(text).toContain('184 000');
    expect(text).not.toContain('220 000');
    expect(text).toMatch(/-36 000/);
  });
});
