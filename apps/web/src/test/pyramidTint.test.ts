// @vitest-environment node
// Nothing here renders: it reads index.css and the component, and does arithmetic on both.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/**
 * The investment pyramid's tiers, and the ink written on top of them.
 *
 * Each tier of `/apprendre` is a polygon filled with its asset class's chart hue and
 * carries its own name in `--ink`. The strength was a flat `55%` when a tier is selected
 * and `15%` when it is not, and on the twenty-four palettes that put the selected tier's
 * label at 2.04:1: the same failure as the returns calendar, in the same shape, with a
 * different family of tokens underneath.
 *
 * It takes the same answer, `--tint-max`, with one difference that matters. That token is
 * calibrated on `--positive` and `--negative`, and the nine `--c-*` hues are more vivid
 * than the accents are: on rose-pine dark `--ink` holds 36% of the worst pyramid hue
 * where `--tint-max` says 48%. So the component asks for a share *of* the ceiling rather
 * than the ceiling itself, and this file is what says the share is small enough, on every
 * palette and on every hue the pyramid actually paints.
 *
 * The shares are read out of the component rather than repeated here: a copy of a number
 * has no way of noticing that the original moved.
 */
const TEXT_MIN = 4.5;

const SOURCE = readFileSync(
  fileURLToPath(new URL('../components/advice/InvestmentPyramid.tsx', import.meta.url)),
  'utf8',
);

/** The share of `--tint-max` the component asks for, in each of the two states. */
function share(name: 'ACTIVE_SHARE' | 'RESTING_SHARE'): number {
  const match = SOURCE.match(new RegExp(`const ${name} = (0\\.\\d+);`));
  expect(match, `${name} dans InvestmentPyramid.tsx`).not.toBeNull();
  return Number(match![1]);
}

/** The six hues the pyramid fills its tiers with, straight out of the component's map. */
const HUES = [...SOURCE.matchAll(/^\s{2}\w+: 'var\((--c-[a-z-]+)\)',$/gm)].map((m) => m[1]!);

function ceiling(palette: (typeof PALETTES)[number]): number {
  const raw = palette.tokens['--tint-max'];
  expect(raw, `${palette.name} --tint-max`).toMatch(/^\d+%$/);
  return parseInt(raw!, 10) / 100;
}

describe('les etages teintes de la pyramide', () => {
  it('lit bien les six teintes du composant et ses deux forces', () => {
    expect(HUES).toHaveLength(6);
    expect(new Set(HUES).size).toBe(6);
    expect(share('ACTIVE_SHARE')).toBeGreaterThan(share('RESTING_SHARE'));
    expect(share('ACTIVE_SHARE')).toBeLessThanOrEqual(1);
  });

  it('tient 4.5:1 pour --ink sur chaque etage, selectionne ou non', () => {
    for (const palette of PALETTES) {
      for (const hue of HUES) {
        for (const state of ['ACTIVE_SHARE', 'RESTING_SHARE'] as const) {
          const ratio = contrast(
            palette.tokens['--ink']!,
            tintOver(
              palette.tokens[hue]!,
              ceiling(palette) * share(state),
              palette.tokens['--surface']!,
            ),
          );
          expect(
            Number(ratio.toFixed(2)),
            `${palette.name}: --ink sur ${hue} a ${state}`,
          ).toBeGreaterThanOrEqual(TEXT_MIN);
        }
      }
    }
  });

  it("ne laisse pas de marge inutile: c'est rose-pine sombre qui decide de la force", () => {
    // La part est le plus grand nombre qui passe partout, et la palette qui la fixe est
    // celle dont l'encre a le moins de place au-dessus d'une teinte vive. Le dire ici est
    // ce qui empeche de baisser la pyramide plus qu'il ne faut, et ce qui fera rougir la
    // prochaine palette dont une teinte serait plus claire que ses voisines.
    const worst = PALETTES.flatMap((palette) =>
      HUES.map(
        (hue) =>
          [
            palette.name,
            contrast(
              palette.tokens['--ink']!,
              tintOver(
                palette.tokens[hue]!,
                ceiling(palette) * share('ACTIVE_SHARE'),
                palette.tokens['--surface']!,
              ),
            ),
          ] as const,
      ),
    ).reduce((low, cur) => (cur[1] < low[1] ? cur : low));

    expect(worst[0]).toBe('rose-pine dark');
    expect(worst[1]).toBeLessThan(4.8);
  });
});
