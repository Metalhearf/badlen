// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import {
  contrast,
  cvdDistance,
  oklabDistance,
  PALETTES,
  resolveColour,
  visionPalettes,
} from './paletteContrast';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import { SPEND_HUES } from '../lib/categoryTree';
import { COLOR_VISIONS } from '../theme/skins';

/**
 * The spending hues against everything else a chart can be painted in. The floors are what
 * the search over the 24 palettes found room for: twelve skins of asset hues leave no free
 * stretch of the wheel, so a spending hue sits at least 4.4 from the nearest of them where
 * the validator's floor between neighbours is 6.
 */
const OTHERS = [
  ...Object.values(CATEGORY_COLOR),
  'var(--c-other)',
  'var(--positive)',
  'var(--negative)',
  'var(--brand)',
];

const hue = (tokens: Record<string, string>, expression: string) => {
  const colour = resolveColour(tokens, expression);
  expect(colour, expression).not.toBeNull();
  return colour!;
};

describe('the spending hues', () => {
  it('hold 3:1 on the ground of every palette', () => {
    for (const { name, tokens } of PALETTES)
      for (const spend of SPEND_HUES)
        for (const ground of ['--surface', '--paper'])
          expect(
            contrast(hue(tokens, spend), tokens[ground]!),
            `${name}: ${spend} on ${ground}`,
          ).toBeGreaterThanOrEqual(3);
  });

  it('stay 6 apart from each other and 4.4 from every asset, polarity and accent hue', () => {
    for (const { name, tokens } of PALETTES) {
      const spends = SPEND_HUES.map((s) => hue(tokens, s));
      spends.forEach((x, i) => {
        for (const [j, y] of spends.entries())
          if (j > i)
            expect(
              oklabDistance(x, y) * 100,
              `${name}: ${SPEND_HUES[i]} × ${SPEND_HUES[j]}`,
            ).toBeGreaterThanOrEqual(6);
        for (const other of OTHERS)
          expect(
            oklabDistance(x, hue(tokens, other)) * 100,
            `${name}: ${SPEND_HUES[i]} × ${other}`,
          ).toBeGreaterThanOrEqual(4.4);
      });
    }
  });

  it.each(COLOR_VISIONS.filter((v) => v !== 'theme'))(
    'stay 8 apart for %s, where they borrow the family hues',
    (kind) => {
      for (const { name, tokens } of visionPalettes(kind)) {
        const spends = SPEND_HUES.map((s) => hue(tokens, s));
        spends.forEach((x, i) => {
          for (const y of spends.slice(i + 1))
            expect(cvdDistance(x, y, kind), `${name}: ${SPEND_HUES[i]}`).toBeGreaterThanOrEqual(8);
        });
      }
    },
  );
});
