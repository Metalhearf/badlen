// @vitest-environment node
/**
 * The loading skeleton's bar, and the wave crossing it, on all twenty-four palettes: not
 * text, so the floor is a visible edge of luminance, about 1,1:1.
 *
 * **A white band cannot brighten a light page**: on `--surface-2` (#f0ede4, #f4f4f5) white
 * at 16 % gives 1,018 to 1,081, and 22 % only 1,039 to 1,089. So the wave darkens in a light
 * appearance and brightens in a dark one.
 */
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/** Where an edge of luminance starts being seen. Not a WCAG figure; there is none for this. */
const VISIBLE = 1.1;

/** The grounds a skeleton bar lands on: a card, and the page behind the cards. */
const GROUNDS = ['--surface', '--paper'] as const;

/** `color-mix(in srgb, <colour> <share>%, transparent)` as the pair it composes to. */
function mix(
  declaration: string | undefined,
  tokens: Record<string, string>,
): { colour: string; share: number } {
  const m = /color-mix\(in srgb,\s*(var\((--[a-z0-9-]+)\)|white|black)\s*([\d.]+)%/.exec(
    declaration ?? '',
  );
  if (!m) throw new Error(`not a token this test can read: ${declaration}`);
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
  const colour = m[2] ? tokens[m[2]] : named[m[1]!];
  if (!colour?.startsWith('#')) throw new Error(`${m[1]} does not resolve to a hex value`);
  return { colour, share: Number(m[3]) / 100 };
}

describe('the loading skeleton', () => {
  for (const palette of PALETTES) {
    const fill = mix(palette.tokens['--skeleton-fill'], palette.tokens);
    const wave = mix(palette.tokens['--skeleton-wave'], palette.tokens);

    for (const ground of GROUNDS) {
      const paper = palette.tokens[ground]!;
      const bar = tintOver(fill.colour, fill.share, paper);

      it(`${palette.name}: its bar is seen on ${ground}`, () => {
        expect(contrast(bar, paper)).toBeGreaterThanOrEqual(VISIBLE);
      });

      it(`${palette.name}: the wave is seen crossing a bar on ${ground}`, () => {
        expect(contrast(tintOver(wave.colour, wave.share, bar), bar)).toBeGreaterThanOrEqual(
          VISIBLE,
        );
      });
    }

    /**
     * The direction each appearance is allowed: a ratio above the floor in the wrong
     * direction is still invisible.
     */
    it(`${palette.name}: the wave moves away from the bar in the only direction there is`, () => {
      const bar = tintOver(fill.colour, fill.share, palette.tokens['--surface']!);
      const crest = tintOver(wave.colour, wave.share, bar);
      const brighter = contrast(crest, '#ffffff') < contrast(bar, '#ffffff');
      expect(brighter).toBe(palette.name.endsWith('dark'));
    });
  }
});
