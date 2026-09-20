// @vitest-environment node
// Nothing here renders: it reads the sources. The rule it holds is proved on screen by
// `tooltipPrivacy.test.tsx`; this is what stops a new bubble from escaping it.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('no bubble draws its own card', () => {
  const SRC = fileURLToPath(new URL('..', import.meta.url));

  function sources(): [string, string][] {
    const out: [string, string][] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(`${SRC}${dir}`, { withFileTypes: true })) {
        const path = `${dir}${entry.name}`;
        if (entry.isDirectory()) walk(`${path}/`);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          out.push([path, readFileSync(`${SRC}${path}`, 'utf8')]);
        }
      }
    };
    walk('');
    return out;
  }

  it('spends TOOLTIP_CARD in chartKit.tsx and nowhere else', () => {
    // The card is what decides, so a bubble that draws its own is a bubble outside the
    // decision. Six of them did, which is how the fees chart could leak while eleven
    // charts were fine. `lib/chart.ts` declares the class; `chartKit.tsx` is the only
    // file allowed to spend it.
    const spenders = sources()
      .filter(([path]) => path !== 'lib/chart.ts')
      .filter(([, code]) => code.includes('TOOLTIP_CARD'))
      .map(([path]) => path);
    expect(spenders).toEqual(['components/analytics/chartKit.tsx']);
  });

  it('never asks a tooltip formatter to mask its own amount', () => {
    // The repeated call this replaced. A formatter that masks is a formatter whose
    // neighbour may not, and the reader has no way to tell which one they are hovering.
    for (const [path, code] of sources()) {
      for (const line of code.split('\n')) {
        if (/formatter=|eurTooltip\(/.test(line)) expect(line, path).not.toContain('.amount(');
      }
    }
  });
});
