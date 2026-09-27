// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../../test/paletteContrast';

/**
 * What the picked backup option is allowed to look like, measured rather than asserted in
 * prose.
 *
 * One of the two boxes is always the answer and has to look like the answer, and the
 * highlight may not rest on hue alone: a reader who cannot tell --brand from --line still
 * has to see which of the two files the export button is about to write.
 *
 * Four things carry it: the border of the picked box, its thickness (a 1px ring hugging
 * the border rather than a wider border, so changing one's mind costs no reflow), the
 * filled chips beside its two lists, and the words in the box.
 *
 * The thickness is not decoration. --brand against --surface is plainly visible, but
 * --brand against --line -- the entire difference between the two borders -- collapses on
 * the high-contrast palettes, where both tokens are the same black and a hue-only
 * highlight does not exist at all.
 */

/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;
/** WCAG 1.4.3: what a glyph has to clear against whatever is behind it, at this size. */
const TEXT_MIN = 4.5;

describe('the chosen box', () => {
  it('reads the twelve palettes in both of their appearances', () => {
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of [
        '--surface',
        '--surface-2',
        '--brand',
        '--line',
        '--ink-soft',
        '--positive',
        '--negative',
      ]) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it('detaches its border from the card that carries it, everywhere', () => {
    // The picked border has to exist to the eye first: a --brand border that merges into
    // --surface highlights nothing, whatever its thickness.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('clears the text floor too, not only the floor a border owes', () => {
    // `--brand` is pushed to the text floor against its three grounds
    // (`test/accentsAsInk.test.ts`), so this border clears 4.5 and not only the 3 above.
    // Held against the floor and never against the figure of the day: darkening an ink
    // improves the contrast, and an assertion on the exact ratio makes that a failure.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  /**
   * Why the ring has a thickness, measured rather than argued.
   *
   * If the hue were enough on its own this test would fail: it asserts that at least one
   * palette cannot tell --brand from --line. The day none of them does, the ring becomes
   * arguable and this assertion says so. Until then it stops anyone dropping the
   * thickness in the belief that the colour carries it.
   */
  it('cannot rest on the hue alone: one palette collapses the two borders', () => {
    const parPalette = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--line']!)] as const,
    );
    const pire = parPalette.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeLessThan(NON_TEXT_MIN);
    // And it is not one appearance's accident.
    expect(parPalette.filter(([, r]) => r < NON_TEXT_MIN).length).toBeGreaterThanOrEqual(2);
  });

  it('leaves the box not taken legible rather than greyed out', () => {
    // Its title drops to --ink-soft and nothing else moves. No opacity, which would take
    // the text contrast down with it: comparing the two boxes is the whole point of
    // having two, so the one not taken has to stay readable.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink-soft']!, p.tokens['--surface']!), p.name).toBeGreaterThan(
        4.5,
      );
    }
  });

  /**
   * The chips of the picked box, and the two measurements that decide their shape.
   *
   * The sign is filled in --positive or --negative with the glyph knocked out in
   * --surface. Those are the two tokens the app spends on a gain against a loss, and
   * every palette tunes them to hold as text on --surface, which is exactly the ratio a
   * filled chip puts at stake for its ground and for its glyph alike.
   */
  it('fills its chips in a colour that is legible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      for (const token of ['--positive', '--negative']) {
        // One figure carries two requirements: the --surface glyph on the coloured ground
        // (4.5:1, WCAG 1.4.3) and the edge of the chip against the card holding it (3:1,
        // WCAG 1.4.11), the chip having no stroke and cutting straight out of --surface.
        // Clearing the higher of the two bars clears both.
        expect(
          contrast(p.tokens[token]!, p.tokens['--surface']!),
          `${p.name} ${token}`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  /**
   * Whether the hue could ride on the glyph alone, over the chip's usual --surface-2.
   *
   * --positive and --negative are tuned to the text floor against all three grounds,
   * --surface-2 included (`test/accentsAsInk.test.ts`), so the worst of the forty-eight
   * ratios is 4.500 and none is under the bar. The chip stays filled because that is what
   * the component draws, not because a measurement forces it: the choice is a choice, and
   * it belongs to the owner. What this assertion holds is the measurement.
   */
  it('leaves the hue on the one glyph that can carry it', () => {
    const ecarts = PALETTES.flatMap((p) =>
      ['--positive', '--negative'].map(
        (token) =>
          [`${p.name} ${token}`, contrast(p.tokens[token]!, p.tokens['--surface-2']!)] as const,
      ),
    );
    const pire = ecarts.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('nord dark --negative');
    // Three decimals: at two, 4.50 no longer reads apart from a failure.
    expect(Number(pire[1].toFixed(3))).toBe(4.5);
    expect(ecarts.filter(([, r]) => r < TEXT_MIN).map(([n]) => n)).toEqual([]);
  });

  /**
   * The colour stays an addition: the box not taken keeps the grey chip it always had,
   * --ink on --surface-2, so the comparison loses nothing by going uncoloured.
   *
   * That pair is not this chip's own business. `--ink` on `--surface-2` is where every
   * ink of the app sits when it draws on the second ground, and `test/inkOnGrounds.test.ts`
   * is what holds it to the text floor. Here it is a floor to clear rather than a figure
   * to avoid worsening.
   */
  it('keeps the chips of the box not taken above the text floor', () => {
    const sous = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface-2']!)] as const,
    ).filter(([, r]) => r < TEXT_MIN);
    expect(sous.map(([n, r]) => `${n} ${r.toFixed(2)}`)).toEqual([]);
    // The non-text floor is cleared by a wide margin by the same measurement, and saying
    // so keeps it visible that this chip carries both requirements at once.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface-2']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  /**
   * Why the highlight on the box itself does not go through a ground.
   *
   * Tinting the picked box in --brand-soft is the obvious gesture and it says nothing: in
   * nord light that token *is* --surface to the pixel, and nowhere does it detach by more
   * than 1.25:1. So no palette lets a ground carry the decision. This assertion keeps the
   * measurement, so the next person with the idea finds it done rather than to redo.
   */
  it('could not go through a brand-soft ground, which detaches nowhere', () => {
    const ecarts = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand-soft']!, p.tokens['--surface']!)] as const,
    );
    expect(Math.max(...ecarts.map(([, r]) => r))).toBeLessThan(NON_TEXT_MIN);
  });
});
