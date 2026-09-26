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
 * `riskBand` answers the asset-class ramp, which is right for a measure. What must not go
 * with that decision is the band's *name*: painted in the band's colour, a `--c-*` hue
 * becomes the ink of a 20px line of text, and those hues are built for the opposite job --
 * vivid against a surface is 3:1, the floor a graphical object clears, not the 4.5:1 an
 * ordinary line of text does. At weight 600 and 20px this is ordinary text, WCAG's
 * large-text exemption starting higher.
 *
 * The ink is `--ink`, the ink of every other headline, measured here rather than chosen
 * here. The ramp keeps its place on the bar underneath, which carries nothing the text
 * does not -- the band's name and the score sit directly above it -- so nothing below asks
 * 3:1 of it.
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

describe('the ink of the risk band', () => {
  it('measures the tile that actually draws it', () => {
    expect(RISK_SOURCE, "bloc id: 'profile:risk' introuvable").not.toBe('');
    // The four bands and the ground everything in this file is measured against.
    expect(BANDS).toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
    for (const p of PALETTES) {
      for (const token of ['--surface', '--ink']) {
        expect(p.tokens[token], `${p.name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
      }
    }
  });

  it("paints no label in a band's colour", () => {
    // `band.color` a sa place sur la barre et nulle part ailleurs dans cette tuile. La
    // regle porte sur `color:`, la propriete du texte, et laisse passer le `color=` que
    // la barre recoit en attribut.
    expect(RISK_SOURCE).toContain('<Bar pct={data.risk.score} color={band.color} />');
    expect(RISK_SOURCE).not.toMatch(/color:\s*band\.color/);
  });

  it('keeps the label legible on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens['--surface']!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('keeps the text floor on its worst ink', () => {
    // 4.86 jusqu'a ce que `--ink` de solarized soit poussee au plancher du texte contre
    // `--surface-2`, ou elle valait 3.94 (voir `test/inkOnGrounds.test.ts`): le meme
    // jeton dessine sur les trois fonds, donc la corriger sur le pire les remonte tous.
    // `--ink` sur `--surface` est le texte courant de toute l'application, donc ce
    // chiffre est celui de la page entiere et pas d'une tuile, et il est ici pour qu'une
    // palette qui l'abaisse rougisse sur la ligne qui le nomme plutot que nulle part.
    const pire = PALETTES.map(
      (p) => [p.name, contrast(p.tokens['--ink']!, p.tokens['--surface']!)] as const,
    ).reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));

    expect(pire[1], pire[0]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('counts what the ramp gives as ink, and how many combinations fall under 4.5', () => {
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

    // Quatre jetons sur vingt-quatre apparences : ce nombre-la est structurel et reste
    // affirme. Combien d'entre eux echouent bouge avec les jetons, donc c'est la
    // propriete qui est tenue, pas le recensement du jour.
    expect(ratios).toHaveLength(96);
    expect(ratios.filter(([, r]) => r < TEXT_MIN).length).toBeGreaterThan(0);

    const pire = ratios.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[1], pire[0]).toBeLessThan(TEXT_MIN);
  });
});
