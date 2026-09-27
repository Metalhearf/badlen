// @vitest-environment node
// Nothing here renders: it reads index.css and does arithmetic on it.
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES } from './paletteContrast';

/**
 * The three inks against the three grounds, on the twenty-four palettes.
 *
 * This is the floor a whole app rests on. `--ink`, `--ink-soft` and `--ink-faint` are
 * what every word on every screen is painted in, and `--surface`, `--surface-2` and
 * `--paper` are the only three things they are painted on: nine pairs per palette.
 *
 * `--surface-2` is the ground that decides. Against `--surface` and `--paper` the pairs
 * almost all clear the floor; against `--surface-2` a large share of them do not, which
 * is where a component's contrast failure usually comes from.
 *
 * The floor is 4.5:1 and not 3:1 because these are the ordinary-text inks: `--ink-faint`
 * draws 10px and 12px labels all over this app, and no palette has separate tokens for
 * large text.
 */
const TEXT_MIN = 4.5;

const INKS = ['--ink', '--ink-soft', '--ink-faint'] as const;
const GROUNDS = ['--surface', '--surface-2', '--paper'] as const;

describe('the inks on their grounds', () => {
  it('reads all twenty-four palettes', () => {
    expect(PALETTES).toHaveLength(24);
    for (const palette of PALETTES) {
      for (const token of [...INKS, ...GROUNDS]) {
        expect(palette.tokens[token], `${palette.name} ${token}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('holds 4.5:1 for the three inks on the three grounds', () => {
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

  it('leaves no slack on --surface-2, which is the ground that decides', () => {
    // The floor is not comfortable, it is met: the values were pushed to it and no
    // further. Saying so here is what stops anyone believing there is room left, and it
    // reddens on the next palette aiming at "about 4.5". It also makes the choice of
    // --surface-2 visible: that is the ground the twenty-four palettes are tightest
    // against, never --surface.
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

  it('holds 4.5:1 for the three inks on --brand-soft, the fourth ground', () => {
    // --brand-soft is the highlight of a picked row, and words are written on it all over
    // `src`: the selected row of the Monte Carlo table, the card of a goal that is met,
    // the active entry of the navigation. It is a ground like the other three, so the
    // inks owe it the same floor. When one of them misses it, --brand-soft is what moves:
    // the inks are already at the floor against --surface-2 and have nowhere left to
    // go.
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
