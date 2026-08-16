// @vitest-environment node
// Nothing here renders: it reads source files and does arithmetic on them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTES } from './paletteContrast';

/**
 * Two colour tokens are allowed to hold one value. Two colour tokens drawn in one view,
 * meaning two things, are not.
 *
 * The census, measured over the twenty-four palette-and-appearance combinations: nine
 * pairs of semantic tokens collapse somewhere, and the widest is `--positive` with
 * `--c-equities` in nine of the twenty-four, then `--gold` with `--c-bonds` in seven.
 * That looks alarming and mostly is not. `--gold` and `--c-bonds` are never drawn in the same
 * view anywhere in the application, so nothing about that pair is visible to anybody. It
 * is the reason this file measures views and not palettes: a palette repaint would have
 * spent an owner's arbitration on eleven pairs to fix the two or three that a component
 * had put next to each other.
 *
 * `--positive` next to `--c-equities` is the pair worth the trouble, and it is real: the
 * risk tile's band and the cushion tile's verdict sit in adjacent tiles of one grid and
 * come out the same green in half the palettes. Both are bars though, each under its own
 * label and its own number, on two different scales — nobody reads them as one legend.
 * What was worth fixing, and is fixed, is the two flow diagrams below, where the shapes
 * really are one legend and really did say the same thing twice.
 *
 * The rule this file holds: within one such diagram, no two colours the component names
 * may resolve to one value in any palette the product ships, and no named colour may be
 * one the rotation underneath can also hand out.
 *
 * The colours are read out of the components rather than listed here. A copy has no way
 * to stay in step with what it copied, and a test measuring colours a component stopped
 * drawing with passes while the screen regresses.
 */

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

const ASSET_CLASSES = read('../lib/assetClasses.ts');
const BUDGET_PAGE = read('../pages/Budget.tsx');
const SIMULATOR = read('../components/tools/BudgetSankey.tsx');

/** `var(--x)` and bare `'#rrggbb'` alike: `PALETTE` holds three of the latter. */
const COLOURS = /'(var\(--[a-z0-9-]+\)|#[0-9a-f]{6})'/gi;

/** The shared rotation, in the order `lib/assetClasses` declares it. */
const PALETTE = [
  ...(/const PALETTE = \[([\s\S]*?)\];/.exec(ASSET_CLASSES)?.[1] ?? '').matchAll(COLOURS),
].map((m) => m[1]!);

/** `KIND_COLOR` on the Budget page: the three nodes that flow names. */
const BUDGET_NAMED = [
  ...(/const KIND_COLOR: Record<[\s\S]*?\{([\s\S]*?)\};/.exec(BUDGET_PAGE)?.[1] ?? '').matchAll(
    COLOURS,
  ),
].map((m) => m[1]!);

/** `COL_*` in the simulator: the four nodes that one names. */
const SIM_NAMED = [...SIMULATOR.matchAll(/^const COL_[A-Z]+ = '(var\(--[a-z0-9-]+\))';$/gm)].map(
  (m) => m[1]!,
);

/** What a token, or a literal, resolves to in one palette. */
const resolve = (tokens: Record<string, string>, colour: string) => {
  const token = /var\((--[a-z0-9-]+)\)/.exec(colour)?.[1];
  return (token ? tokens[token]! : colour).toLowerCase();
};

/** Every pair of the given colours that comes out equal, palette by palette. */
function collisions(colours: string[]): string[] {
  const out: string[] = [];
  for (const p of PALETTES) {
    for (let i = 0; i < colours.length; i++) {
      for (let j = i + 1; j < colours.length; j++) {
        if (resolve(p.tokens, colours[i]!) === resolve(p.tokens, colours[j]!))
          out.push(`${p.name}: ${colours[i]} == ${colours[j]}`);
      }
    }
  }
  return out;
}

