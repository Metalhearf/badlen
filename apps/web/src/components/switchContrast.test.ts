// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';

/**
 * What the switch's two states are allowed to look like, measured rather than asserted in
 * prose.
 *
 * The state never rests on hue alone: what carries it besides the hue is the knob's
 * position, and a position is only information if the knob can be seen against the track
 * it sits on. Measured against the stylesheet rather than a table of hex values copied out
 * of it, through `src/test/paletteContrast.ts`, so every measuring test reads the cascade
 * and the WCAG arithmetic once.
 *
 * The knob is a --surface disc inside a --ink ring, and it is two colours because neither
 * survives alone: the disc sinks on some palettes and the ring vanishes on others, and
 * they fail on different ones. The knob is perceivable when *either* edge is, so these
 * assertions take the better of the two.
 */

/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;

/** How well the knob shows against a given track: the better of its fill and its ring. */
function knobAgainst(tokens: Record<string, string>, track: string): number {
  return Math.max(
    contrast(tokens['--surface']!, tokens[track]!),
    contrast(tokens['--ink']!, tokens[track]!),
  );
}

describe("l'interrupteur", () => {
  it('reads the twelve palettes in both of their appearances', () => {
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink', '--line-strong', '--brand']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it('leaves the knob position visible when it is off, everywhere', () => {
    for (const p of PALETTES) {
      expect(knobAgainst(p.tokens, '--line-strong'), p.name).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    }
  });

  it('leaves the knob position visible when it is on, everywhere', () => {
    for (const p of PALETTES) {
      expect(knobAgainst(p.tokens, '--brand'), p.name).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    }
  });

  it('keeps its floor on both tracks, in every palette', () => {
    // Held against the floor and never against today's figure: darkening an ink improves
    // the contrast, and an assertion on the exact ratio would call that a failure.
    const worstOf = (track: string) =>
      PALETTES.map((p) => [p.name, knobAgainst(p.tokens, track)] as const).reduce((lowest, cur) =>
        cur[1] < lowest[1] ? cur : lowest,
      );

    const offState = worstOf('--line-strong');
    expect(offState[1], offState[0]).toBeGreaterThanOrEqual(NON_TEXT_MIN);

    const onState = worstOf('--brand');
    expect(onState[1], onState[0]).toBeGreaterThanOrEqual(NON_TEXT_MIN);
  });

  it('needs both of its edges: neither the knob nor its ring is enough alone', () => {
    // Why the knob carries two colours. Each falls under the floor in some palette, and
    // not the same one, so dropping either breaks the off state.
    const knobOnly = PALETTES.map((p) =>
      contrast(p.tokens['--surface']!, p.tokens['--line-strong']!),
    );
    const ringOnly = PALETTES.map((p) => contrast(p.tokens['--ink']!, p.tokens['--line-strong']!));
    expect(Math.min(...knobOnly)).toBeLessThan(NON_TEXT_MIN);
    expect(Math.min(...ringOnly)).toBeLessThan(NON_TEXT_MIN);
  });

  it('does not rest the on state on the track colour alone', () => {
    // The on track has to stand out from the card carrying it, or a switch that is on
    // reads as a hole in the card.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });
});
