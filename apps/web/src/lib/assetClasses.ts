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
  /* Paper real estate shares the collectible hue rather than the real-estate one: two
     categories in the same colour cannot be told apart in a ring, and these two sit side
     by side in every one this app draws. */
  papier: 'var(--c-collectible)',
  objets: 'var(--c-collectible)',
  // Its own hue, not --negative: this is a series in the allocation-drift chart,
  // and the loss colour sat a ΔE 2 from crypto under simulated colour blindness.
  passif: 'var(--c-liability)',
  autre: 'var(--c-other)',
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
