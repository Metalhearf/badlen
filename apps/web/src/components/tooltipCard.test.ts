// @vitest-environment node
// Nothing here renders: it reads the sources. The rule it holds is proved on screen by
// `tooltipPrivacy.test.tsx`; this is what stops a new bubble from escaping it.
import { describe, expect, it } from 'vitest';
import { sources } from '../test/sources';

describe('no bubble draws its own card', () => {
  it('spends TOOLTIP_CARD in chartKit.tsx and nowhere else', () => {
    // The card is what decides, so a bubble that draws its own is a bubble outside the
    // decision. Six of them did, which is how the fees chart could leak while eleven
    // charts were fine. `lib/chart.ts` declares the class; `chartKit.tsx` is the only
    // file allowed to spend it.
    const spenders = sources()
      .filter(({ file }) => file !== 'lib/chart.ts')
      .filter(({ text }) => text.includes('TOOLTIP_CARD'))
      .map(({ file }) => file);
    expect(spenders).toEqual(['components/analytics/chartKit.tsx']);
  });

  it('never asks a tooltip formatter to mask its own amount', () => {
    // The repeated call this replaced. A formatter that masks is a formatter whose
    // neighbour may not, and the reader has no way to tell which one they are hovering.
    for (const { file, text } of sources()) {
      for (const line of text.split('\n')) {
        if (/formatter=|eurTooltip\(/.test(line)) expect(line, file).not.toContain('.amount(');
      }
    }
  });
});
