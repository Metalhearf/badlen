import { LOCALES } from '@badlen/shared';
import {
  DEFAULT_TAXONOMY,
  seedKeyOf,
  type TaxonomyName,
  type TaxonomyNode,
} from './default-taxonomy';

/**
 * How many children of a branch a parent must carry before its shape is evidence.
 *
 * One is not: a reader who made a parent of their own and gave one child a name the tree
 * also hands out would hand that whole branch away on a coincidence. At two the
 * coincidence has to happen twice under one parent.
 *
 * The price, stated rather than discovered later: a parent the reader renamed and then
 * emptied down to a single recognizable child is not adopted, and the catch-up writes the
 * tree's category beside it.
 *
 * One number, read by both places below that weigh a shape, so "is this shape proof?" has
 * one answer.
 */
const SHAPE_IS_PROOF = 2;

/**
 * How two names are compared, everywhere one name is asked to be the same as another:
 * written once and read by `assertNameFree`, by the passes below and by the catch-up
 * resolver, because two implementations of "is this name taken" disagree. Case and
 * surrounding spaces are not identity; accents are, since `Sante` and `Santé` are two
 * different words.
 */
export function foldName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/**
 * Every name a node is seeded under, folded, whatever language it was seeded in.
 *
 * The catch-up recognizes a row by the name the tree gave it, and which language that
 * was is not recorded anywhere: an account seeded in English carries English names, an
 * account older than the column carries French ones. Asking one language would leave
 * half of them unrecognized, so every one of them answers.
 */
const seededNames = (name: TaxonomyName) => LOCALES.map((locale) => foldName(name[locale]));

/** A category row as this reads it, and as it hands it back to its caller. */
export interface SeedKeyRow {
  id: string;
  name: string;
  parentId: string | null;
  seedKey: string | null;
}

/** The shape of a category row this reads, and the one write it makes. */
export interface SeedKeyAdopter {
  findMany(args: {
    where: { userId: string };
    orderBy: [{ name: 'asc' }, { id: 'asc' }];
  }): Promise<SeedKeyRow[]>;
  update(args: { where: { id: string }; data: { seedKey: string } }): Promise<unknown>;
}

/**
 * Gives the categories of an account that predate `Category.seedKey` the key they would
 * have been seeded with, so nothing downstream needs a second way of recognizing them.
 *
 * The backfill is here rather than in the migration, which is structural. "Which default
 * category is this row?" has to be answered for an account seeded before the column
 * existed, for one restored from a file carrying names and no keys, and for any account
 * the catch-up walks; in SQL it would have a second, weaker implementation, since the
 * name pass is a join and the pass below it is not.
 *
 * That also makes the column reversible: a key is derived and never entered, so dropping
 * it loses nothing of the reader's and adding it back fills it from the same evidence.
 *
 * Idempotent: it only writes a key onto a row that has none. Answers with the rows it
 * read, keys included, so a caller needing the tree right after does not read it twice.
 */
