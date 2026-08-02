// @vitest-environment node
// Nothing here renders: it reads the stylesheet and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../../test/paletteContrast';

/**
 * What the picked backup option is allowed to look like, measured rather than asserted
 * in prose.
 *
 * The two boxes are a radio group now, so one of them is always the answer and it has
 * to look like the answer. The rule it has to keep is the repository's own: the
 * highlight may not rest on hue alone, because a reader who cannot tell --brand from
 * --line still has to see which of the two files the export button is about to write.
 *
 * Three things carry it, and only the first two are measured here:
 *
 *  - The border of the picked box, --brand where the other keeps --line.
 *  - Its thickness, two pixels where the other has one. Drawn as a 1px ring hugging
 *    the 1px border rather than as a wider border, so choosing the other option costs
 *    no reflow.
 *  - The words "what you will get" in the box, which no palette can take away.
 *
 * The middle one is not decoration, and the numbers below are the reason. --brand
 * against --surface never drops under 4.51:1, so the picked border is plainly visible
 * against the card. But --brand against --line, which is the entire difference between
 * the two borders, collapses to 1.03:1 in high-contrast light and 1.56:1 in
 * high-contrast dark: in that palette the two tokens are the same black, and a
 * hue-only highlight does not exist at all, in colour or in greyscale. Thickness is
 * what still says it there. Contrast is a ratio of relative luminances, so every
 * figure here is already the greyscale one.
 */

/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;

describe('la case retenue', () => {
  it('lit bien les douze palettes dans leurs deux apparences', () => {
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--brand', '--line', '--ink-soft']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it('detache sa bordure de la carte qui la porte, partout', () => {
    // Le trait retenu doit d'abord exister a l'oeil: une bordure --brand qui se confond
    // avec --surface ne met rien en avant, quelle que soit son epaisseur.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('a pour pire cas ayu clair a 4.51', () => {
    // Le commentaire du composant cite ce chiffre. Sans cette assertion, seul le
    // plancher de 3 est tenu, et la prose vieillirait sans que rien ne rougisse.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('ayu light');
    expect(Number(pire[1].toFixed(2))).toBe(4.51);
  });

  /**
   * La raison d'etre de l'epaisseur, et elle est mesuree plutot que plaidee.
   *
   * Si la seule teinte suffisait, ce test echouerait: il affirme qu'au moins une
   * palette ne distingue pas --brand de --line. Le jour ou plus aucune ne le fait,
   * l'anneau devient discutable et cette assertion le dira. En attendant, elle
   * empeche quiconque de retirer l'epaisseur en croyant la couleur suffisante.
   */
  it('ne peut pas se contenter de la teinte: une palette confond les deux bordures', () => {
    const parPalette = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--line']!)] as const,
    );
    const pire = parPalette.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('high-contrast light');
    expect(Number(pire[1].toFixed(2))).toBe(1.03);
    // Et ce n'est pas un accident isole d'une seule apparence.
    expect(parPalette.filter(([, r]) => r < NON_TEXT_MIN).map(([n]) => n)).toEqual([
      'high-contrast light',
      'high-contrast dark',
    ]);
  });

  it('laisse la case non retenue lisible plutot que grisee', () => {
    // Son titre passe a --ink-soft et rien d'autre ne bouge: pas d'opacite, qui
    // emporterait le contraste du texte avec elle. La comparaison entre les deux
    // cases est tout l'interet de ces cases, donc l'ecartee doit rester lue.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink-soft']!, p.tokens['--surface']!), p.name).toBeGreaterThan(
        4.5,
      );
    }
  });

  it('a pour pire cas de lisibilite solarized sombre a 4.60', () => {
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink-soft']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('solarized dark');
    expect(Number(pire[1].toFixed(2))).toBe(4.6);
  });

  /**
   * Pourquoi la mise en avant ne passe pas par un fond.
   *
   * Teinter la case retenue en --brand-soft serait le geste evident, et il ne dit rien:
   * dans nord clair ce token *est* --surface, au pixel pres, et nulle part il ne
   * s'en detache de plus de 1.25:1. Un fond ne peut donc porter la decision dans
   * aucune palette. Cette assertion garde la trace de la mesure, pour que le prochain
   * qui aura l'idee la trouve faite plutot qu'a refaire.
   */
  it('ne pourrait pas passer par un fond brand-soft, qui ne se detache nulle part', () => {
    const ecarts = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand-soft']!, p.tokens['--surface']!)] as const,
    );
    expect(Math.max(...ecarts.map(([, r]) => r))).toBeLessThan(NON_TEXT_MIN);
    const pire = ecarts.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('nord light');
    expect(Number(pire[1].toFixed(2))).toBe(1);
  });
});
