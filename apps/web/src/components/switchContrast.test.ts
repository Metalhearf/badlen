// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';

/**
 * What the switch's two states are allowed to look like, measured rather than asserted
 * in prose.
 *
 * The rule the switch has to keep is that its state never rests on hue alone. What
 * carries it besides the hue is the knob's position, 3px from one end of the track or
 * 3px from the other, and a position is only information if the knob can be seen
 * against the track it sits on. So that is the thing to measure, in every palette and
 * both appearances, and against the stylesheet rather than against a table of hex
 * values copied out of it: a copy has no way to stay in step. Reading it is
 * `src/test/paletteContrast.ts`, shared with the other measuring tests, so the cascade
 * and the WCAG arithmetic are read once and every one of them measures the same thing.
 *
 * The knob is a --surface disc inside a --ink ring, and it is two colours for exactly
 * this reason. Neither survives alone: a --surface disc on the resting --line-strong
 * track sinks to 1.38:1 in ayu light, and an --ink ring vanishes outright at 1.00:1 in
 * high-contrast light, where --ink and --line-strong are the same black. They fail in
 * different palettes, which is what makes the pair hold everywhere. The knob is
 * perceivable when *either* edge is, so the better of the two is what these assertions
 * take.
 *
 * Contrast is a ratio of relative luminances and nothing else, so these numbers are
 * already the greyscale answer: they do not change when the hue is taken away.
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
  it('lit bien les douze palettes dans leurs deux apparences', () => {
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink', '--line-strong', '--brand']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("laisse voir la position du rond a l'arret, partout", () => {
    for (const p of PALETTES) {
      expect(knobAgainst(p.tokens, '--line-strong'), p.name).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    }
  });

  it('laisse voir la position du rond en marche, partout', () => {
    for (const p of PALETTES) {
      expect(knobAgainst(p.tokens, '--brand'), p.name).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    }
  });

  it('a pour pires cas solarized clair a 3.64 et ayu clair a 5.14', () => {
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

  it('a besoin de ses deux bords: ni le disque ni son anneau ne suffit seul', () => {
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

  it('ne fait pas reposer la marche sur la seule teinte de la piste', () => {
    // La piste en marche doit deja se detacher de la carte qui la porte, sinon un
    // interrupteur allume ressemble a un trou dans la carte.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });
});
