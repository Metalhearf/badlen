import {
  accountTypeLabel as accountTypeLabelIn,
  assetClassLabel as assetClassLabelIn,
  categoryLabel as categoryLabelIn,
  type AssetClass,
} from '@badlen/shared';
import { activeLocale } from './format';

/**
 * Domain labels in the language the reader picked. The tables live in the shared
 * package because the API composes sentences from the same words; these wrappers
 * only inject the active locale, so a component never has to thread it through.
 */
export function assetClassLabel(c: AssetClass | string): string {
  return assetClassLabelIn(c, activeLocale());
}

export function accountTypeLabel(type: string): string {
  return accountTypeLabelIn(type, activeLocale());
}

export function categoryLabel(key: string): string {
  return categoryLabelIn(key, activeLocale());
}

export const ASSET_CLASS_COLOR: Record<AssetClass, string> = {
  cash: 'var(--c-cash)',
  bonds: 'var(--c-bonds)',
  equities: 'var(--c-equities)',
  crypto: 'var(--c-crypto)',
  real_estate: 'var(--c-real-estate)',
  collectible: 'var(--c-collectible)',
  other: 'var(--c-other)',
};

// Colour per account category. The keys are the category values the API returns
// (`ACCOUNT_CATEGORIES` in @badlen/shared), so they keep its spelling.
export const CATEGORY_COLOR: Record<string, string> = {
  investissement: 'var(--c-equities)',
  courant: 'var(--c-cash)',
  livret: 'var(--c-livret)',
  crypto: 'var(--c-crypto)',
  crowdlending: 'var(--c-bonds)',
  immobilier: 'var(--c-real-estate)',
  /* Paper real estate is real estate, so its hue is a turn off that one rather than a
     tenth palette token: nine asset categories against nine chart hues leaves none free,
     and the `--c-collectible` it used to borrow is the hue `objets` already wore, which
     made the two indistinguishable in every chart that draws both. Measured across the
     24 palettes, this turn sits ΔOklab 0.117 from the nearest other chart hue or ground,
     twice the 0.058 `--c-cash` and `--c-other` already sit at on nord light. */
  papier: 'oklch(from var(--c-real-estate) calc(l - 0.14) c calc(h + 170))',
  objets: 'var(--c-collectible)',
  // Its own hue, not --negative: this is a series in the allocation-drift chart,
  // and the loss colour sat a ΔE 2 from crypto under simulated colour blindness.
  passif: 'var(--c-liability)',
  /* A hue and not `--c-other`, which is a grey in most palettes and so read as one more of
     the wealth ring's pocket shades. A turn off the liability hue, the way `papier` is
     derived above: ΔOklab 0.091 from the nearest other family hue, pocket shade, liability
     or loss colour across the 24 palettes (`--c-livret`, nord dark), on 2026-10-23. */
  autre: 'oklch(from var(--c-liability) calc(l - 0.08) c calc(h + 270))',
};

// Rotating palette for per-asset segments (many items, distinct shades).
export const PALETTE = [
  'var(--c-equities)',
  'var(--c-cash)',
  'var(--c-livret)',
  'var(--c-crypto)',
  'var(--c-real-estate)',
  'var(--c-bonds)',
  '#8a6f5c',
  '#6f8a5c',
  '#8a5c6f',
  'var(--c-other)',
];

/** The four things a cash-flow node can be (`SankeyNodeKind` in the API's `budget/dto.ts`). */
export type NodeKind = 'income' | 'budget' | 'expense' | 'available';

/**
 * The three nodes this flow names, in the same colours the budget simulator gives the same
 * three things, and in none the expense rotation below can reach, otherwise a structural
 * node comes out the same hue as a spending category beside it.
 *
 * Not `--brand` for the trunk either: that is the accent this product speaks in and not a
 * series, and on several palettes it equals one of the chart hues. The trunk is a sum, so
 * it takes the neutral residual grey.
 */
const KIND_COLOR: Record<Exclude<NodeKind, 'expense'>, string> = {
  income: 'var(--c-cash)',
  budget: 'var(--c-other)',
  available: 'var(--c-livret)',
};

/**
 * The rotation the expense nodes turn through: the shared palette, less the colours the
 * named nodes hold. A reader with more categories than colours sees one repeat, which is
 * what a rotation does and costs nothing, each node carrying its category's name beside
 * it; a structural node sharing a category's colour would carry nothing to tell them apart.
 */
const EXPENSE_PALETTE = PALETTE.filter((c) => !Object.values(KIND_COLOR).includes(c));

/** Colour a node by its kind, rotating through the palette for expenses. */
export function colourNodes(nodes: { name: string; kind: NodeKind }[]) {
  let expenseIdx = 0;
  return nodes.map((n) => ({
    ...n,
    color:
      n.kind === 'expense'
        ? EXPENSE_PALETTE[expenseIdx++ % EXPENSE_PALETTE.length]!
        : KIND_COLOR[n.kind],
  }));
}
