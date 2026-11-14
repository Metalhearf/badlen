import {
  accountTypeLabel as accountTypeLabelIn,
  assetClassLabel as assetClassLabelIn,
  categoryLabel as categoryLabelIn,
  type AssetClass,
} from '@badlen/shared';
import { activeLocale } from './format';
import { spendColor } from './categoryTree';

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
  papier: 'var(--c-paper)',
  objets: 'var(--c-collectible)',
  // Its own hue, not --negative: this is a series in the allocation-drift chart,
  // and the loss colour sat a ΔE 2 from crypto under simulated colour blindness.
  passif: 'var(--c-liability)',
  autre: 'var(--c-autre)',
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
 * The three nodes this flow names. What is left over is a gain and wears the gain colour,
 * the trunk is a sum and takes the neutral grey, and none of them can be mistaken for a
 * spending category, whose hues are a family of their own.
 */
const KIND_COLOR: Record<Exclude<NodeKind, 'expense'>, string> = {
  income: 'var(--c-cash)',
  budget: 'var(--c-other)',
  available: 'var(--positive)',
};

/** Colour a node by its kind, and an expense by its category. */
export function colourNodes(
  nodes: { name: string; kind: NodeKind; categoryId?: string | null; seedKey?: string | null }[],
) {
  return nodes.map((n) => ({
    ...n,
    color: n.kind === 'expense' ? spendColor(n) : KIND_COLOR[n.kind],
  }));
}
