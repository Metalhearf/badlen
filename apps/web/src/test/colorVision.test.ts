// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import {
  contrast,
  cvdDistance,
  PALETTES,
  resolveColour,
  tintOver,
  visionPalettes,
} from './paletteContrast';
import { readSource } from './sources';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import { COLOR_VISIONS } from '../theme/skins';

/**
 * The colour-vision setting: one set of chart hues per deficiency and appearance, worn over
 * all twelve skins, measured as a reader with that deficiency sees it. The thresholds are the
 * dataviz validator's: ΔE 8 between neighbours, 3:1 against the ground.
 */
const CSS = readSource('index.css');
const DEFICIENCIES = COLOR_VISIONS.filter((v) => v !== 'theme');
const TARGET = 8;

const FAMILIES = Object.keys(CATEGORY_COLOR).filter((key) => key !== 'passif');
const CHART_TOKENS = [...new Set([...CSS.matchAll(/(--c-[a-z-]+):/g)].map((m) => m[1]!))];
/** The share of `--tint-max` the pyramid's selected tier takes under `--ink`. */
const PYRAMID_SHARE = Number(
  /const ACTIVE_SHARE = (0\.\d+);/.exec(readSource('components/advice/InvestmentPyramid.tsx'))![1],
);
/** The demonstration chip: `--c-cash` at a flat share under `--ink`, whatever `--tint-max` says. */
const CHIP_SHARE =
  Number(
    /var\(--c-cash\) (\d+)%, var\(--surface\)/.exec(readSource('components/AppLayout.tsx'))![1],
  ) / 100;

/** The inner ring's three pocket greys, `POCKET_INK` shares of `--ink` over the card. */
const POCKET_INK = /POCKET_INK[^=]*= \{ available: (\d+), invested: (\d+), locked: (\d+) \}/
  .exec(readSource('lib/wealthScreen.ts'))!
  .slice(1)
  .map(Number);
/** Under the target and never the validator's floor: a shade is another ring, not a neighbour. */
const SHADE_MIN = 4;

const hue = (tokens: Record<string, string>, expression: string) => {
  const colour = resolveColour(tokens, expression);
  expect(colour, expression).not.toBeNull();
  return colour!;
};

describe('the colour-vision overrides', () => {
  it('match nothing until a deficiency is chosen', () => {
    const named = new Set([...CSS.matchAll(/\[data-vision='([a-z]+)'\]/g)].map((m) => m[1]));
    expect([...named].sort()).toEqual([...DEFICIENCIES].sort());
    expect(CSS).not.toMatch(/\[data-vision\]/);
  });

  it('declare every chart hue in both appearances, and nothing but chart hues', () => {
    for (const kind of DEFICIENCIES) {
      for (const selector of [
        `[data-vision='${kind}']`,
        `[data-vision='${kind}'][data-theme='dark']`,
      ]) {
        const body = CSS.split(`\n${selector} {`)[1]?.split('}')[0];
        expect(body, selector).toBeDefined();
        const declared = [...body!.matchAll(/(--[a-z-]+):/g)].map((m) => m[1]);
        expect(declared.sort(), selector).toEqual([...CHART_TOKENS].sort());
      }
    }
  });

  it("leave every palette's own colours as they were", () => {
    for (const kind of DEFICIENCIES) {
      visionPalettes(kind).forEach(({ name, tokens }, i) => {
        for (const [token, value] of Object.entries(PALETTES[i]!.tokens))
          if (!token.startsWith('--c-') && !(token === '--positive' && kind !== 'tritan'))
            expect(tokens[token], `${name} ${token}`).toBe(value);
      });
    }
  });

  // The gain moves off green for the two readings that cannot tell it from the loss.
  it.each(['protan', 'deutan'] as const)(
    'keep a gain apart from a loss for %s, on all 24 palettes',
    (kind) => {
      for (const { name, tokens } of visionPalettes(kind)) {
        expect(
          cvdDistance(tokens['--positive']!, tokens['--negative']!, kind),
          `${name}: --positive × --negative`,
        ).toBeGreaterThanOrEqual(TARGET);
        expect(contrast(tokens['--positive']!, tokens['--surface']!), name).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    },
  );

  it.each(DEFICIENCIES)('keep every two families apart for %s on all 24 palettes', (kind) => {
    for (const { name, tokens } of visionPalettes(kind)) {
      const hues = FAMILIES.map((key) => [key, hue(tokens, CATEGORY_COLOR[key]!)] as const);
      const fixed = [
        ['passif', hue(tokens, CATEGORY_COLOR.passif!)],
        ['--negative', tokens['--negative']!],
      ] as const;
      hues.forEach(([a, x], i) => {
        for (const [b, y] of [...hues.slice(i + 1), ...fixed])
          expect(cvdDistance(x, y, kind), `${name}: ${a} × ${b}`).toBeGreaterThanOrEqual(TARGET);
        for (const share of POCKET_INK) {
          const shade = tintOver(tokens['--ink']!, share / 100, tokens['--surface']!);
          expect(
            cvdDistance(x, shade, kind),
            `${name}: ${a} × shade ${share}`,
          ).toBeGreaterThanOrEqual(SHADE_MIN);
        }
      });
    }
  });

  it.each(DEFICIENCIES)('hold 3:1 on the ground and --ink on a tint for %s', (kind) => {
    for (const { name, tokens } of visionPalettes(kind)) {
      const pyramid = (parseInt(tokens['--tint-max']!, 10) / 100) * PYRAMID_SHARE;
      for (const token of CHART_TOKENS) {
        const tint = token === '--c-cash' ? Math.max(pyramid, CHIP_SHARE) : pyramid;
        const colour = hue(tokens, `var(${token})`);
        for (const ground of ['--surface', '--paper'])
          expect(
            contrast(colour, tokens[ground]!),
            `${name}: ${token} on ${ground}`,
          ).toBeGreaterThanOrEqual(3);
        expect(
          contrast(tokens['--ink']!, tintOver(colour, tint, tokens['--surface']!)),
          `${name}: --ink on ${token}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
