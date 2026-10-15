// @vitest-environment node
// Nothing here renders: it reads the sources and the stylesheet, and does arithmetic.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';
import { readSource } from '../test/sources';

/**
 * Where a chart's hover bubble takes the colour of its words, held as a rule rather than as
 * a list of today's charts.
 *
 * Recharts' own bubble writes each item with `color: entry.color`, which is the `stroke`
 * of a line or the `fill` of a bar, and with a literal `#000` when the series declares no
 * colour of its own, as a bar or a pie coloured per `<Cell>` both do. So the amount takes
 * the hue of the thing measured, and no palette is ever consulted. `index.css` states the invariant
 * that breaks: the `--c-*` set are fills and strokes and not ink.
 *
 * `--brand`, the two polarities and `--ink-faint` clear the floor everywhere, and not by
 * luck, which is exactly why the defect was invisible on most of the charts.
 *
 * So the rule is not "repair a colour": it is that no chart may leave the bubble to
 * recharts' element, because that element decides the colour from the series. One
 * component owns the drawing, and it spends the series colour on the dot and gives the
 * words theme ink.
 *
 * That every chart really asks for `content` is `badlen/chart-tooltip` in
 * tools/eslint-rules. It was read off the sources here, every `<Tooltip` found in the text:
 * a JSX comment saying a bare `<Tooltip />` would take its colour from the series, and that
 * `contentStyle=` cannot repair it, turned three cases red for naming them. What is left
 * here is the component that owns the drawing, and the arithmetic over the palettes.
 */

/** WCAG 1.4.3: what a figure owes the reader behind it, at this size. */
const TEXT_MIN = 4.5;

const worst = (pair: (t: Record<string, string>) => number) =>
  PALETTES.map((p) => [p.name, pair(p.tokens)] as const).reduce((low, cur) =>
    cur[1] < low[1] ? cur : low,
  );

const GROUND = '--surface';

describe('ChartTooltip, the owner of the drawing', () => {
  // Comments out of both: this block explains where recharts takes its colour from, and
  // counting that would be counting the prose.
  const bare = (file: string) => readSource(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const CODE = bare('components/ChartTooltip.tsx');
  const KIT = bare('components/analytics/chartKit.tsx');

  it('spends the series colour on the dot alone, and on no word', () => {
    const spent = CODE.split('\n').filter((l) => /\bentry\.color\b/.test(l));
    expect(spent).toHaveLength(1);
    expect(spent[0]!.trim()).toMatch(/^color=\{entry\.color/);
  });

  it('borrows the house card and row, with no classes of its own', () => {
    // Another variant would be one more bubble to keep in step. No classes here: the whole
    // drawing is `TooltipShell` and `Row`, which is what the app already draws by hand in
    // its own bubbles (the allocation blocks, the stacked curve, the dips, the
    // calculators).
    expect(CODE).toMatch(/from '\.\/analytics\/chartKit'/);
    expect(CODE).not.toMatch(/className=/);
  });

  it('lets the row paint the colour as a shape and the ink as words', () => {
    // Up to whatever chartKit.tsx exports next: Row's parameter list closes on a `}` in
    // the first column, so that brace is not the end of the function.
    const body = /export function Row\(([\s\S]*?)(?:\n\/\*\*|\nexport |$)/.exec(KIT);
    expect(body, 'Row n est plus une fonction declaree dans chartKit.tsx').toBeTruthy();
    const row = body![1]!;
    expect(row).toContain('style={{ background: color }}');
    expect(row).toContain('text-ink-soft');
    expect(row).toContain('text-ink');
    // And `color` serves nothing else, neither a word nor a border. What is left is the
    // destructuring line and its type, which paint nothing.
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
    // recharts writes `#000` as soon as a series declares no colour, which is what a bar
    // or a pie coloured per `<Cell>` does. How many appearances that fails on moves with
    // the tokens; what does not move, and what is asserted here, is that a fixed black
    // cannot be a default on a ground the reader picks.
    const sombres = PALETTES.filter((p) => contrast('#000000', p.tokens[GROUND]!) < TEXT_MIN);
    expect(sombres.map((p) => p.name).join(', ')).not.toBe('');
    const pire = worst((t) => contrast('#000000', t[GROUND]!));
    expect(pire[1], pire[0]).toBeLessThan(TEXT_MIN);
  });

  it('say why a series colour is not an ink, light appearances included', () => {
    // `index.css` says it: the `--c-*` set are fills and strokes, not ink. Two of them
    // were the ink of an amount, and the worse of the two fails in the light appearance
    // rather than the dark one, so this is not a dark-mode defect.
    const under = (token: string) =>
      PALETTES.filter((p) => contrast(p.tokens[token]!, p.tokens[GROUND]!) < TEXT_MIN).length;
    expect(under('--c-cash')).toBeGreaterThan(0);
    expect(under('--c-real-estate')).toBeGreaterThan(0);

    const cash = worst((t) => contrast(t['--c-cash']!, t[GROUND]!));
    expect(cash[1], cash[0]).toBeLessThan(TEXT_MIN);
  });

  it('say why the default was invisible on the other charts', () => {
    // The other four inks recharts took clear the floor everywhere, and not by luck:
    // `--brand` is the identity, `--ink-faint` is ink, and the two polarities are held
    // above 4.5:1 against `--surface` by `skinPreviewContrast.test.ts`. Which is why the
    // defect reads on the charts with no series colour and on those alone.
    for (const token of ['--brand', '--positive', '--negative', '--ink-faint']) {
      const low = worst((t) => contrast(t[token]!, t[GROUND]!));
      expect(low[1], `${token} ${low[0]}`).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });
});
