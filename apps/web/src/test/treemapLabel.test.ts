// @vitest-environment node
// Nothing here renders: it reads index.css and the component's own source, and does
// arithmetic on them.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES } from './paletteContrast';
import { readSource } from './sources';

/**
 * The two lines written inside a block of a treemap: the Blocs view of `AllocationCard`,
 * and the mosaic of the wealth screen, which draws its families with the same cell.
 *
 * The block's hue is not this file's to choose: it is whichever `--c-*` the reader's
 * allocation lands on, and no ink saves a label laid straight on it: a palette's hues
 * span too much luminance for one ink to clear 4.5:1 against all of them, the two ends
 * wanting opposite inks.
 *
 * So the fix is a ground rather than a colour. `paint-order: stroke` paints the halo first
 * and the glyph over it, so a stroke wider than the stems is a ring of `--ink` around
 * every letter: the label's real background, and one the palette owns.
 *
 * What has to hold is therefore `--paper` on `--ink`, on every palette, and the halo has
 * to be the ground before that number means anything, which is what the second test is
 * for. The sweep of the running app cannot see any of this: it composites a target's
 * *ancestors*, and the ground of a `<text>` in an `<svg>` is the `<rect>` beside it.
 */
const TEXT_MIN = 4.5;

const SOURCE = readSource('components/AllocationCard.tsx');

describe('the label written inside a block of the Blocs view', () => {
  it('holds 4.5:1 between its ink and its halo on all twenty-four palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      const ratio = contrast(palette.tokens['--paper']!, palette.tokens['--ink']!);
      expect(Number(ratio.toFixed(2)), `${palette.name}: --paper sur --ink`).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  /**
   * And the drawing is the pair that was measured.
   *
   * Without this the test above measures two tokens nothing puts together: the pair is
   * only the label's if the label is still painted with it, under a halo still painted
   * first and still wide enough to be the ground. A component that goes back to writing
   * on the hue would leave the measurement green and the reader unable to read.
   */
  it('is drawn with that pair, the halo laid down first', () => {
    const group = /<g\s+clipPath[^>]*?>/s.exec(SOURCE)?.[0] ?? '';
    expect(group).toContain('fill="var(--paper)"');
    expect(group).toContain('stroke="var(--ink)"');
    expect(group).toContain('paintOrder="stroke"');
    expect(group).toContain('strokeWidth={HALO_WIDTH}');
    // At 11px semibold the stems are near 1.3px, so a ring narrower than this stops
    // surrounding them and the hue comes back out from under the glyph.
    expect(/const HALO_WIDTH = (\d+(?:\.\d+)?);/.exec(SOURCE)?.[1]).toBeDefined();
    expect(Number(/const HALO_WIDTH = (\d+(?:\.\d+)?);/.exec(SOURCE)![1])).toBeGreaterThanOrEqual(
      3,
    );
  });

  /**
   * And every treemap of the app is that drawing, not one of its own.
   *
   * The second one arrived with the wealth screen's mosaic. A block drawn by hand there
   * would be a second answer to the question above, measured by nothing, on hues the
   * reader's own holdings pick.
   */
  it('is the cell every treemap of the app draws its blocks with', () => {
    expect(SOURCE).toContain('export function TreeCell');
    expect(readSource('components/accounts/shapes/FamilyMosaic.tsx')).toContain(
      "import { TreeCell } from '../../AllocationCard'",
    );
  });
});
