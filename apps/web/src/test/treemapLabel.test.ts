// @vitest-environment node
// Nothing here renders: it reads index.css and the component's own source, and does
// arithmetic on them.
import { describe, expect, it } from 'vitest';
import { pickInk } from '../lib/labelInk';
import { CATEGORY_COLOR } from '../lib/assetClasses';
import { contrast, PALETTES, resolveColour } from './paletteContrast';
import { readSource } from './sources';

/**
 * The two lines written inside a block of the Blocs view of `AllocationCard`.
 *
 * The block's hue is not this file's to choose: it is whichever `--c-*` the reader's
 * allocation lands on, and no fixed ink saves a label laid on it, because a palette's
 * hues span too much luminance for one to clear 4.5:1 against all of them — the two ends
 * want opposite inks.
 *
 * The answer until 2026-10-20 was a halo: a stroke of `--ink` painted under every glyph,
 * which gave the label a ground the palette owned and read as an outline. The answer now
 * is to choose, block by block: the ink is whichever of `--ink` and `--paper` contrasts
 * better with the block, and where neither clears the floor the label is given a ground of
 * its own instead.
 *
 * The sweep of the running app cannot see any of this: it composites a target's
 * *ancestors*, and the ground of a `<text>` in an `<svg>` is the `<rect>` beside it.
 */
const TEXT_MIN = 4.5;

const SOURCE = readSource('components/AllocationCard.tsx');

const rgb = (hex: string): [number, number, number] =>
  [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];

/** Every block the app can draw, as the pair of a ground and the palette it belongs to. */
const BLOCKS = PALETTES.flatMap((palette) =>
  Object.values(CATEGORY_COLOR).flatMap((expression) => {
    const hue = resolveColour(palette.tokens, expression);
    // A block wears the hue itself, so its ground is that hue and nothing else.
    return hue ? [{ palette, ground: hue }] : [];
  }),
);

describe('the label written inside a block of a treemap', () => {
  it('reads at 4.5:1 on every block of every palette, veiled where no ink does', () => {
    expect(PALETTES).toHaveLength(24);
    for (const { palette, ground } of BLOCKS) {
      const written = pickInk(
        rgb(ground),
        rgb(palette.tokens['--ink']!),
        rgb(palette.tokens['--paper']!),
      );
      const over = written.veil ? palette.tokens['--surface']! : ground;
      const ink = written.veil
        ? palette.tokens['--ink']!
        : palette.tokens[written.fill.slice(4, -1)]!;
      expect(
        Number(contrast(ink, over).toFixed(2)),
        `${palette.name}: ${written.fill} sur ${over}`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });

  /**
   * And the halo is gone, which is the whole of what the reader complained about.
   *
   * Without this the choice above is measured on a drawing that could still be painting
   * an outline under every glyph, and the measurement would stay green while the label
   * stayed ugly.
   */
  it('is drawn with the chosen ink and with no outline under it', () => {
    const group = /<g\s+clipPath[^>]*?>/s.exec(SOURCE)?.[0] ?? '';
    expect(group).toContain('fill={written.fill}');
    expect(SOURCE).not.toContain('paintOrder');
    expect(SOURCE).not.toContain('HALO_WIDTH');
  });
});
