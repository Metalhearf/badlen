export interface CategoryNode {
  id: string;
  name: string;
  parentId: string | null;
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
 * The categories as a dropdown reads them: every parent, and under each one its
 * children named after it.
 *
 * A sub-category shown by its own name is the one thing this has to prevent. The
 * default tree has `Assurance` under the car and `Assurance habitation` under the
 * home, `Eau` and `Énergie` that mean nothing alone, and eighty-three more; sorted
 * into one flat alphabetical list, as the transaction picker used to show them, the
 * reader is asked to file an operation under a word rather than under a category.
 */
export function categoryOptions(categories: CategoryNode[]): { value: string; label: string }[] {
  return groupCategories(categories).flatMap(({ parent, children }) => [
    { value: parent.id, label: parent.name },
    ...children.map((child) => ({ value: child.id, label: `${parent.name} > ${child.name}` })),
  ]);
}
