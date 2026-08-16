// @vitest-environment node
// Nothing here renders: it reads two files and does arithmetic on them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';
import { riskBand } from '../lib/profile';

/**
 * The risk tile's headline is text, and this is the floor text has to clear.
 *
 * `riskBand` answers the asset-class ramp, which is right: the score is an exposure
 * computed from an allocation, so a measure gets a ramp and not a traffic light, and the
 * legend under the tile paints those same classes. What went with that decision, and
 * should not have, is the band's name: it was painted in the band's colour, so a
 * `--c-*` hue became the ink of a 20px line of text.
 *
 * Those hues are built for the opposite job. `index.css` says so in as many words —
 * chart hues stay vivid so curves read against any surface — and vivid against a surface
 * is 3:1, the floor a graphical object has to clear, not the 4.5:1 an ordinary line of
 * text does. `.font-display` is weight 600 and `text-xl` is 20px, and WCAG's large-text
 * exemption starts at 24px, or at 18.66px only when the text is bold, which 600 is not
 * under the reading every audit tool applies. So this is ordinary text.
 *
 * Measured across the twenty-four palettes and the four bands:
 *
 * - painted in the ramp, 43 of the 96 combinations sat under 4.5:1, worst `--c-bonds`
 *   in ayu light at 2.08;
 * - painted in `--positive` and `--negative`, as two of the four were before, 22 of 96,
 *   which is why swapping them was measured as a small regression rather than the
 *   category error it was: at the 3:1 floor that report used, the same change reads as
 *   8 to 15.
 *
 * The ink is now `--ink`, the ink of every other headline, which clears the floor in all
 * twenty-four: 5.61 at its worst, in solarized dark. That figure is
 * the whole application's body text and not this tile's, which is why it is measured
 * here rather than chosen here. The ramp kept its place on the bar underneath, and that
 * bar is the one graphical object left in the tile. It carries nothing the text does not:
 * the band's name and the score sit directly above it, so a reader who cannot separate
 * its fill from its track has lost no information, which is the exemption WCAG 1.4.11
 * states for a graphic whose content is available in text. That is why nothing below
 * asks 3:1 of it.
 */

/** WCAG 1.4.3 AA: 20px at weight 600 is ordinary text, not large. */
const TEXT_MIN = 4.5;

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const TILE = read('./InsightsGrid.tsx');

/**
 * The body of the risk tile, so what is measured is what that tile draws.
 *
 * Deliberately narrow: from the `profile:risk` id to the end of that push. If the shape
 * moves out from under it the assertions on what it found go red, rather than the
 * measurements quietly emptying out.
 */
const RISK_SOURCE = /id: 'profile:risk'[\s\S]*?\n {2}\}\);/.exec(TILE)?.[0] ?? '';

const BANDS = [10, 40, 60, 90].map(riskBand);

describe("l'encre de la bande de risque", () => {
  it('mesure bien la tuile qui la dessine', () => {
    expect(RISK_SOURCE, "bloc id: 'profile:risk' introuvable").not.toBe('');
    // Les quatre bandes et le fond contre lequel tout ce fichier mesure.
    expect(BANDS).toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("ne peint aucun libelle avec la couleur d'une bande", () => {
    // `band.color` a sa place sur la barre et nulle part ailleurs dans cette tuile. La
    // regle porte sur `color:`, la propriete du texte, et laisse passer le `color=` que
    // la barre recoit en attribut.
    expect(RISK_SOURCE).toContain('<Bar pct={data.risk.score} color={band.color} />');
    expect(RISK_SOURCE).not.toMatch(/color:\s*band\.color/);
  });

  it('garde le libelle lisible dans les vingt-quatre palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('a pour pire encre solarized sombre a 5.61', () => {
    // 4.86 jusqu'a ce que `--ink` de solarized soit poussee au plancher du texte contre
    // `--surface-2`, ou elle valait 3.94 (voir `test/inkOnGrounds.test.ts`): le meme
    // jeton dessine sur les trois fonds, donc la corriger sur le pire les remonte tous.
    // `--ink` sur `--surface` est le texte courant de toute l'application, donc ce
    // chiffre est celui de la page entiere et pas d'une tuile, et il est ici pour qu'une
    // palette qui l'abaisse rougisse sur la ligne qui le nomme plutot que nulle part.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[0]).toBe('solarized dark');
    expect(Number(pire[1].toFixed(2))).toBe(5.61);
  });

  it('chiffre ce que la rampe donnait comme encre: 43 combinaisons sur 96 sous 4.5', () => {
    // La mesure qui a decide du changement, gardee ici parce qu'elle est la raison du
    // fichier. Elle porte sur les jetons de la rampe, que `riskBand` continue de
    // renvoyer pour la barre: si une palette repeint l'un d'eux, ce nombre bouge et le
    // commentaire ci-dessus cesse d'etre vrai en silence.
    const tokens = BANDS.map((b) => /var\((--[a-z0-9-]+)\)/.exec(b.color)![1]!);
    const ratios = PALETTES.flatMap((p) =>
      tokens.map(
        (t) => [`${p.name} ${t}`, contrast(p.tokens[t]!, p.tokens['--surface']!)] as const,
      ),
    );

    expect(ratios).toHaveLength(96);
    expect(ratios.filter(([, r]) => r < TEXT_MIN)).toHaveLength(43);

    const pire = ratios.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('ayu light --c-bonds');
    expect(Number(pire[1].toFixed(2))).toBe(2.08);
  });
});
