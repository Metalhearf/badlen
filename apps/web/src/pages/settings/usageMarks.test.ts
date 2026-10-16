// @vitest-environment node
// Nothing here renders: it reads the stylesheet and the source and does arithmetic.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../../test/paletteContrast';
import { readSource } from '../../test/sources';

/**
 * The marks that say which figure reads a profile field.
 *
 * Each field a figure actually reads carries a symbol and no word, and a legend under the
 * card names each symbol once and opens the screen that reads it. Two figures, so two
 * symbols: a disc and a square, in one accent.
 *
 * The shape and not the hue is what tells them apart. A colour per figure was the other
 * shape and the palette has no room for it: `--brand` is the one accent clearing the
 * non-text floor on all twenty-four appearances without carrying a verdict, the
 * asset-class ramp fails that floor, and `--positive`, `--negative` and `--gold` are this
 * app's three bands of a judgement, which a field in a form has not earned. A shape also
 * reads for someone who cannot separate two tints.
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

  it('draws every mark in the one accent that is not a verdict', () => {
    const marks = [...TAB.matchAll(/\bbg-(brand|positive|negative|gold|c-[a-z-]+)\b/g)].map(
      (m) => m[1],
    );
    expect(marks.length).toBeGreaterThanOrEqual(1);
    expect(new Set(marks)).toEqual(new Set(['brand']));
  });

  it('gives each figure its own shape, from one declaration', () => {
    const figures = TAB.slice(TAB.indexOf('const FIGURES = {'), TAB.indexOf('type Figure'));
    const shapes = [...figures.matchAll(/shape: '([^']*)'/g)].map((m) => m[1]);
    expect(shapes).toEqual(['rounded-full', '']);
    // Both the field and the legend take their shape from that map, so a symbol cannot
    // come to mean one thing beside a field and another under the card.
    expect(TAB.match(/FIGURES\[f\]\.shape/g)).toHaveLength(2);
  });

  it('draws them at the size the corners survive', () => {
    // Measured in Chromium at a device ratio of 1, in `--brand` on `--surface`: the ink a
    // square carries that the disc of the same box does not, per corner.
    //   8px   2.96 px2   1 fully opaque pixel
    //  10px   5.73 px2   3 fully opaque pixels
    //  12px   8.36 px2   5 fully opaque pixels
    // One opaque pixel is antialiasing rather than a corner, which is why 8px, the size
    // of every other dot in the app, is not the size of these.
    expect(TAB).toContain("const MARK = 'inline-block h-2.5 w-2.5 bg-brand'");
  });

  it('names the figure in words for whoever is not looking', () => {
    // The word left the field and the symbol took its place, so the accessible name is
    // what carries the meaning now: a mark drawn and unnamed would say nothing at all.
    expect(TAB).toContain('role="img"');
    expect(TAB).toContain('aria-label={name}');
  });

  it('keeps the marks visible on all twenty-four palettes', () => {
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

  it('finds no second accent to spend on the second figure', () => {
    // Every colour token that is neither ink nor a band of a verdict, asked whether it
    // clears the floor everywhere. `--c-liability` is the only one that does, by two
    // hundredths on rose-pine dark, and it is the colour this app paints debts in.
    const candidates = [
      '--c-cash',
      '--c-bonds',
      '--c-equities',
      '--c-crypto',
      '--c-real-estate',
      '--c-livret',
      '--c-other',
      '--c-liability',
      '--c-collectible',
    ];
    const clean = candidates.filter((t) =>
      PALETTES.every((p) => contrast(p.tokens[t]!, p.tokens['--surface']!) >= NON_TEXT_MIN),
    );
    expect(clean).toEqual(['--c-liability']);
    const worst = Math.min(
      ...PALETTES.map((p) => contrast(p.tokens['--c-liability']!, p.tokens['--surface']!)),
    );
    expect(worst).toBeLessThan(3.1);
  });
});
