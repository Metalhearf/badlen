import { DEFAULT_TAXONOMY, seedKeyOf, type TaxonomyNode } from './default-taxonomy';

/**
 * How many children of a branch a parent must carry before its shape is evidence.
 *
 * One is not. The tree hands out a `Chèque` under `Mouvements internes`, an `Eau` under
 * `Logement`, a `Carburant` and an `Assurance` under `Auto et moto`: a reader who made a
 * parent of their own and gave one child one of those names would hand that whole branch
 * away on a coincidence. At two the coincidence has to happen twice under one parent,
 * which is no longer one. The shapes this was written for are well clear of it — the
 * account the defect was proven on carries eight, and the renamed parent of the unit
 * case carries two.
 *
 * The price, stated rather than discovered later: a parent the reader renamed and then
 * emptied down to a single recognizable child is no longer adopted, and the catch-up
 * writes the tree's category beside it. That is the duplicate this change exists to
 * prevent, on the one population whose evidence is a coin toss.
 *
 * One number, read by both places below that weigh a shape, and weighed there with the
 * one `shape` measure, so "is this shape proof?" has one answer and not two.
 */
const SHAPE_IS_PROOF = 2;

/**
 * How two names are compared, everywhere one name is asked to be the same as another.
 *
 * The single definition of it, on purpose: this whole change exists because "is this
 * name already taken" had two implementations that disagreed, so the rule is written
 * once and read by `assertNameFree`, by the passes below and by the catch-up resolver.
 * Case and surrounding spaces are not identity; accents are, since `Sante` and `Santé`
 * are two different words.
 */
