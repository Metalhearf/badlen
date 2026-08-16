// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/**
 * `--tint-max`, the strongest a cell of the returns calendar is allowed to be.
 *
 * The monthly grid of `/performance` paints each cell in its own polarity, its strength
 * proportional to the month's move, and it draws the figure on top of it in `--ink`. The
 * strength used to be a number written in the component, a flat 50% of the accent for the
 * biggest move of the dataset, and on the twenty-four palettes that put the month's label
 * at 1.31:1 and its figure at 2.28:1. It was 2 745 of the 3 026 readings a sweep of the
 * running app still had under the floor: one component, one number.
 *
 * The number is a bound, not a taste. Mixing an accent into `--surface` walks the ground
 * towards the middle of the luminance scale, and the middle is exactly where an ink holds
 * least, whichever appearance it is. So the ceiling belongs to the palette: `--tint-max`
 * is per palette the largest share of the accent that still leaves `--ink` 4.5:1, and it
 * is never allowed above the 50% it used to be, because a palette that was already legal
 * has nothing to gain from more colour. Ten of the twenty-four keep that 50% and are
 * drawn today exactly as they were; solarized, whose ink has the least room of all, comes
 * down to 13%.
 *
 * `--ink-soft` and `--ink-faint` are absent on purpose. They are already at exactly 4.5:1
 * against `--surface-2` since the inks were pushed to their floor, so they have no room
 * left for a tint of any strength: `--ink-faint` would cap this at 3%, which is no tint
 * at all. The calendar's month label was the one place in the app that put `--ink-faint`
 * on a tinted ground, and it is `--ink` now.
 */
const TEXT_MIN = 4.5;
/** What the component drew before the ceiling became a token. */
const FORMER_CEILING = 50;

const ACCENTS = ['--positive', '--negative'] as const;

function ceiling(palette: (typeof PALETTES)[number]): number {
  const raw = palette.tokens['--tint-max'];
  expect(raw, `${palette.name} --tint-max`).toMatch(/^\d+%$/);
  return parseInt(raw!, 10);
}

/** The ratio `--ink` gets on a cell of this palette painted at `share` of `accent`. */
function inkOnCell(
  palette: (typeof PALETTES)[number],
  accent: (typeof ACCENTS)[number],
  share: number,
): number {
  return contrast(
    palette.tokens['--ink']!,
    tintOver(palette.tokens[accent]!, share, palette.tokens['--surface']!),
  );
}

describe('les cases teintees du calendrier de rendements', () => {
  it('declare --tint-max sur les vingt-quatre palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      expect(ceiling(palette)).toBeGreaterThan(0);
      expect(ceiling(palette)).toBeLessThanOrEqual(FORMER_CEILING);
    }
  });

  it('tient 4.5:1 pour --ink sur la case la plus forte des deux polarites', () => {
    for (const palette of PALETTES) {
      for (const accent of ACCENTS) {
        const ratio = inkOnCell(palette, accent, ceiling(palette) / 100);
        expect(
          Number(ratio.toFixed(2)),
          `${palette.name}: --ink sur ${accent} a ${ceiling(palette)}%`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  it('ne laisse pas de couleur sur la table: chaque plafond est le plus grand qui passe', () => {
    // Un plafond en dessous du maximum coûte de la teinte pour rien, et la teinte est ce
    // que ce composant raconte. Donc chaque palette est soit à 50 %, la valeur d'avant
    // qu'on ne dépasse pas, soit exactement au point où un pour cent de plus tomberait
    // sous le seuil. C'est aussi ce qui empêche d'arrondir un plafond « à peu près ».
    for (const palette of PALETTES) {
      const cap = ceiling(palette);
      if (cap === FORMER_CEILING) continue;
      const oneMore = Math.min(
        ...ACCENTS.map((accent) => inkOnCell(palette, accent, (cap + 1) / 100)),
      );
      expect(oneMore, `${palette.name}: ${cap + 1}% passerait encore`).toBeLessThan(TEXT_MIN);
    }
  });

  it('laisse dix palettes exactement comme elles etaient', () => {
    // Le nombre est ici pour que la prochaine correction d'accent, qui déplace ces
    // plafonds sans le vouloir, dise combien de palettes elle repeint.
    const untouched = PALETTES.filter((p) => ceiling(p) === FORMER_CEILING);
    expect(untouched.map((p) => p.name)).toEqual([
      'badlen light',
      'badlen dark',
      'minimal light',
      'minimal dark',
      'dracula light',
      'nord light',
      'github light',
      'github dark',
      'high-contrast light',
      'high-contrast dark',
    ]);
  });
});
