// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, cvdDistance, oklabDistance, PALETTES } from './paletteContrast';

/**
 * The accents as ink, on the four grounds, on the twenty-four palettes.
 *
 * `--ink`, `--ink-soft` and `--ink-faint` are held at the text floor by
 * `inkOnGrounds.test.ts`, and they are not the only things this app writes words in:
 * `--brand`, `--positive` and `--negative` are painted as text far more often than they
 * are painted as fills. Every amount that went up, every amount that went down, every
 * link and every count in the sidebar is one of these three.
 *
 * Against `--surface` alone almost all of them pass, which is why the other two contrast
 * suites never caught it: `--surface-2` and `--paper` are the other grounds a word can
 * land on, and that is where the failures are.
 *
 * `--gold` is the fourth accent and is *only* ever ink, never a fill and never a chart
 * series. `--fee`, the fifth, is the colour of a cost, ink and bar alike. `--brand-soft` is the fourth ground, the highlight behind a selected row. On
 * the palettes where `--ink-faint` misses the floor there, the ground moves rather than
 * the ink, the ink already being at its own floor against `--surface-2`.
 *
 * The floor is 4.5:1 and not 3:1 because these tokens draw ordinary text, down to 11px
 * pills, and none of them is a heading-only colour.
 *
 * What this does *not* hold is an accent painted as ink on its own tint: reaching 4.5:1
 * there needs a much larger move, and that is a palette repaint rather than this file's
 * business.
 */
const TEXT_MIN = 4.5;

const ACCENTS = ['--brand', '--positive', '--negative', '--gold', '--fee'] as const;
const GROUNDS = ['--surface', '--surface-2', '--paper', '--brand-soft'] as const;

describe('the accents as ink', () => {
  it('reads all twenty-four palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      for (const token of [...ACCENTS, ...GROUNDS]) {
        expect(palette.tokens[token], `${palette.name} ${token}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('holds 4.5:1 for the accents on the four grounds', () => {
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

  it('leaves no slack: the floor is reached rather than cleared comfortably', () => {
    // The accent values were pushed to the floor and no further. Saying so here is what
    // stops anyone believing there is room left, and it reddens on the next palette that
    // aims at "about 4.5".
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

  it("keeps the primary button's label legible on its own fill", () => {
    // The primary button is `bg-brand text-paper`, so the "--brand against --paper"
    // requirement above is literally the one its label owes. It is the most widespread
    // control of the application, and measuring it under its own name is what stops the
    // fix being undone by somebody who believes they are moving one token.
    for (const palette of PALETTES) {
      expect(
        contrast(palette.tokens['--brand']!, palette.tokens['--paper']!),
        `${palette.name}: le libelle du bouton primaire`,
      ).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });

  // A fee is a cost and not a loss, so it may never pass for the loss colour, under any vision.
  it('keeps --fee apart from --negative, for every colour vision', () => {
    for (const { name, tokens } of PALETTES) {
      const [fee, loss] = [tokens['--fee']!, tokens['--negative']!];
      expect(100 * oklabDistance(fee, loss), name).toBeGreaterThanOrEqual(8);
      for (const kind of ['protan', 'deutan', 'tritan'] as const)
        expect(cvdDistance(fee, loss, kind), `${name} ${kind}`).toBeGreaterThanOrEqual(6);
    }
  });
});
