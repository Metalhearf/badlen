// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';
import { readSource } from '../test/sources';

/**
 * Where a chart's hover bubble takes the colour of its words. Recharts' own writes each
 * item in the series' hue, or `#000` on a per-`<Cell>` chart, and `index.css` says the
 * `--c-*` set are fills and strokes, not ink. `--brand`, the polarities and `--ink-faint`
 * happen to clear the floor, which hid the defect on most charts.
 *
 * So no chart may leave the bubble to Recharts' element; that every chart asks for
 * `content` is `badlen/chart-tooltip` in tools/eslint-rules. Here: the owning component,
 * and the arithmetic over the palettes.
 */

/** WCAG 1.4.3: what a figure owes the reader behind it, at this size. */
const TEXT_MIN = 4.5;

const worst = (pair: (t: Record<string, string>) => number) =>
  PALETTES.map((p) => [p.name, pair(p.tokens)] as const).reduce((low, cur) =>
    cur[1] < low[1] ? cur : low,
  );

const GROUND = '--surface';

describe('ChartTooltip, the owner of the drawing', () => {
  // Comments out: they explain where Recharts takes its colour.
  const bare = (file: string) => readSource(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const CODE = bare('components/ChartTooltip.tsx');
  const KIT = bare('components/analytics/chartKit.tsx');

  it('spends the series colour on the dot alone, and on no word', () => {
    const spent = CODE.split('\n').filter((l) => /\bentry\.color\b/.test(l));
    expect(spent).toHaveLength(1);
    expect(spent[0]!.trim()).toMatch(/^color=\{entry\.color/);
  });

  it('borrows the house card and row, with no classes of its own', () => {
    // No classes: the drawing is `TooltipShell` and `Row`, as in every hand-drawn bubble.
    expect(CODE).toMatch(/from '\.\/analytics\/chartKit'/);
    expect(CODE).not.toMatch(/className=/);
  });

  it('lets the row paint the colour as a shape and the ink as words', () => {
    // To the next export: Row's parameter list closes on a first-column `}`.
    const body = /export function Row\(([\s\S]*?)(?:\n\/\*\*|\nexport |$)/.exec(KIT);
    expect(body, 'Row n est plus une fonction declaree dans chartKit.tsx').toBeTruthy();
    const row = body![1]!;
    expect(row).toContain('style={{ background: color }}');
    expect(row).toContain('text-ink-soft');
    expect(row).toContain('text-ink');
    // `color` serves nothing else: only the destructuring and its type remain.
    for (const line of row.split('\n').filter((l) => /\bcolor\b/.test(l))) {
      expect(line.trim(), line.trim()).toMatch(/^(?:color,|color: string;|.*background: color)/);
    }
  });
});

describe('the twenty-four palettes', () => {
  it('hold 4.5:1 on the amount and on the name of the series', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
      expect(contrast(p.tokens['--ink-soft']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('say why #000 was illegible: it fails the floor on appearances of its own', () => {
    // A fixed black cannot be the default on a ground the reader picks.
    const dark = PALETTES.filter((p) => contrast('#000000', p.tokens[GROUND]!) < TEXT_MIN);
    expect(dark.map((p) => p.name).join(', ')).not.toBe('');
    const worstPalette = worst((t) => contrast('#000000', t[GROUND]!));
    expect(worstPalette[1], worstPalette[0]).toBeLessThan(TEXT_MIN);
  });

  it('say why a series colour is not an ink, light appearances included', () => {
    // Two `--c-*` were an amount's ink, the worse failing in the light appearance.
    const under = (token: string) =>
      PALETTES.filter((p) => contrast(p.tokens[token]!, p.tokens[GROUND]!) < TEXT_MIN).length;
    expect(under('--c-cash')).toBeGreaterThan(0);
    expect(under('--c-real-estate')).toBeGreaterThan(0);

    const cash = worst((t) => contrast(t['--c-cash']!, t[GROUND]!));
    expect(cash[1], cash[0]).toBeLessThan(TEXT_MIN);
  });

  it('say why the default was invisible on the other charts', () => {
    // The other four inks clear the floor by design (`skinPreviewContrast.test.ts`), which
    // is why only the charts with no series colour showed the defect.
    for (const token of ['--brand', '--positive', '--negative', '--ink-faint']) {
      const low = worst((t) => contrast(t[token]!, t[GROUND]!));
      expect(low[1], `${token} ${low[0]}`).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });
});
