// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../../test/paletteContrast';

/**
 * What the picked backup option may look like, measured. The highlight may not rest on hue
 * alone: border, a 1px ring hugging it (no reflow on a change of mind), filled chips, and
 * words. The ring's thickness matters: on the high-contrast palettes --brand and --line
 * are the same black.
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
    // A border merging into --surface highlights nothing, whatever its thickness.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('clears the text floor too, not only the floor a border owes', () => {
    // `--brand` sits at the text floor on its grounds (`test/accentsAsInk.test.ts`). Held
    // against the floor, never today's ratio, which a darker ink would "fail".
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  /**
   * Why the ring has a thickness: at least one palette cannot tell --brand from --line. The
   * day none collapses, the ring becomes arguable, and this says so.
   */
  it('cannot rest on the hue alone: one palette collapses the two borders', () => {
    const parPalette = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--line']!)] as const,
    );
    const pire = parPalette.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeLessThan(NON_TEXT_MIN);
    expect(parPalette.filter(([, r]) => r < NON_TEXT_MIN).length).toBeGreaterThanOrEqual(2);
  });

  it('leaves the box not taken legible rather than greyed out', () => {
    // Only the title drops to --ink-soft; no opacity, so the box not taken stays readable.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink-soft']!, p.tokens['--surface']!), p.name).toBeGreaterThan(
        4.5,
      );
    }
  });

  /**
   * The chips of the picked box: filled in --positive or --negative with the glyph in
   * --surface, the two tokens every palette tunes as text on --surface.
   */
  it('fills its chips in a colour that is legible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      for (const token of ['--positive', '--negative']) {
        // One figure, two floors: the glyph on the fill (4.5:1, WCAG 1.4.3) and the
        // strokeless chip's edge against the card (3:1, WCAG 1.4.11).
        expect(
          contrast(p.tokens[token]!, p.tokens['--surface']!),
          `${p.name} ${token}`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  /**
   * Whether the hue could ride on the glyph alone over --surface-2: the worst of the
   * forty-eight ratios is 4.500 (`test/accentsAsInk.test.ts`). The chip stays filled by
   * choice, not by necessity; this holds the measurement.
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
    // Three decimals: at two, 4.50 does not read apart from a failure.
    expect(Number(pire[1].toFixed(3))).toBe(4.5);
    expect(ecarts.filter(([, r]) => r < TEXT_MIN).map(([n]) => n)).toEqual([]);
  });

  /**
   * The box not taken keeps its grey chip, --ink on --surface-2, held to the text floor
   * here and by `test/inkOnGrounds.test.ts`.
   */
  it('keeps the chips of the box not taken above the text floor', () => {
    const below = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface-2']!)] as const,
    ).filter(([, r]) => r < TEXT_MIN);
    expect(below.map(([n, r]) => `${n} ${r.toFixed(2)}`)).toEqual([]);
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface-2']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  /**
   * Why the highlight is not a --brand-soft ground: it is --surface to the pixel in nord
   * light and detaches nowhere by more than 1.25:1. Kept so the idea is not redone.
   */
  it('could not go through a brand-soft ground, which detaches nowhere', () => {
    const ecarts = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand-soft']!, p.tokens['--surface']!)] as const,
    );
    expect(Math.max(...ecarts.map(([, r]) => r))).toBeLessThan(NON_TEXT_MIN);
  });
});
