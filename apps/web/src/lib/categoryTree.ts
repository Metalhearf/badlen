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

/** The spending hues, `--c-spend-*` in index.css: a family no asset colour belongs to. */
const SPEND = {
  plum: 'var(--c-spend-a)',
  green: 'var(--c-spend-b)',
  blue: 'var(--c-spend-c)',
  ochre: 'var(--c-spend-d)',
  indigo: 'var(--c-spend-e)',
  berry: 'var(--c-spend-f)',
  teal: 'var(--c-spend-g)',
  raspberry: 'var(--c-spend-h)',
};
export const SPEND_HUES = Object.values(SPEND);
const { plum, green, blue, ochre, indigo, berry, teal, raspberry } = SPEND;

/**
 * The hue of each family of the default tree. Spending families take the spending hues,
 * the eight largest in the demonstration data one each; the five money-in or money-moving
 * families keep the chart tokens they always wore, since no spending chart draws them.
 */
export const FAMILY_COLOR: Record<string, string> = {
  logement: plum,
  'vie-quotidienne': green,
  'voyages-et-transports': blue,
  'auto-et-moto': ochre,
  'education-et-famille': indigo,
  'impots-et-taxes': berry,
  sante: teal,
  'loisirs-et-sorties': raspberry,
  'emprunts-hors-immobilier': plum,
  numerique: blue,
  'frais-professionnels': ochre,
  'abonnements-et-telephonie': indigo,
  'services-financiers-et-professionnels': berry,
  'cadeaux-et-solidarite': raspberry,
  revenus: 'var(--c-equities)',
  'revenus-du-patrimoine': 'var(--c-cash)',
  remboursements: 'var(--c-livret)',
  'epargne-et-placements': 'var(--c-real-estate)',
  'mouvements-internes': 'var(--c-livret)',
};

/**
 * What a spending category is drawn in on every screen: its family's hue, a category of the
 * reader's own a hue its id always lands on, and no category at all the neutral grey. Never
 * its rank, which moves from one month to the next.
 */
export function spendColor(c: { seedKey?: string | null; categoryId?: string | null }): string {
  const family = c.seedKey ? FAMILY_COLOR[c.seedKey] : undefined;
  if (family) return family;
  if (!c.categoryId) return 'var(--c-other)';
  let h = 0;
  for (const ch of c.categoryId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPEND_HUES[h % SPEND_HUES.length]!;
}

/** Accents and case dropped, so "alim" finds "Alimentation" and "sante" finds "Santé". */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
