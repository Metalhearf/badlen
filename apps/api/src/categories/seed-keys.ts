import { LOCALES } from '@badlen/shared';
import type { Queryable } from '../prisma/db';
import {
  DEFAULT_TAXONOMY,
  seedKeyOf,
  type TaxonomyName,
  type TaxonomyNode,
} from './default-taxonomy';

/**
 * How many children of a branch a parent must carry before its shape is evidence. One is
 * a coincidence. The price: a renamed parent emptied down to one recognizable child is
 * not adopted, and the catch-up writes the tree's category beside it.
 */
const SHAPE_IS_PROOF = 2;

/**
 * How two names are compared everywhere one name must equal another (`assertNameFree`,
 * the passes below, the catch-up resolver). Case and surrounding spaces are not identity;
 * accents are: `Sante` and `Santé` are two words.
 */
export function foldName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/**
 * Every name a node is seeded under, folded, in every language: the seeding language is
 * recorded nowhere.
 */
const seededNames = (name: TaxonomyName) => LOCALES.map((locale) => foldName(name[locale]));

/** A category row as this reads it, and as it hands it back to its caller. */
export interface SeedKeyRow {
  id: string;
  name: string;
  parentId: string | null;
  seedKey: string | null;
}

/**
 * Gives the categories of an account that predate `Category.seedKey` the key they would
 * have been seeded with. Here rather than in the migration: restored files and the
 * catch-up need the same answer, and the shape pass is no SQL join. The key is derived,
 * never entered, so the column is reversible.
 *
 * Idempotent: it only writes a key onto a row that has none. Returns the rows it read,
 * keys included; with `write: false` the keys reach only those rows, for a preview.
 */
export async function adoptSeedKeys(
  db: Queryable,
  userId: string,
  { write = true }: { write?: boolean } = {},
): Promise<SeedKeyRow[]> {
  // Ordered: on equal evidence the row read first takes the key, permanently, so the
  // order must not be whatever PostgreSQL returns.
  const rows: SeedKeyRow[] = await db.orm.public.Category.where({ userId })
    .orderBy([(c) => c.name.asc(), (c) => c.id.asc()])
    .select('id', 'name', 'parentId', 'seedKey')
    .all();

  const taken = new Set(rows.map((r) => r.seedKey).filter((k): k is string => k !== null));
  const writes: { id: string; seedKey: string }[] = [];
  const assign = (row: { id: string; seedKey: string | null }, key: string) => {
    row.seedKey = key;
    taken.add(key);
    writes.push({ id: row.id, seedKey: key });
  };

  const parents = rows.filter((r) => r.parentId === null);
  const byParent = new Map<string, SeedKeyRow[]>();
  for (const r of rows) {
    if (r.parentId !== null) byParent.set(r.parentId, [...(byParent.get(r.parentId) ?? []), r]);
  }
  const childrenOf = (parentId: string) => byParent.get(parentId) ?? [];

  /**
   * How much of a node's branch hangs under a parent, by distinct names: `Eau` and `eau`
   * are two rows under `@@unique([userId, name, parentId])` but one name.
   */
  const shape = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const wanted = new Set((node.children ?? []).flatMap((c) => seededNames(c.name)));
    const carried = childrenOf(parent.id)
      .map((c) => foldName(c.name))
      .filter((n) => wanted.has(n));
    return new Set(carried).size;
  };

  /**
   * Is another keyless row a better claim on this node? Shape beats name, but only where
   * shape is proof: the rival must carry at least SHAPE_IS_PROOF children of the branch
   * and strictly more than this row. A renamed parent keeps its key over a duplicate of
   * the old name.
   */
  const outshone = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const mine = shape(parent, node);
    return parents.some((p) => {
      if (p.id === parent.id || p.seedKey !== null) return false;
      const theirs = shape(p, node);
      return theirs >= SHAPE_IS_PROOF && theirs > mine;
    });
  };

  // Pass 1: the parents the reader never renamed, by name.
  for (const node of DEFAULT_TAXONOMY) {
    if (taken.has(node.key)) continue;
    const wanted = seededNames(node.name);
    const match = parents.find((p) => p.seedKey === null && wanted.includes(foldName(p.name)));
    if (match && !outshone(match, node)) assign(match, node.key);
  }

  // Pass 2: a renamed parent, recognized by what hangs under it. Strict: a tie assigns
  // nothing, a node already answered for is out, and SHAPE_IS_PROOF is the floor. The
  // non-expense families go through it too: refusing a renamed one makes the resolver
  // duplicate it, and everything filed under it counts as spending again.
  for (const parent of parents) {
    if (parent.seedKey !== null) continue;
    let best: { node: TaxonomyNode; score: number } | null = null;
    let tied = false;
    for (const node of DEFAULT_TAXONOMY) {
      if (taken.has(node.key)) continue;
      const score = shape(parent, node);
      if (score < SHAPE_IS_PROOF) continue;
      if (!best || score > best.score) {
        best = { node, score };
        tied = false;
      } else if (score === best.score) tied = true;
    }
    if (best && !tied && !outshone(parent, best.node)) assign(parent, best.node.key);
  }

  // Pass 3: the children, under a parent that now has a key, by name only. No structural
  // pass is possible for a leaf; a child this cannot recognize keeps its name, and the
  // catch-up writes the tree's child beside it (`resolveCategoryIds`).
  const nodeByKey = new Map(DEFAULT_TAXONOMY.map((n) => [n.key, n]));
  for (const parent of parents) {
    const node = parent.seedKey ? nodeByKey.get(parent.seedKey) : undefined;
    if (!node) continue;
    for (const child of childrenOf(parent.id)) {
      if (child.seedKey !== null) continue;
      const match = (node.children ?? []).find((c) =>
        seededNames(c.name).includes(foldName(child.name)),
      );
      if (!match) continue;
      const key = seedKeyOf(node.key, match.key);
      if (!taken.has(key)) assign(child, key);
    }
  }

  // One after the other: `db` may be a transaction, which runs one query at a time.
  if (write) {
    for (const { id, seedKey } of writes) {
      await db.orm.public.Category.where({ id }).updateAndCount({ seedKey });
    }
  }
  return rows;
}
