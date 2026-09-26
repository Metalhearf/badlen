// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/**
 * `--tint-max`, the strongest a cell of the returns calendar is allowed to be.
 *
 * The monthly grid paints each cell in its own polarity, its strength proportional to the
 * month's move, and draws the figure on top of it in `--ink`. A strength written as a
 * number in the component puts thousands of readings under the contrast floor.
 *
 * The number is a bound, not a taste: mixing an accent into `--surface` walks the ground
 * towards the middle of the luminance scale, which is exactly where an ink holds least. So
 * the ceiling belongs to the palette -- the largest share of the accent that still leaves
 * `--ink` 4.5:1 -- and it is never allowed above 50%, a palette that is already legal
 * having nothing to gain from more colour.
 *
 * `--ink-soft` and `--ink-faint` are absent on purpose: they sit at exactly 4.5:1 against
 * `--surface-2`, so they have no room left for a tint of any strength.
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

describe("the returns calendar's tinted cells", () => {
  it('declares --tint-max on all twenty-four palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      expect(ceiling(palette)).toBeGreaterThan(0);
      expect(ceiling(palette)).toBeLessThanOrEqual(FORMER_CEILING);
    }
  });

  it('holds 4.5:1 for --ink on the strongest cell of either polarity', () => {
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

  it('leaves no colour on the table: every ceiling is the largest one that passes', () => {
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

  it('leaves the palettes that were already legal exactly as they were', () => {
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
