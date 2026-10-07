// @vitest-environment node
// Nothing here renders: it reads source files and does arithmetic on them.
import { describe, expect, it } from 'vitest';
import { PALETTES } from './paletteContrast';
import { readSource } from './sources';

/**
 * Two colour tokens are allowed to hold one value. Two colour tokens drawn in one view,
 * meaning two things, are not.
 *
 * Several pairs of semantic tokens collapse on some palette, and most of them are never
 * drawn in the same view anywhere in the application, so nothing about them is visible to
 * anybody. That is why this file measures views and not palettes: a palette repaint would
 * spend a maintainer's arbitration on every pair to fix the two or three a component put next
 * to each other.
 *
 * The rule it holds: within one flow diagram, no two colours the component names may
 * resolve to one value in any palette the product ships, and no named colour may be one
 * the rotation underneath can also hand out.
 *
 * The colours are read out of the components rather than listed here: a test measuring
 * colours a component stopped drawing with passes while the screen regresses.
 */

const ASSET_CLASSES = readSource('lib/assetClasses.ts');
const BUDGET_PAGE = readSource('pages/Budget.tsx');
const SIMULATOR = readSource('components/tools/BudgetSankey.tsx');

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

describe('the named colours of the flow diagrams', () => {
  it('reads them out of the components that draw them', () => {
    // Without these four, a rewritten component would run this file on nothing.
    expect(PALETTE, 'const PALETTE dans lib/assetClasses.ts').toHaveLength(10);
    expect(BUDGET_NAMED, 'const KIND_COLOR dans pages/Budget.tsx').toHaveLength(3);
    expect(SIM_NAMED, 'les const COL_* dans BudgetSankey.tsx').toHaveLength(4);
    expect(PALETTES).toHaveLength(24);
  });

  it('never collapses two of them together, on the Budget page', () => {
    // Three names, and two hues is what a palette can make of them: `--c-equities` and
    // `--brand` are the same colour in badlen and gruvbox dark, and `--brand` is
    // `--c-cash` in four palettes, which collapses budget into income instead.
    expect(collisions(BUDGET_NAMED)).toEqual([]);
  });

  it('never collapses two of them together, in the budget simulator', () => {
    // Two of the four can be literally the same token in all twenty-four palettes: the
    // trunk and what is left available.
    expect(collisions(SIM_NAMED)).toEqual([]);
  });

  it('keeps them out of the rotation that colours the expenses', () => {
    // Where this file earns the most. A named colour taken from the rotation is handed
    // back by the rotation itself: `PALETTE[0]` for the Disponible node draws it in the
    // colour of the first expense category in all twenty-four palettes, and the `+2`
    // offset gives `PALETTE[3]` back to the simulator at its second group.
    for (const [nom, nommees, restant] of [
      ['page Budget', BUDGET_NAMED, 7],
      ['simulateur', SIM_NAMED, 6],
    ] as const) {
      const rotation = PALETTE.filter((c) => !nommees.includes(c));
      expect(collisions([...nommees, ...rotation]), nom).toEqual([]);
      // What taking them out costs, counted rather than left unsaid: the rotation loses
      // one hue per named colour, so seven here and six where four nodes carry a name.
      // The first repeat falls at the eighth and the seventh slot, and each of those
      // nodes carries its label beside it.
      expect(rotation.length, nom).toBe(restant);
    }
  });

  it('counts the token overlap, which does not move on its own', () => {
    // The tally this file exists to put in proportion. It covers the thirteen semantic
    // tokens and it is pinned so a repainted palette moves it here, where the prose at
    // the top of the file cites it.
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

    // These figures follow the accents. Tuning `--brand`, the two polarities and `--gold`
    // to the text floor against their three grounds (`test/accentsAsInk.test.ts`) pulls
    // pairs apart on its own: a yellow cannot stay vivid and legible at once, so it is
    // the light values that move. What it never does is create a collision, which the
    // tests above check palette by palette.
    //
    // The overlap is visible nowhere on screen. It is contrast that undoes it, and these
    // numbers are here to say by how much.
    expect(paires.size).toBe(9);
    expect(paires.get('--positive == --c-equities')).toBe(9);
    expect(paires.get('--gold == --c-bonds')).toBe(7);
    expect(paires.get('--brand == --positive')).toBe(4);
  });
});
