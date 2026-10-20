// @vitest-environment node
// Nothing here renders: it reads index.css and two sources, and does arithmetic on them.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';
import { readSource } from './sources';

/**
 * The band at the top of the wealth screen, and the line each segment writes inside itself.
 *
 * The segment's ground is a chart hue and the line on it is the card's own `--ink`, which
 * is the failure the returns calendar and the investment pyramid both met: a hue is built
 * to be a vivid fill at 3:1, and the best of `--ink` and `--paper` straight on one of these
 * three reaches 2.52:1 over the palettes. So the hue goes under `--tint-max`, and this file
 * says the share of it is small enough on every palette.
 *
 * The share is read out of the module rather than repeated here: a copy of a number has no
 * way of noticing that the original moved.
 */
const TEXT_MIN = 4.5;

const MODULE = readSource('lib/wealthScreen.ts');

/** The three hues the band paints, straight out of `POCKET_HUE`. */
const HUES = [...MODULE.matchAll(/^ {2}\w+: 'var\((--c-[a-z-]+)\)',$/gm)].map((m) => m[1]!);

const SHARE = Number(/const BAND_TINT = (0\.\d+);/.exec(MODULE)?.[1]);

function worstRatio(share: number): number {
  return Math.min(
    ...PALETTES.flatMap((palette) =>
      HUES.map((hue) =>
        contrast(
          palette.tokens['--ink']!,
          tintOver(
            palette.tokens[hue]!,
            (parseInt(palette.tokens['--tint-max']!, 10) / 100) * share,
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
    for (const palette of PALETTES) {
      for (const hue of HUES) {
        const ratio = contrast(
          palette.tokens['--ink']!,
          tintOver(
            palette.tokens[hue]!,
            (parseInt(palette.tokens['--tint-max']!, 10) / 100) * SHARE,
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
    // A band is read at a glance, so the colour is worth as much as the ink allows and no
    // less. Saying so here is what stops the share being lowered on a hunch, and what
    // reddens the next time an ink or a hue moves.
    expect(worstRatio(SHARE + 0.01)).toBeLessThan(TEXT_MIN);
  });
});
