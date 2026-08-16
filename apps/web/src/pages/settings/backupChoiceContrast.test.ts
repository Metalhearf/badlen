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
 * Four things carry it, and the words are the only one not measured here:
 *
 *  - The border of the picked box, --brand where the other keeps --line.
 *  - Its thickness, two pixels where the other has one. Drawn as a 1px ring hugging
 *    the 1px border rather than as a wider border, so choosing the other option costs
 *    no reflow.
 *  - The chips beside its two lists, filled --positive for `+` and --negative for `-`
 *    where the other box keeps --surface-2. A colour, therefore a channel some readers
 *    do not have, which is why the glyph inside it is not allowed to move: take the
 *    fill away and `+` and `-` still say present and absent. What is measured below is
 *    that the fill is legible where it is spent, in every palette.
 *  - The words "what you will get" in the box, which no palette can take away.
 *
 * The middle one is not decoration, and the numbers below are the reason. --brand
 * against --surface never drops under 5.14:1, so the picked border is plainly visible
 * against the card. But --brand against --line, which is the entire difference between
 * the two borders, collapses to 1.03:1 in high-contrast light and 1.56:1 in
 * high-contrast dark: in that palette the two tokens are the same black, and a
 * hue-only highlight does not exist at all, in colour or in greyscale. Thickness is
 * what still says it there. Contrast is a ratio of relative luminances, so every
 * figure here is already the greyscale one.
 */

/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;
/** WCAG 1.4.3: what a glyph has to clear against whatever is behind it, at this size. */
const TEXT_MIN = 4.5;

