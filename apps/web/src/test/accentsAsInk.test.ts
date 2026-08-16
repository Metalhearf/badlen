// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES } from './paletteContrast';

/**
 * The four accents as ink, on the four grounds, on the twenty-four palettes.
 *
 * `--ink`, `--ink-soft` and `--ink-faint` are held at the text floor by
 * `inkOnGrounds.test.ts`, and they are not the only things this app writes words in.
 * `--brand`, `--positive` and `--negative` are painted as text more often than they are
 * painted as fills: two hundred and twenty class names in `src` say `text-brand`,
 * `text-positive` or `text-negative` against eighty-two that say `bg-`. Every amount that
 * went up, every amount that went down, every link and every count in the sidebar is one
 * of these three, and nothing held them.
 *
 * A sweep of the running app on all twenty-four palettes found them under the floor in
 * thirteen of its twenty-five findings, which is what sent the measure back to the
 * stylesheet: fifty-one of the two hundred and sixteen accent-and-ground pairs missed
 * 4.5:1, the worst at 3.31:1 (dracula dark's `--negative` on its `--surface-2`).
 *
 * Against `--surface` alone almost all of them passed, which is exactly why nobody had
 * seen it: `backupChoiceContrast.test.ts` and `skinPreviewContrast.test.ts` both measured
 * these tokens, and both measured them against `--surface`. `--surface-2` and `--paper`
 * are the other two grounds a word can land on, and thirty-four values missed one of them.
 *
 * The correction is the smallest one that reaches the floor, the same shape as the ink
 * one: each value keeps its hue and its chroma, only its OKLCH lightness moves, by the
 * least that gets to 4.5:1 against the worst of its three grounds. Every move is under
 * 0.08 of lightness. No palette lost its character.
 *
 * The floor is 4.5:1 and not 3:1 for the same reason as the inks: these tokens draw
 * ordinary text, down to 11px pills, and none of them is a heading-only colour.
 *
 * `--gold` and `--brand-soft` joined later, and they are the same story twice over.
 * `--gold` is the fourth accent and it is *only* ever ink: no fill, no chart series, two
 * class names in `src` and both of them `text-gold` (the caps-lock warning under a
 * password field, the middle band of a Monte Carlo success rate). Nothing held it, and
 * thirty-one of its seventy-two ground pairs missed 4.5:1, the worst at 2.38:1. Twelve
 * values moved, and seven of them by more than 0.10 of lightness, which is what a yellow
 * costs on a white ground: `--gold` is the one token here that no palette could keep both
 * bright and legible.
 *
 * `--brand-soft` is the fourth ground. It is the highlight behind a selected row, and
 * twenty-eight places in `src` put words on it, yet only `--surface`, `--surface-2` and
 * `--paper` were ever checked. `--ink-faint` missed the floor on three dark palettes
 * (4.27:1 at worst); those three `--brand-soft` values moved instead of the ink, by under
 * 0.02 of lightness, because the ink is already at its own floor against `--surface-2`
 * and has nowhere left to go.
 *
 * What this does *not* hold: an accent painted as ink on its own tint. The polarity pill
 * of `AssetsTable` (`bg-positive/10 text-positive`) and the score chip of `Advice`
 * (`color-mix(… 12%, transparent)`) each put a colour on twelve percent of itself, and
 * reaching 4.5:1 there needs a much larger move than this one, of up to 0.14 of lightness
 * with a third of the chroma gone. That is a palette repaint, and it is the owner's call
 * rather than this file's.
 */
const TEXT_MIN = 4.5;

const ACCENTS = ['--brand', '--positive', '--negative', '--gold'] as const;
const GROUNDS = ['--surface', '--surface-2', '--paper', '--brand-soft'] as const;

describe('les accents comme encre', () => {
  it('lit bien les vingt-quatre palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      for (const token of [...ACCENTS, ...GROUNDS]) {
        expect(palette.tokens[token], `${palette.name} ${token}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('tient 4.5:1 pour les quatre accents sur les quatre fonds', () => {
    for (const palette of PALETTES) {
      for (const accent of ACCENTS) {
        for (const ground of GROUNDS) {
          const ratio = contrast(palette.tokens[accent]!, palette.tokens[ground]!);
          expect(
            Number(ratio.toFixed(2)),
            `${palette.name}: ${accent} sur ${ground}`,
          ).toBeGreaterThanOrEqual(TEXT_MIN);
        }
      }
    }
  });

  it("n'a plus aucune marge: le plancher est atteint et non confortable", () => {
    // Trente-quatre valeurs d'accent, puis douze de --gold et trois de --brand-soft, ont
    // ete poussees jusqu'a lui et pas au-dela. Le dire ici est ce qui empeche de croire
    // qu'il reste de la place, et la prochaine palette qui viserait « a peu pres 4,5 »
    // rougira.
    const worst = PALETTES.flatMap((palette) =>
      ACCENTS.flatMap((accent) =>
        GROUNDS.map(
          (ground) =>
            [
              `${palette.name} ${accent}/${ground}`,
              contrast(palette.tokens[accent]!, palette.tokens[ground]!),
            ] as const,
        ),
      ),
    ).reduce((low, cur) => (cur[1] < low[1] ? cur : low));

    expect(worst[1]).toBeLessThan(4.55);
  });

  it("garde l'etiquette du bouton principal lisible sur son propre fond", () => {
    // Le bouton primaire est `bg-brand text-paper`, donc l'exigence « --brand contre
    // --paper » ci-dessus est litteralement celle de son libelle. Le passage complet le
    // trouvait a 3.96:1 sur six palettes claires, sur sept routes: c'est le controle le
    // plus repandu de l'application, et le mesurer sous son propre nom est ce qui
    // empeche de defaire la correction en croyant ne toucher qu'un jeton.
    for (const palette of PALETTES) {
      expect(
        contrast(palette.tokens['--brand']!, palette.tokens['--paper']!),
        `${palette.name}: le libelle du bouton primaire`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });
});
