// @vitest-environment node
// Nothing here renders: it reads index.css and two sources, and does arithmetic on them.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';
import { readSource } from './sources';
import { CATEGORY_COLOR } from '../lib/assetClasses';

/**
 * The two grounds the wealth screen paints a chart hue as, and the words each writes on
 * itself: the band of three pockets at the top, and the tiles of the family mosaic.
 *
 * Both met the failure the returns calendar and the investment pyramid met before them: a
 * hue is built to be a vivid fill at 3:1, and the best of `--ink` and `--paper` straight on
 * one reaches 2.52:1 over the palettes. So both grounds go under `--tint-max`, which each
 * palette declares as the largest share of a hue its ordinary ink still holds on, and this
 * file says the share taken of it is small enough everywhere.
 *
 * The shares are read out of the module rather than repeated here: a copy of a number has
 * no way of noticing that the original moved.
 */
const TEXT_MIN = 4.5;

const MODULE = readSource('lib/wealthScreen.ts');

/** The three hues the band paints, straight out of `POCKET_HUE`. */
const HUES = [...MODULE.matchAll(/^ {2}\w+: 'var\((--c-[a-z-]+)\)',$/gm)].map((m) => m[1]!);

/**
 * The hues a family tile is painted in, straight out of the map the app files by.
 *
 * shortcut: `papier` is a relative colour the stylesheet computes off `--c-real-estate`,
 * which this arithmetic cannot resolve, so it is the one tile measured in the browser
 * instead — 4,90:1 at worst, on ayu light, on 2026-10-20. Resolve `oklch(from …)` here the
 * day a second hue is written that way.
 */
const FAMILY_HUES = Object.values(CATEGORY_COLOR)
  .filter((expression) => expression.startsWith('var('))
  .map((expression) => expression.slice(4, -1));

const share = (name: string) => Number(new RegExp(`const ${name} = (0\\.\\d+);`).exec(MODULE)?.[1]);
const SHARE = share('BAND_TINT');

function worstRatio(hues: string[], tint: number): number {
  return Math.min(
    ...PALETTES.flatMap((palette) =>
      hues.map((hue) =>
        contrast(
          palette.tokens['--ink']!,
          tintOver(
            palette.tokens[hue]!,
            (parseInt(palette.tokens['--tint-max']!, 10) / 100) * tint,
            palette.tokens['--surface']!,
          ),
        ),
      ),
    ),
  );
}

describe("the wealth screen's pocket band", () => {
  it('paints its three segments with that ground, and nothing else', () => {
    expect(HUES).toHaveLength(3);
    expect(new Set(HUES).size).toBe(3);
    expect(SHARE).toBeGreaterThan(0);
    // Without this the arithmetic below measures a ground nothing is painted with.
    expect(readSource('components/accounts/shapes/PocketBand.tsx')).toContain(
      'backgroundColor: pocketGround(pocket.key)',
    );
  });

  it('holds 4.5:1 for --ink on every segment of every palette', () => {
    expect(Number(worstRatio(HUES, SHARE).toFixed(2))).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('spends every hundredth the floor leaves it: one step more fails', () => {
    // A band is read at a glance, so the colour is worth as much as the ink allows and no
    // less. Saying so here is what stops the share being lowered on a hunch, and what
    // reddens the next time an ink or a hue moves.
    expect(worstRatio(HUES, SHARE + 0.01)).toBeLessThan(TEXT_MIN);
  });
});

describe("the wealth screen's family tiles", () => {
  const FAMILY_SHARE = share('FAMILY_TINT');

  it('fills every tile with that ground, and writes the name in the ordinary ink', () => {
    expect(FAMILY_HUES.length).toBeGreaterThanOrEqual(8);
    // Without these the arithmetic below measures a ground nothing is painted with, or an
    // ink no tile is written in.
    const mosaic = readSource('components/accounts/shapes/FamilyMosaic.tsx');
    expect(mosaic).toContain('color: familyGround(segment.key)');
    expect(mosaic).toContain("const LABEL_INK = { fill: 'var(--ink)', veil: false };");
    expect(mosaic).toContain('ink={() => LABEL_INK}');
  });

  /**
   * And the colour of the family is somewhere else, which is the other half of the
   * repair: diluted to a ground the hues stop telling each other apart, so the tile is
   * outlined in the hue itself and the legend's mark is that hue and not the tint.
   */
  it('names the family with the hue itself, on the outline and in the legend', () => {
    expect(readSource('components/accounts/shapes/FamilyMosaic.tsx')).toContain('edge={familyHue}');
    expect(readSource('components/accounts/shapes/families.tsx')).toContain(
      'color: familyHue(group.key)',
    );
    expect(readSource('components/accounts/WealthOverview.tsx')).toContain(
      'backgroundColor: familyHue(group.key)',
    );
    // The block draws what it is handed, so the outline has to reach the rectangle.
    expect(readSource('components/AllocationCard.tsx')).toContain('stroke={edge}');
  });

  /**
   * The whole of what the reader complained about, and the reason a tile is not the hue
   * itself: an ink chosen tile by tile gave some tiles a veil under their label and left
   * the others bare, which read as an accident rather than as a rule. One ground every ink
   * holds on is what removes the choice.
   */
  it('holds 4.5:1 for --ink on every tile of every palette', () => {
    for (const palette of PALETTES) {
      for (const hue of FAMILY_HUES) {
        const ratio = contrast(
          palette.tokens['--ink']!,
          tintOver(
            palette.tokens[hue]!,
            (parseInt(palette.tokens['--tint-max']!, 10) / 100) * FAMILY_SHARE,
            palette.tokens['--surface']!,
          ),
        );
        expect(
          Number(ratio.toFixed(2)),
          `${palette.name}: --ink sur ${hue}`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  it('spends every hundredth the floor leaves it: one step more fails', () => {
    // A mosaic is a tiling, so a family is told apart by its colour and nothing else: the
    // share is as much hue as the ink allows, and lowering it on a hunch costs that.
    expect(worstRatio(FAMILY_HUES, FAMILY_SHARE + 0.01)).toBeLessThan(TEXT_MIN);
  });
});
