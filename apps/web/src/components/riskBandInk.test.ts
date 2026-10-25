// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';
import { readSource } from '../test/sources';
import { riskBand } from '../lib/profile';

/**
 * The risk tile's headline is text, so its ink is `--ink`, not the band's `--c-*` hue:
 * those are tuned to 3:1 as graphics, and 20px at weight 600 is ordinary text needing
 * 4.5:1. The ramp stays on the bar, which says nothing the text does not.
 */

/** WCAG 1.4.3 AA: 20px at weight 600 is ordinary text, not large. */
const TEXT_MIN = 4.5;

const TILE = readSource('components/InsightsGrid.tsx');

/** The body of the risk tile, narrowly; if it moves, the assertions on it go red. */
const RISK_SOURCE = /id: 'profile:risk'[\s\S]*?\n {2}\}\);/.exec(TILE)?.[0] ?? '';

const BANDS = [10, 40, 60, 90].map(riskBand);

describe('the ink of the risk band', () => {
  it('measures the tile that actually draws it', () => {
    expect(RISK_SOURCE, "bloc id: 'profile:risk' introuvable").not.toBe('');
    expect(BANDS).toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("paints no label in a band's colour", () => {
    // `color:` is the text property; the bar's `color=` attribute is allowed.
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
    // `--ink` on `--surface` is all running text; held here so a palette lowering it
    // reddens on the line naming it (`test/inkOnGrounds.test.ts` holds `--surface-2`).
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[1], pire[0]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('counts what the ramp gives as ink, and how many combinations fall under 4.5', () => {
    // Why this file exists: repaint a ramp token and this count moves.
    const tokens = BANDS.map((b) => /var\((--[a-z0-9-]+)\)/.exec(b.color)![1]!);
    const ratios = PALETTES.flatMap((p) =>
      tokens.map(
        (t) => [`${p.name} ${t}`, contrast(p.tokens[t]!, p.tokens['--surface']!)] as const,
      ),
    );

    // The product is structural; how many fail moves with the tokens, so only the
    // property is held.
    expect(ratios).toHaveLength(96);
    expect(ratios.filter(([, r]) => r < TEXT_MIN).length).toBeGreaterThan(0);

    const pire = ratios.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeLessThan(TEXT_MIN);
  });
});
