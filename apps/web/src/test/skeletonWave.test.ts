// @vitest-environment node
/**
 * The loading skeleton's bar, and the wave that crosses it, on all twenty-four palettes.
 *
 * Neither is text, so 4,5:1 has nothing to say here. What decides whether a skeleton
 * reads as a skeleton, and whether the wave is seen at all, is a plain edge of luminance:
 * around 1,1:1 is where one starts being visible, and that is the floor held below.
 *
 * The point of measuring it is a bound the report on this mechanism established and this
 * test keeps: **a white band cannot brighten a light page**. `--surface-2` is #f0ede4 in
 * badlen and #f4f4f5 in minimal, so white has nowhere to go: white at 16 % gives 1,018 to
 * 1,081 across the light palettes, which is invisible, and raising the share does not
 * help (22 % gives 1,039 to 1,089). The wave therefore darkens in a light appearance and
 * brightens in a dark one, and the geometry is what stays the same: one band, crossing
 * left to right. This test is what stops a future palette, or a future tweak of the two
 * shares, from quietly going back under that floor.
 */
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/** Where an edge of luminance starts being seen. Not a WCAG figure; there is none for this. */
const VISIBLE = 1.1;

/**
 * The grounds a skeleton bar is drawn on: a card, and the page behind the cards. Both,
 * because the skeleton is the whole page and its blocks land on either.
 */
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
     * The direction each appearance is allowed, which is the whole finding above: the
     * crest is darker than the bar in light and lighter in dark. A palette that took the
     * other one would be measuring above the floor and still be invisible on screen,
     * because the ratio does not say which way the edge goes.
     */
    it(`${palette.name}: the wave moves away from the bar in the only direction there is`, () => {
      const bar = tintOver(fill.colour, fill.share, palette.tokens['--surface']!);
      const crest = tintOver(wave.colour, wave.share, bar);
      const brighter = contrast(crest, '#ffffff') < contrast(bar, '#ffffff');
      expect(brighter).toBe(palette.name.endsWith('dark'));
    });
  }
});