describe('la case retenue', () => {
  it('lit bien les douze palettes dans leurs deux apparences', () => {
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

  it('detache sa bordure de la carte qui la porte, partout', () => {
    // Le trait retenu doit d'abord exister a l'oeil: une bordure --brand qui se confond
    // avec --surface ne met rien en avant, quelle que soit son epaisseur.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--brand']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('a pour pire cas ayu clair a 5.14', () => {
    // Le commentaire du composant cite ce chiffre. Sans cette assertion, seul le
    // plancher de 3 est tenu, et la prose vieillirait sans que rien ne rougisse.
    // 4.51 avant que `--brand` ne soit poussee au plancher du texte contre ses trois
    // fonds (voir `test/accentsAsInk.test.ts`).
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--brand']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('ayu light');
    expect(Number(pire[1].toFixed(2))).toBe(5.14);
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

  it('a pour pire cas de lisibilite ayu clair a 5.14', () => {
    // Solarized sombre a 4.60 jusqu'a ce que les sept `--ink-soft` sous le plancher
    // contre `--surface-2` soient corrigees (voir `test/inkOnGrounds.test.ts`), la
    // sienne comprise: le pire cas a change de palette avec elles.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink-soft']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('ayu light');
    expect(Number(pire[1].toFixed(2))).toBe(5.14);
  });

  /**
   * Les puces de la case retenue, et les deux mesures qui decident de leur forme.
   *
   * Le signe est rempli en --positive ou --negative, glyphe evide en --surface. Ces deux
   * jetons sont ceux que l'app depense sur un gain contre une perte, et chaque palette
   * les regle pour tenir en texte sur --surface: c'est donc exactement le rapport que la
   * puce pleine met en jeu, pour le fond comme pour le glyphe, et il se mesure ici plutot
   * que de se supposer.
   */
  it('remplit ses puces d une couleur lisible dans les vingt-quatre palettes', () => {
    for (const p of PALETTES) {
      for (const token of ['--positive', '--negative']) {
        // Le meme chiffre porte deux exigences a la fois: le glyphe --surface sur le
        // fond colore (4.5:1, WCAG 1.4.3) et le bord de la puce contre la carte qui la
        // porte (3:1, WCAG 1.4.11), puisque la puce n'a pas de trait et se decoupe sur
        // --surface. La plus haute des deux barres suffit.
        expect(
          contrast(p.tokens[token]!, p.tokens['--surface']!),
          `${p.name} ${token}`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });

  it('a pour pire cas de puce nord sombre a 4.95', () => {
    // C'etait catppuccin clair a 4.50 tant que les deux jetons n'etaient regles que
    // contre `--surface`. Ils le sont maintenant contre les trois fonds
    // (`test/accentsAsInk.test.ts`), et la palette la plus juste a change avec eux.
    const pire = PALETTES.flatMap((p) =>
      ['--positive', '--negative'].map(
        (token) =>
          [`${p.name} ${token}`, contrast(p.tokens[token]!, p.tokens['--surface']!)] as const,
      ),
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('nord dark --negative');
    expect(Number(pire[1].toFixed(2))).toBe(4.95);
  });

  /**
   * Pourquoi la puce etait pleine, et ce que la mesure en dit maintenant.
   *
   * Le geste evident etait de garder --surface-2 et de teinter le seul glyphe, ce que le
   * proprietaire a demande a minima. Il ne tenait pas: ce rapport tombait a 3.31:1 dans
   * dracula sombre, sous les 4.5:1 qu'un glyphe de cette taille reclame, et six palettes
   * restaient sous la barre. C'est ce chiffre-la qui a decide du remplissage.
   *
   * Il a cesse d'etre vrai. --positive et --negative sont desormais reglees au plancher
   * du texte contre les trois fonds, --surface-2 compris (`test/accentsAsInk.test.ts`),
   * donc le pire des quarante-huit rapports vaut 4.500 et plus aucun n'est sous la
   * barre. La puce reste pleine parce que c'est ce que le composant dessine, pas parce
   * qu'une mesure l'y oblige: le choix est redevenu un choix, et il appartient au
   * proprietaire. Ce que cette assertion tient maintenant, c'est le fait nouveau.
   */
  it('laisse desormais la teinte du seul glyphe possible, ce qui n etait pas le cas', () => {
    const ecarts = PALETTES.flatMap((p) =>
      ['--positive', '--negative'].map(
        (token) =>
          [`${p.name} ${token}`, contrast(p.tokens[token]!, p.tokens['--surface-2']!)] as const,
      ),
    );
    const pire = ecarts.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('nord dark --negative');
    // Trois decimales: a deux, 4.50 ne se distingue plus d'un echec.
    expect(Number(pire[1].toFixed(3))).toBe(4.5);
    expect(ecarts.filter(([, r]) => r < TEXT_MIN).map(([n]) => n)).toEqual([]);
  });

  /**
   * Et la couleur reste une addition: la case ecartee garde exactement la puce grise
   * qu'elle avait, --ink sur --surface-2, donc la comparaison ne perd rien a ne pas
   * etre coloriee.
   *
   * Ce que la mesure avait trouve au passage, et qui etait anterieur a la couleur:
   * cette puce grise ne tenait pas 4.5:1 partout. Solarized sombre etait a 3.94 et
   * solarized clair a 4.14, les deux seules sous la barre, et c'etait vrai des deux
   * cases depuis que la puce existe. Ce fichier a longtemps fige ces deux chiffres pour
   * qu'on ne les aggrave pas, ce qui etait la bonne chose a faire tant que personne
   * n'avait mesure d'ou ils venaient: pas de cette puce, mais de `--ink` sur
   * `--surface-2`, une paire que trente autres accompagnaient sous le plancher. Elles
   * sont corrigees et tenues par `test/inkOnGrounds.test.ts`; ce qui etait un chiffre a
   * ne pas aggraver est devenu un plancher a tenir, et l'assertion le dit ainsi.
   */
  it('laisse les puces de la case ecartee au-dessus du plancher du texte', () => {
    const sous = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface-2']!)] as const,
    ).filter(([, r]) => r < TEXT_MIN);
    expect(sous.map(([n, r]) => `${n} ${r.toFixed(2)}`)).toEqual([]);
    // Le plancher du non-texte est tenu de tres loin par la meme mesure, et le dire
    // garde visible que cette puce porte les deux exigences a la fois.
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface-2']!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  /**
   * Pourquoi la mise en avant de la case elle-meme ne passe pas par un fond.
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