export async function adoptSeedKeys(
  category: SeedKeyAdopter,
  userId: string,
): Promise<SeedKeyRow[]> {
  // Ordered, because two rows can want one key on evidence the passes below rate
  // exactly equal, and the one read first takes it. A key is written once and never
  // judged again, so that draw is permanent: leaving it to the order PostgreSQL happens
  // to return rows in would make the same account settle differently on two machines.
  const rows = await category.findMany({
    where: { userId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  const taken = new Set(rows.map((r) => r.seedKey).filter((k): k is string => k !== null));
  const writes: Promise<unknown>[] = [];
  const assign = (row: { id: string; seedKey: string | null }, key: string) => {
    row.seedKey = key;
    taken.add(key);
    writes.push(category.update({ where: { id: row.id }, data: { seedKey: key } }));
  };

  const parents = rows.filter((r) => r.parentId === null);
  const childrenOf = (parentId: string) => rows.filter((r) => r.parentId === parentId);

  /**
   * How much of a node's branch hangs under a parent: its children the parent carries,
   * counted once each.
   *
   * Distinct names and not matching rows. Nothing stops a parent from holding an `Eau` and
   * an `eau` at once, since `@@unique([userId, name, parentId])` compares the two as
   * different names, and counting rows would let one branch name spelled twice clear a
   * floor that exists to say one name is a coincidence.
   *
   * The one measure of a shape here: both places below that weigh one call it.
   */
  const shape = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const wanted = new Set((node.children ?? []).flatMap((c) => seededNames(c.name)));
    const carried = childrenOf(parent.id)
      .map((c) => foldName(c.name))
      .filter((n) => wanted.has(n));
    return new Set(carried).size;
  };

  /**
   * Is another row still without a key a better claim on this node than this one?
   *
   * Shape beats name, but only where shape is proof. Where a reader renamed a parent that
   * still carries its children and a duplicate of the old name sits beside it, the name
   * says the duplicate and what hangs underneath says the reader's; handing the key to the
   * duplicate would freeze the mistake this column exists to repair.
   *
   * Two conditions, the first being what a name is worth: a rival has to carry at least
   * SHAPE_IS_PROOF children of the branch and strictly more than this row. Zero against
   * one is not shape beating name, and without that floor a reader's filled parent would
   * lose its key to any handmade category of theirs carrying a single recognizable child.
   *
   * Read by both passes below, where two rows can want one key and only the shapes can
   * separate them.
   */
  const outshone = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const mine = shape(parent, node);
    return parents.some((p) => {
      if (p.id === parent.id || p.seedKey !== null) return false;
      const theirs = shape(p, node);
      return theirs >= SHAPE_IS_PROOF && theirs > mine;
    });
  };

  // Pass 1: the parents the reader never renamed, by name. That is the overwhelming
  // majority of every account, and the only pass that would have been easy in SQL.
  for (const node of DEFAULT_TAXONOMY) {
    if (taken.has(node.key)) continue;
    const wanted = seededNames(node.name);
    const match = parents.find((p) => p.seedKey === null && wanted.includes(foldName(p.name)));
    if (match && !outshone(match, node)) assign(match, node.key);
  }

  // Pass 2: the parent the reader renamed, recognized by what hangs under it. The name
  // says nothing any more; the shape underneath still says which category this was.
  //
  // Deliberately strict on the two ways it could be wrong. The best-scoring node has to
  // be the only one at that score, so a tie assigns nothing rather than guessing, and a
  // node some other parent already answers for is out of the running, since
  // `@@unique([userId, seedKey])` would refuse the second anyway.
  //
  // SHAPE_IS_PROOF children in common at least, never one. That floor, the strictly
  // unique best score and `outshone` are the whole of what stands between a coincidence
  // and a key.
  //
  // Every family of the tree goes through it, the non-expense ones included. Holding
  // those back does not avoid a wrong adoption taking a parent out of the spending
  // figures, it causes it: a renamed one this pass refuses to recognize is duplicated by
  // the resolver, and from then on the new category is out of the figures while
  // everything the reader filed counts as spending again.
  //
  // `outshone` takes the order the rows come back in out of one case only: where two
  // parents carry different amounts of a branch, the one carrying more takes the key
  // whichever is read first. Where they carry as much, the row read first wins, which is
  // why the read above is ordered.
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

  // Pass 3: the children, under a parent that now has a key, by name.
  //
  // There is no structural pass for a child and there must not be one: a child has
  // nothing under it, so the only evidence left would be "one child unmatched, one key
  // unclaimed, pair them", which reads a renamed child and a handmade one off the same
  // traces and files the water bill under the swimming pool.
  //
  // What that costs: a child this pass cannot recognize keeps its name and everything
  // filed under it, and the catch-up writes the tree's child beside it (see
  // `resolveCategoryIds`). A duplicate one level down, on the one population no evidence
  // reaches, which is narrower than what a guess would cost.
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

  await Promise.all(writes);
  return rows;
}
