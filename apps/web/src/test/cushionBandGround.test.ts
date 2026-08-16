// @vitest-environment node
// Nothing here renders: it reads index.css and the component, and does arithmetic on both.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, PALETTES, tintOver } from './paletteContrast';

/**
 * The ground under the cushion dialog's band message, and why it carries no tint.
 *
 * The dialog behind "Modifier mon matelas de sécurité" ends on a block that says which
 * band the slider is in: exposed, serene or ample. It used to be painted at 10% of the
 * band's own colour over `--surface-2`, and it was the only thing the contrast sweep
 * found once it learned to open what a click opens: the label at 3.80:1 and the sentence
 * under it at 3.86:1, on thirteen of the twenty-four palettes.
 *
 * `--tint-max` is the answer everywhere else in the app, and it cannot be the answer here.
 * Two of the three bands write their own accent on the ground that accent tints, and the
 * accents were pushed to their exact floor against `--surface-2` on the night the inks
 * were: a tint of a colour is a step towards the middle of the luminance scale, which is
 * where that colour holds least. The arithmetic below says what is left, and it is 0.2%
 * of colour on the worst palettes, which is no colour at all.
 *
 * So the block is `--surface-2`, flat, and the band's colour is carried by the dot in
 * front of its label, which is what the component's own comment already said the colour
 * was for.
 */
const TEXT_MIN = 4.5;
/** Under this share, a tint is a number in a stylesheet and not a colour on a screen. */
const INVISIBLE = 0.03;

const SOURCE = readFileSync(
  fileURLToPath(new URL('../components/goals/CushionDialog.tsx', import.meta.url)),
  'utf8',
);
const GOALS = readFileSync(fileURLToPath(new URL('../lib/goals.ts', import.meta.url)), 'utf8');

/** The three band colours, straight out of `BAND_COLOR`, not copied here. */
const BANDS = [...GOALS.matchAll(/^\s{2}(\w+): 'var\((--[a-z-]+)\)',$/gm)].map((m) => ({
  band: m[1]!,
  colour: m[2]!,
}));

/** The ink each band writes its label in, as the component picks it. */
const LABEL_INK: Record<string, string> = {
  exposed: '--negative',
  serene: '--positive',
  ample: '--ink',
};

describe('le fond du message de bande du matelas', () => {
  it('lit bien les trois couleurs de bande du composant', () => {
    expect(BANDS.map((b) => b.band)).toEqual(['exposed', 'serene', 'ample']);
    for (const { band } of BANDS) {
      expect(LABEL_INK[band], `l'encre du libelle de ${band}`).toBeDefined();
      // The ink is picked in the component, so the pairing above has to be the one it
      // writes; a class renamed there without a change here would leave this file
      // measuring a colour nobody paints.
      const ink = LABEL_INK[band]!.replace('--', 'text-');
      expect(SOURCE, `${band} ecrit son libelle en ${ink}`).toContain(`'${ink}'`);
    }
  });

  it('ne teinte aucun fond dans cette fenetre', () => {
    // The whole finding was one `color-mix` in a `background`. Refused by name rather
    // than by ratio: a share small enough to clear the floor is a share nobody sees, so
    // there is no legal amount of it to allow.
    expect(SOURCE).not.toContain('color-mix');
    expect(SOURCE).toContain('bg-surface-2 px-3 py-2.5');
  });

  it('tient 4.5:1 pour les deux textes du bloc sur --surface-2', () => {
    for (const palette of PALETTES) {
      const ground = palette.tokens['--surface-2']!;
      for (const { band } of BANDS) {
        for (const token of [LABEL_INK[band]!, '--ink-soft']) {
          const ratio = contrast(palette.tokens[token]!, ground);
          expect(
            Number(ratio.toFixed(2)),
            `${palette.name}: ${token} sur --surface-2 (bande ${band})`,
          ).toBeGreaterThanOrEqual(TEXT_MIN);
        }
      }
    }
  });

  it('enregistre pourquoi aucune teinte ne convient: la plus forte qui passe est invisible', () => {
    // The measurement that decided it, kept so that a future palette move is read against
    // it rather than against a memory. If this ever goes green the other way, the band's
    // tint becomes a question worth reopening; today it is arithmetic.
    const worst = PALETTES.flatMap((palette) =>
      BANDS.map(({ band, colour }) => {
        const ground = palette.tokens['--surface-2']!;
        const inks = [palette.tokens[LABEL_INK[band]!]!, palette.tokens['--ink-soft']!];
        let largest = 0;
        for (let share = 0.001; share <= 0.1; share += 0.001) {
          const tinted = tintOver(palette.tokens[colour]!, share, ground);
          if (!inks.every((ink) => contrast(ink, tinted) >= TEXT_MIN)) break;
          largest = share;
        }
        return { name: `${palette.name} ${band}`, largest };
      }),
    ).sort((a, b) => a.largest - b.largest)[0]!;
    expect(worst.largest, `la plus forte teinte qui passe, sur ${worst.name}`).toBeLessThan(
      INVISIBLE,
    );
  });
});
