// @vitest-environment node
// Nothing here renders: it reads two files and does arithmetic on them.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';
import { readSource } from '../test/sources';
import { riskBand } from '../lib/profile';

/**
 * The risk tile's headline is text, and this is the floor text has to clear.
 *
 * `riskBand` answers the asset-class ramp, which is right for a measure. What must not go
 * with that decision is the band's *name*: painted in the band's colour, a `--c-*` hue
 * becomes the ink of a 20px line of text, and those hues are built for the opposite job --
 * vivid against a surface is 3:1, the floor a graphical object clears, not the 4.5:1 an
 * ordinary line of text does. At weight 600 and 20px this is ordinary text, WCAG's
 * large-text exemption starting higher.
 *
 * The ink is `--ink`, the ink of every other headline, measured here rather than chosen
 * here. The ramp keeps its place on the bar underneath, which carries nothing the text
 * does not -- the band's name and the score sit directly above it -- so nothing below asks
 * 3:1 of it.
 */

/** WCAG 1.4.3 AA: 20px at weight 600 is ordinary text, not large. */
const TEXT_MIN = 4.5;

const TILE = readSource('components/InsightsGrid.tsx');

/**
 * The body of the risk tile, so what is measured is what that tile draws.
 *
 * Deliberately narrow: from the `profile:risk` id to the end of that push. If the shape
 * moves out from under it the assertions on what it found go red, rather than the
 * measurements quietly emptying out.
 */
const RISK_SOURCE = /id: 'profile:risk'[\s\S]*?\n {2}\}\);/.exec(TILE)?.[0] ?? '';

const BANDS = [10, 40, 60, 90].map(riskBand);

describe('the ink of the risk band', () => {
  it('measures the tile that actually draws it', () => {
    expect(RISK_SOURCE, "bloc id: 'profile:risk' introuvable").not.toBe('');
    // The four bands and the ground everything in this file is measured against.
    expect(BANDS).toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("paints no label in a band's colour", () => {
    // `band.color` belongs on the bar and nowhere else in this tile. The rule is about
    // `color:`, the text property, and lets through the `color=` the bar takes as an
    // attribute.
    expect(RISK_SOURCE).toContain('<Bar pct={data.risk.score} color={band.color} />');
    expect(RISK_SOURCE).not.toMatch(/color:\s*band\.color/);
  });

  it('keeps the label legible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('keeps the text floor on its worst ink', () => {
    // One token draws on all three grounds, so raising it on its worst one raises them
    // all; `test/inkOnGrounds.test.ts` holds the same token against `--surface-2`.
    // `--ink` on `--surface` is the running text of the whole application, so this figure
    // belongs to the page rather than to a tile, and it is here so a palette that lowers
    // it reddens on the line that names it rather than nowhere.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[1], pire[0]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('counts what the ramp gives as ink, and how many combinations fall under 4.5', () => {
    // The measurement this file exists for. It reads the ramp's tokens, which `riskBand`
    // still returns for the bar: repaint one of them in a palette and this count moves,
    // and the paragraph above stops being true without a word.
    const tokens = BANDS.map((b) => /var\((--[a-z0-9-]+)\)/.exec(b.color)![1]!);
    const ratios = PALETTES.flatMap((p) =>
      tokens.map(
        (t) => [`${p.name} ${t}`, contrast(p.tokens[t]!, p.tokens['--surface']!)] as const,
      ),
    );

    // Four tokens over twenty-four appearances: that product is structural and stays
    // asserted. How many of them fail moves with the tokens, so the property is what is
    // held rather than today's tally.
    expect(ratios).toHaveLength(96);
    expect(ratios.filter(([, r]) => r < TEXT_MIN).length).toBeGreaterThan(0);

    const pire = ratios.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeLessThan(TEXT_MIN);
  });
});