describe('les couleurs nommees des diagrammes de flux', () => {
  it('sont bien lues dans les composants qui les dessinent', () => {
    // Sans ces quatre-la, un composant refondu ferait passer ce fichier a vide.
    expect(PALETTE, 'const PALETTE dans lib/assetClasses.ts').toHaveLength(10);
    expect(BUDGET_NAMED, 'const KIND_COLOR dans pages/Budget.tsx').toHaveLength(3);
    expect(SIM_NAMED, 'les const COL_* dans BudgetSankey.tsx').toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
  });

  it('ne se confondent jamais entre elles, page Budget', () => {
    // Trois etaient deux: `available` valait `--c-equities` et `budget` valait `--brand`,
    // egaux dans badlen et gruvbox sombre; et `--brand` vaut `--c-cash` dans quatre
    // palettes, ce qui reunissait au contraire `budget` et `income`.
    expect(collisions(BUDGET_NAMED)).toEqual([]);
  });

  it('ne se confondent jamais entre elles, simulateur de budget', () => {
    // Deux des quatre etaient litteralement le meme jeton, `--brand`, dans les
    // vingt-quatre palettes: le tronc et le reste disponible.
    expect(collisions(SIM_NAMED)).toEqual([]);
  });

  it('restent hors de la rotation qui colore les depenses', () => {
    // La ou ce fichier gagne le plus. `available` etait `PALETTE[0]`, donc le noeud
    // « Disponible » portait la couleur de la premiere categorie de depense dans les
    // vingt-quatre palettes, et sur le compte de demonstration « Disponible » et
    // « Logement » sortaient du meme vert. Cote simulateur, `COL_INVEST` etait
    // `PALETTE[3]` et l'offset `+2` de la rotation le lui rendait au deuxieme groupe.
    for (const [nom, nommees, restant] of [
      ['page Budget', BUDGET_NAMED, 7],
      ['simulateur', SIM_NAMED, 6],
    ] as const) {
      const rotation = PALETTE.filter((c) => !nommees.includes(c));
      expect(collisions([...nommees, ...rotation]), nom).toEqual([]);
      // Ce que le retrait coute, chiffre plutot que passe sous silence: la rotation
      // perd une teinte par couleur nommee, donc sept ici et six la ou quatre noeuds
      // portent un nom. La premiere repetition tombe au huitieme et au septieme poste,
      // et chacun de ces noeuds porte son libelle a cote de lui.
      expect(rotation.length, nom).toBe(restant);
    }
  });

  it('chiffre le recouvrement des jetons, qui lui ne bouge pas', () => {
    // Le recensement que ce fichier existe pour relativiser. Il porte sur les treize
    // jetons semantiques et il est pinne pour qu'une palette repeinte le fasse bouger
    // ici, la ou la prose en tete de fichier le cite.
    const SEMANTIQUES = [
      '--brand',
      '--positive',
      '--negative',
      '--gold',
      '--c-cash',
      '--c-bonds',
      '--c-equities',
      '--c-crypto',
      '--c-real-estate',
      '--c-livret',
      '--c-other',
      '--c-liability',
      '--c-collectible',
    ];
    const paires = new Map<string, number>();
    for (const p of PALETTES) {
      for (let i = 0; i < SEMANTIQUES.length; i++) {
        for (let j = i + 1; j < SEMANTIQUES.length; j++) {
          const [a, b] = [SEMANTIQUES[i]!, SEMANTIQUES[j]!];
          if (p.tokens[a]!.toLowerCase() === p.tokens[b]!.toLowerCase())
            paires.set(`${a} == ${b}`, (paires.get(`${a} == ${b}`) ?? 0) + 1);
        }
      }
    }

    // Le recensement a maigri le jour ou `--brand`, `--positive` et `--negative` ont ete
    // poussees au plancher du texte contre leurs trois fonds
    // (`test/accentsAsInk.test.ts`): onze paires sont devenues neuf, `--positive` avec
    // `--c-equities` est passee de douze palettes a neuf, et les deux paires ou
    // `--negative` valait une couleur de classe (`--c-liability`, `--c-livret`) ont
    // disparu. Aucune nouvelle collision n'est apparue, ce que les tests ci-dessus
    // verifient palette par palette.
    //
    // Puis `--gold` a rejoint les accents au meme plancher, et sa paire avec `--c-bonds`
    // est tombee de douze palettes a sept: ce sont les douze valeurs claires qui ont
    // bouge, la ou un jaune ne peut pas rester vif et lisible a la fois. Le recouvrement
    // n'a jamais ete visible nulle part, c'est le contraste qui l'a defait.
    expect(paires.size).toBe(9);
    expect(paires.get('--positive == --c-equities')).toBe(9);
    expect(paires.get('--gold == --c-bonds')).toBe(7);
    expect(paires.get('--brand == --positive')).toBe(4);
  });
});
