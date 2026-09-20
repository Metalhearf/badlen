// @vitest-environment node
// Nothing here renders: it reads index.css and the component's own source, and does
// arithmetic on them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES } from './paletteContrast';

/**
 * The two lines written inside a block of the Blocs view of `AllocationCard`.
 *
 * They used to be `--paper` laid straight on the block's own hue. That hue is not this
 * file's to choose -- it is whichever `--c-*` the reader's allocation lands on -- and
 * measured on 2026-09-07 six of badlen light's nine hues and two of tokyo-night dark's
 * left the name under the 4.5:1 floor, the worst at **1,97:1** (`--paper` `#f6f4ef` on
 * `--c-bonds` `#eda100`) and **2,76:1** (`--paper` `#1a1b26` on `--c-other` `#565f89`).
 * The share, painted at 85% opacity, was lower again: 1,78:1 and 2,44:1.
 *
 * No ink saves that drawing. A palette's nine hues span too much luminance for one ink
 * to clear 4.5:1 against all of them -- badlen light's run from 0.14 to 0.48, and the
 * two ends want opposite inks -- which is why the fix is not a new colour but a new
 * ground. `paint-order: stroke` paints the halo first and the glyph over it, so a
 * stroke wider than the stems is a ring of `--ink` around every letter: the label's
 * real background, and one the palette owns rather than the reader's allocation.
 *
 * What has to hold is therefore `--paper` on `--ink`, on every palette. That is this
 * file, and it is deliberately the strictest reading available: the glyph is measured
 * against the halo it sits in, and the halo has to be the ground before the number
 * means anything -- which is what the second test is for. The sweep of the running app
 * cannot see any of this: `tools/contrast.mjs` composites a target's *ancestors*, and
 * the ground of a `<text>` in an `<svg>` is the `<rect>` drawn beside it.
 */
const TEXT_MIN = 4.5;

const SOURCE = readFileSync(
  fileURLToPath(new URL('../components/AllocationCard.tsx', import.meta.url)),
  'utf8',
);

describe('le libelle ecrit dans un bloc de la vue Blocs', () => {
  it('tient 4.5:1 entre son encre et son halo sur les vingt-quatre palettes', () => {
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
  it('est bien dessine avec cette paire, le halo pose en premier', () => {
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
});
