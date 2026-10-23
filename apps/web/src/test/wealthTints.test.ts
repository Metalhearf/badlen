// @vitest-environment node
// Nothing here renders: it reads index.css and two sources, and does arithmetic on them.
import { describe, expect, it } from 'vitest';
import { contrast, oklabDistance, PALETTES, resolveColour, tintOver } from './paletteContrast';
import { readSource } from './sources';
import { CATEGORY_COLOR } from '../lib/assetClasses';

/**
 * The shades the wealth pockets wear, measured in every palette: steps of `--ink` over the
 * card, which carry no words and have to stay apart from the ground, from their neighbour
 * and from the families drawn over them. The site's panel paints the same shades.
 *
 * The shares are read out of the module rather than repeated here: a copy of a number has
 * no way of noticing that the original moved.
 */
const MODULE = readSource('lib/wealthScreen.ts');

/** Every family hue as one palette paints it, straight out of the map the app files by. */
const familyHues = (tokens: Record<string, string>) =>
  Object.entries(CATEGORY_COLOR).map(([key, expression]) => {
    const hue = resolveColour(tokens, expression);
    expect(hue, key).not.toBeNull();
    return { key, hue: hue! };
  });

describe("the wealth screen's pocket shades", () => {
  /** The `--ink` shares of `POCKET_INK`, nearest to hand first. */
  const INK = /POCKET_INK[^=]*= \{ disponible: (\d+), investi: (\d+), immobilise: (\d+) \}/
    .exec(MODULE)!
    .slice(1)
    .map((share) => Number(share) / 100);
  const shades = (tokens: Record<string, string>) =>
    INK.map((share) => tintOver(tokens['--ink']!, share, tokens['--surface']!));

  it('are three steps of --ink, from the least to the most', () => {
    expect(INK).toHaveLength(3);
    expect([...INK].sort()).toEqual(INK);
    expect(MODULE).toContain(
      'color-mix(in srgb, var(--ink) ${POCKET_INK[pocket]}%, var(--surface))',
    );
    // Without this the site's ring paints shades nothing here measures.
    expect(readSource('../../../tools/demo-series.mjs')).toContain('shade: pocketShade(key)');
  });

  // Floors as measured on 2026-10-23, so a token that moves one of them says so here.
  it('stay apart from the card and from each other in every palette', () => {
    for (const palette of PALETTES) {
      const [first, ...rest] = shades(palette.tokens);
      expect(contrast(first!, palette.tokens['--surface']!), palette.name).toBeGreaterThan(1.5);
      rest.forEach((shade, i) => {
        const before = i === 0 ? first! : rest[i - 1]!;
        expect(oklabDistance(shade, before), palette.name).toBeGreaterThan(0.1);
      });
    }
  });

  it('are never taken for a family in any palette', () => {
    for (const palette of PALETTES) {
      for (const { key, hue } of familyHues(palette.tokens)) {
        for (const shade of shades(palette.tokens)) {
          expect(oklabDistance(shade, hue), `${palette.name}: ${key}`).toBeGreaterThan(0.04);
        }
      }
    }
  });

  // Autre wore `--c-other`, a grey, and so passed for a shade; its own hue has to hold
  // against everything it is drawn beside, the loss colour included.
  it('leave Autre a hue of its own, apart from every other colour it meets', () => {
    for (const palette of PALETTES) {
      const hues = familyHues(palette.tokens);
      const autre = hues.find((it) => it.key === 'autre')!.hue;
      const others = [
        ...hues.filter((it) => it.key !== 'autre'),
        { key: '--negative', hue: palette.tokens['--negative']! },
        ...shades(palette.tokens).map((hue, i) => ({ key: `shade ${i}`, hue })),
      ];
      for (const { key, hue } of others) {
        expect(oklabDistance(autre, hue), `${palette.name}: ${key}`).toBeGreaterThan(0.09);
      }
    }
  });
});
