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

  it('has 3.64 and 5.14 for its two worst cases', () => {
    // Le commentaire du composant cite ces deux chiffres. Sans cette assertion, seul le
    // plancher de 3 est tenu, et la prose vieillirait sans que rien ne rougisse.
    const pire = (track: string) =>
      PALETTES.map((p) => [p.name, knobAgainst(p.tokens, track)] as const).reduce((bas, cur) =>
        cur[1] < bas[1] ? cur : bas,
      );

    const arret = pire('--line-strong');
    expect(arret[0]).toBe('solarized light');
    // 3.32 avant que `--ink` de solarized clair ne soit poussee au plancher du texte
    // (voir `test/inkOnGrounds.test.ts`) : l'anneau du rond est peint dans cette
    // encre-la, donc le remonter a remonte ce chiffre avec lui.
    expect(Number(arret[1].toFixed(2))).toBe(3.64);

    const marche = pire('--brand');
    expect(marche[0]).toBe('ayu light');
    // 4.51 avant que `--brand` ne soit poussee au plancher du texte contre ses trois
    // fonds (voir `test/accentsAsInk.test.ts`) : la piste en marche est peinte dedans.
    expect(Number(marche[1].toFixed(2))).toBe(5.14);
  });

  it('needs both of its edges: neither the knob nor its ring is enough alone', () => {
    // La raison d'etre du rond a deux couleurs. Chacune tombe sous le plancher dans une
    // palette, et pas la meme, donc retirer l'une ou l'autre casse l'etat a l'arret.
    const disqueSeul = PALETTES.map((p) =>
      contrast(p.tokens['--surface']!, p.tokens['--line-strong']!),
    );
    const anneauSeul = PALETTES.map((p) =>
      contrast(p.tokens['--ink']!, p.tokens['--line-strong']!),
    );
    expect(Math.min(...disqueSeul)).toBeLessThan(NON_TEXT_MIN);
    expect(Math.min(...anneauSeul)).toBeLessThan(NON_TEXT_MIN);
  });

  it('does not rest the on state on the track colour alone', () => {
    // La piste en marche doit deja se detacher de la carte qui la porte, sinon un
    // interrupteur allume ressemble a un trou dans la carte.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });
});
