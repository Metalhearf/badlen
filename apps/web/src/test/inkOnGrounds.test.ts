// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES } from './paletteContrast';

/**
 * The three inks against the three grounds, on the twenty-four palettes.
 *
 * This is the floor a whole app rests on and nothing held it. `--ink`, `--ink-soft` and
 * `--ink-faint` are what every word on every screen is painted in, and `--surface`,
 * `--surface-2` and `--paper` are the only three things they are painted on. Nine pairs
 * per palette, two hundred and sixteen in all, and a sweep of the running app found
 * fifty-five components under 4.5:1 whose cause was here rather than in any component.
 *
 * `--surface-2` is where it went wrong, every time. Against `--surface` and `--paper`
 * only one of the seventy-two pairs missed the floor; against `--surface-2`, thirty of
 * them did: `--ink-faint` on twenty-two palettes (3.27:1 at worst, dracula dark),
 * `--ink-soft` on seven, and `--ink` itself on both solarized appearances. The 3.94:1
 * that started this was solarized dark's own `--ink` on its own `--surface-2`, found by
 * accident while two buttons were being restyled.
 *
 * The correction was the smallest one that reaches the floor: each of those thirty-one
 * values kept its hue and its chroma, and only its OKLCH lightness moved, by the least
 * that gets to 4.5:1. Twenty-five of the thirty-one moved by under 0.04 of lightness.
 * No palette lost its character and none of the other tokens was touched.
 *
 * The floor is 4.5:1 and not 3:1 because these are the ordinary-text inks: `--ink-faint`
 * draws 10px and 12px labels all over this app, and large text has its own tokens in no
 * palette. A token that only ever drew headings could take 3:1; none of these does.
 */
const TEXT_MIN = 4.5;

const INKS = ['--ink', '--ink-soft', '--ink-faint'] as const;
const GROUNDS = ['--surface', '--surface-2', '--paper'] as const;

describe('les encres sur leurs fonds', () => {
  it('lit bien les vingt-quatre palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      for (const token of [...INKS, ...GROUNDS]) {
        expect(palette.tokens[token], `${palette.name} ${token}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('tient 4.5:1 pour les trois encres sur les trois fonds', () => {
    for (const palette of PALETTES) {
      for (const ink of INKS) {
        for (const ground of GROUNDS) {
          const ratio = contrast(palette.tokens[ink]!, palette.tokens[ground]!);
          expect(
            Number(ratio.toFixed(2)),
            `${palette.name}: ${ink} sur ${ground}`,
          ).toBeGreaterThanOrEqual(TEXT_MIN);
        }
      }
    }
  });

  it("n'a plus aucune marge sur --surface-2, qui est le fond qui decide", () => {
    // Le plancher n'est pas confortable, il est atteint: trente et une valeurs ont ete
    // poussees jusqu'a lui et pas au-dela. Le dire ici est ce qui empeche de croire
    // qu'il reste de la place, et la prochaine palette qui vise « a peu pres 4,5 »
    // rougira. C'est aussi ce qui rend le choix de --surface-2 visible: c'est contre lui
    // que les vingt-quatre palettes sont le plus juste, jamais contre --surface.
    const worst = PALETTES.flatMap((palette) =>
      INKS.flatMap((ink) =>
        GROUNDS.map(
          (ground) =>
            [
              `${palette.name} ${ink}/${ground}`,
              contrast(palette.tokens[ink]!, palette.tokens[ground]!),
            ] as const,
        ),
      ),
    ).reduce((low, cur) => (cur[1] < low[1] ? cur : low));

    expect(worst[0]).toContain('--surface-2');
    expect(worst[1]).toBeLessThan(4.55);
  });

  it('tient 4.5:1 pour les trois encres sur --brand-soft, le quatrieme fond', () => {
    // --brand-soft est le surlignage de la ligne choisie, et vingt-huit endroits de `src`
    // ecrivent des mots dessus: la ligne selectionnee du tableau de Monte Carlo, la carte
    // d'un objectif atteint, l'entree active de la navigation. Aucun test ne l'avait
    // jamais mesure, et --ink-faint y manquait le plancher sur trois palettes sombres
    // (4,27:1 au pire, badlen sombre). Ce sont les trois --brand-soft qui ont bouge, de
    // moins de 0,02 de clarte, parce que les encres sont deja au plancher contre
    // --surface-2 et n'ont plus nulle part ou aller.
    for (const palette of PALETTES) {
      expect(palette.tokens['--brand-soft'], `${palette.name} --brand-soft`).toMatch(
        /^#[0-9a-f]{6}$/i,
      );
      for (const ink of INKS) {
        const ratio = contrast(palette.tokens[ink]!, palette.tokens['--brand-soft']!);
        expect(
          Number(ratio.toFixed(2)),
          `${palette.name}: ${ink} sur --brand-soft`,
        ).toBeGreaterThanOrEqual(TEXT_MIN);
      }
    }
  });
});
