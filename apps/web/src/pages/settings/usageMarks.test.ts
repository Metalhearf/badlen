// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../../test/paletteContrast';
import { readSource } from '../../test/sources';

/**
 * The colour of the marks that say which figure reads a profile field.
 *
 * The questionnaire says every field is optional and never said what any of them fed, so
 * each field a figure actually reads now carries a mark, and a legend under the card
 * names the figures. Two of them, the safety cushion and the debt ratio, which is why the
 * word beside the dot carries the meaning and the dot only catches the eye.
 *
 * A colour per figure was the other shape and the palette has no room for it. `--brand`
 * is the one accent that clears the non-text floor on all twenty-four appearances without
 * carrying a verdict; the asset-class ramp fails that floor, and `--positive`,
 * `--negative` and `--gold` are this app's three bands of a judgement, which a field in a
 * form has not earned.
 */

/** WCAG 1.4.11: a graphical object carrying meaning, against the ground behind it. */
const NON_TEXT_MIN = 3;
/** WCAG 1.4.3: the legend is 12px running text. */
const TEXT_MIN = 4.5;

const TAB = readSource('pages/settings/ProfileTab.tsx');

describe('the usage marks on the profile questionnaire', () => {
  it('reads the twelve palettes in both of their appearances', () => {
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--brand', '--ink', '--ink-soft']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it('draws every dot in the one accent that is not a verdict', () => {
    const dots = [...TAB.matchAll(/rounded-full bg-([a-z-]+)/g)].map((m) => m[1]);
    expect(dots.length).toBeGreaterThanOrEqual(2);
    expect(new Set(dots)).toEqual(new Set(['brand']));
  });

  it('names the figure in words beside each dot', () => {
    // The dot is decoration over a word, which is what keeps the mark readable for
    // someone who cannot tell two hues apart. A dot drawn alone would not be.
    expect(TAB).toContain(
      '<span className="inline-block h-2 w-2 rounded-full bg-brand" />\n      {label}',
    );
  });

  it('keeps the dot visible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('keeps the legend legible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      for (const ink of ['--ink', '--ink-soft']) {
        expect(
          contrast(p.tokens[ink]!, p.tokens['--surface']!),
          `${p.name} ${ink}`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  it('measures what a colour per figure would have cost', () => {
    // The reason this file settles for one accent, as a number rather than as the
    // paragraph above. Repaint the ramp and this count moves, and the claim with it.
    const ramp = ['--c-cash', '--c-bonds', '--c-equities', '--c-crypto', '--c-real-estate'];
    const ratios = PALETTES.flatMap((p) =>
      ramp.map((t) => [`${p.name} ${t}`, contrast(p.tokens[t]!, p.tokens['--surface']!)] as const),
    );
    expect(ratios).toHaveLength(120);
    expect(ratios.filter(([, r]) => r < NON_TEXT_MIN).length).toBeGreaterThan(0);
  });
});