export function foldName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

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
 * The migration that adds the column is deliberately structural: it adds the column and
 * its index and writes no value. The backfill is here instead, in one function, and not
 * for convenience. The question "which default category is this row?" has to be answered
 * in three places — an account seeded before the column existed, an account restored
 * from a backup file that carries names and no keys, and any account the catch-up walks
 * — and what this whole change is about is a rule that had two implementations which
 * disagreed. In SQL it would have had two again, the second one weaker: the name pass is
 * a join, the pass below it is not.
 *
 * That also makes the migration reversible in the full sense. A key is *derived*, never
 * entered: drop the column and nothing of the reader's is lost, add it back and this
 * fills it in again from the same evidence.
 *
 * Idempotent: it only ever writes a key onto a row that has none, so a second run over
 * the same account walks the three passes again and writes nothing.
 *
 * Answers with the rows it read, keys included, so a caller that needs the tree right
 * after does not read it a second time.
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
   * Distinct names and not matching rows, and the difference is not academic. Nothing
   * stops a parent from holding an `Eau` and an `eau` at the same time — the create route
   * folds case, but the old catch-up wrote straight to the database, and
   * `@@unique([userId, name, parentId])` compares the two as different names. Counting
   * rows would let that one branch name, spelled twice, clear a floor that exists
   * precisely to say one name is a coincidence.
   *
   * The one measure of a shape anywhere here: both places below that weigh one call this,
   * so "is this shape proof?" has one answer and not two.
   */
  const shape = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const wanted = new Set((node.children ?? []).map((c) => foldName(c.name)));
    const carried = childrenOf(parent.id)
      .map((c) => foldName(c.name))
      .filter((n) => wanted.has(n));
    return new Set(carried).size;
  };

  /**
   * Is another row still without a key a better claim on this node than this one?
   *
   * Shape beats name, but only where shape is proof. The account the defect was proven
   * on has the two kinds of evidence pointing at different rows: the reader renamed
   * `Logement` to `Habitation`, which still carries its eight children, and the old
   * catch-up left a second `Logement` beside it holding the two it filled. The name says
   * the duplicate; what hangs underneath says the reader's. Handing the key to the
   * duplicate would freeze the very mistake this column exists to repair.
   *
   * Two conditions, and the first is what a name is worth: a rival has to carry at least
   * SHAPE_IS_PROOF children of the branch *and* strictly more than this row. Zero
   * against one is not shape beating name. On an account seeded from the ten flat names
   * every parent has no children at all, so without that floor the reader's own
   * `Logement`, holding years of operations, would lose its key — and every bill after
   * it — to any `Maison` of theirs carrying a single `Eau`.
   *
   * Read by both passes below, because both are places where two rows can want one key
   * and only the shapes can separate them.
   */
  const outshone = (parent: SeedKeyRow, node: TaxonomyNode) => {
    const mine = shape(parent, node);
    return parents.some((p) => {
      if (p.id === parent.id || p.seedKey !== null) return false;
      const theirs = shape(p, node);
      return theirs >= SHAPE_IS_PROOF && theirs > mine;
    });
  };

  // Pass 1 — the parents the reader never renamed, by name. That is the overwhelming
  // majority of every account, and the only pass that would have been easy in SQL.
  for (const node of DEFAULT_TAXONOMY) {
    if (taken.has(node.key)) continue;
    const wanted = foldName(node.name);
    const match = parents.find((p) => p.seedKey === null && foldName(p.name) === wanted);
    if (match && !outshone(match, node)) assign(match, node.key);
  }

  // Pass 2 — the parent the reader renamed, recognized by what hangs under it.
  //
  // This is the case the whole change is about, on the accounts that already exist: the
  // reader renamed `Logement` to `Habitation`, and its eight children still read `Loyer
  // et charges`, `Énergie`, `Eau`. The name says nothing any more; the shape underneath
  // still says which category this was.
  //
  // Deliberately strict on the two ways it could be wrong. The best-scoring node has to
  // be the only one at that score, so a tie assigns nothing rather than guessing, and a
  // node some other parent already answers for is out of the running: two rows may never
  // claim one key, and `@@unique([userId, seedKey])` would refuse the second anyway.
  //
  // SHAPE_IS_PROOF children in common at least, never one. That floor, the strictly
  // unique best score and `outshone` are the whole of what stands between a coincidence
  // and a key.
  //
  // Every family of the tree goes through it, `Mouvements internes` and `Épargne et
  // placements` included, and that is worth writing down because the opposite was tried
  // here and was wrong. The argument for holding those two back was that a wrong
  // adoption takes the parent and everything under it out of the donut, the budget, the
  // recurring charges, the insights, the recommendations and the profile at once, with
  // nothing on screen to say why. True, and it is why the floor exists — but skipping
  // them did not avoid that, it caused it: a reader who had renamed `Mouvements internes`
  // kept a filled category this pass refused to recognize, so the resolver made a fresh
  // one beside it, and from then on the new one was out of the spending figures while
  // everything they had actually filed counted as spending again. Same silent
  // disappearance of money, reached from the other side, and certain rather than unlikely.
  //
  // `outshone` takes the order the rows come back in out of one case and only that one:
  // where two parents carry different amounts of a branch, the one carrying more takes
  // the key whichever is read first. Where they carry exactly as much, nothing here can
  // separate them and the row read first wins, which is why the read above is ordered.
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

  // Pass 3 — the children, under a parent that now has a key, by name.
  //
  // There is no structural pass for a child, and there must not be one: a child has
  // nothing under it, so the only evidence left would be "one child unmatched, one key
  // unclaimed, pair them". That reads a renamed `Eau`, and an `Eau` the reader deleted
  // and replaced with a handmade `Piscine`, off exactly the same traces, and files the
  // water bill under the swimming pool.
  //
  // What that costs is stated rather than hidden: a child this pass cannot recognize
  // keeps its name and everything filed under it, and the catch-up writes the tree's
  // child beside it (see `resolveCategoryIds`), so a renamed `Eau` gets an `Eau` back
  // next to it. That is the duplicate one level down, on the one population no evidence
  // reaches — narrower than what a guess would cost, and answered here by not guessing.
  const nodeByKey = new Map(DEFAULT_TAXONOMY.map((n) => [n.key, n]));
  for (const parent of parents) {
    const node = parent.seedKey ? nodeByKey.get(parent.seedKey) : undefined;
    if (!node) continue;
    for (const child of childrenOf(parent.id)) {
      if (child.seedKey !== null) continue;
      const match = (node.children ?? []).find((c) => foldName(c.name) === foldName(child.name));
      if (!match) continue;
      const key = seedKeyOf(node.key, match.key);
      if (!taken.has(key)) assign(child, key);
    }
  }

  await Promise.all(writes);
  return rows;
}
