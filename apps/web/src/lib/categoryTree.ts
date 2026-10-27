export interface CategoryNode {
  id: string;
  name: string;
  parentId: string | null;
  /** Which family of the default tree this is, whatever the reader renamed it to. */
  seedKey?: string | null;
}

/** Top-level categories, each with its resolved children (by parentId). */
export function groupCategories<T extends CategoryNode>(categories: T[]) {
  const parents = categories.filter((c) => !c.parentId);
  const childrenOf = new Map<string, T[]>();
  for (const c of categories) {
    if (c.parentId) {
      const list = childrenOf.get(c.parentId) ?? [];
      list.push(c);
      childrenOf.set(c.parentId, list);
    }
  }
  return parents.map((p) => ({ parent: p, children: childrenOf.get(p.id) ?? [] }));
}

/**
 * The categories as a dropdown reads them: every parent, and under each one its children
 * named after it.
 *
 * A sub-category shown by its own name is the one thing this has to prevent: the default
 * tree carries several that mean nothing alone, and a flat alphabetical list asks the
 * reader to file an operation under a word rather than under a category.
 */
export function categoryOptions(categories: CategoryNode[]): { value: string; label: string }[] {
  return groupCategories(categories).flatMap(({ parent, children }) => [
    { value: parent.id, label: parent.name },
    ...children.map((child) => ({ value: child.id, label: `${parent.name} > ${child.name}` })),
  ]);
}

/**
 * The hue of each family of the default tree, from the chart tokens so every skin and the
 * colour-vision setting repaint it. Chosen so no two families listed next to each other,
 * in French or English, fail the dataviz validator's colour-blind or normal-vision floor
 * on the default palette; `--c-autre` is left out for falling under 3:1 in dark.
 */
export const FAMILY_COLOR: Record<string, string> = {
  'abonnements-et-telephonie': 'var(--c-collectible)',
  'auto-et-moto': 'var(--c-bonds)',
  'cadeaux-et-solidarite': 'var(--c-cash)',
  'education-et-famille': 'var(--c-bonds)',
  'emprunts-hors-immobilier': 'var(--c-paper)',
  'frais-professionnels': 'var(--c-crypto)',
  'impots-et-taxes': 'var(--c-paper)',
  logement: 'var(--c-real-estate)',
  'loisirs-et-sorties': 'var(--c-crypto)',
  numerique: 'var(--c-collectible)',
  sante: 'var(--c-liability)',
  'services-financiers-et-professionnels': 'var(--c-bonds)',
  'vie-quotidienne': 'var(--c-liability)',
  'voyages-et-transports': 'var(--c-cash)',
  revenus: 'var(--c-equities)',
  'revenus-du-patrimoine': 'var(--c-cash)',
  remboursements: 'var(--c-livret)',
  'epargne-et-placements': 'var(--c-real-estate)',
  'mouvements-internes': 'var(--c-livret)',
};

/** Accents and case dropped, so "alim" finds "Alimentation" and "sante" finds "Santé". */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
