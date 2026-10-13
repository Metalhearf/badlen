/**
 * The categories a new account is given, on two levels, taken from the taxonomy a French
 * bank exports and normalized: no "X - Others" suffix, since an operation filed under the
 * parent alone is the other case; no explanatory parentheses in a name that is read on
 * every row, every dropdown and every legend; and one spelling of "et", with a single
 * leading capital.
 *
 * There is no catch-all category: an operation with no category already is the catch-all,
 * and the breakdown and the budget both name that bucket. Seeding one would put two
 * identical lines in front of the reader, one holding what was filed nowhere and one
 * holding what was filed there on purpose.
 *
 * Cheques, withdrawals and transfers sit under `Mouvements internes` because they are
 * means of payment rather than natures of spending: a cheque pays a plumber as readily as
 * a gift. Putting money on a savings book is a move too, so `Épargne et placements` is
 * not an expense either; both are named in NON_EXPENSE_KEYS.
 *
 * The names are French literals, because a category is the reader's data rather than the
 * product's wording and is displayed in whatever language it was created in (see the
 * SYNTHETIC_LABELS note in budget.service.ts).
 *
 * Which is why every node also carries a `key`, written into `Category.seedKey` when the
 * tree is seeded: the name is the reader's, the key is the product's, and the key is what
 * the keyword ruleset, the income guard and the non-expense exclusion name. A rule naming
 * a category by name breaks the day the reader renames it, and the catch-up then makes a
 * filled duplicate beside it in silence.
 *
 * A key is the slug of the name it was born with, which is a fact about the day it was
 * written and not a rule held afterwards: nothing checks a key against its name, because
 * that check is the link this column exists to cut. Renaming a default name is free;
 * changing a key is a data migration.
 *
 * The order below is the one the taxonomy was agreed in: spending first, then income,
 * then the moves that are neither. `list()` sorts by name, so the screen does not show it.
 */
/** A second-level category: the stable key it is seeded with, and the name it is shown under. */
interface TaxonomyChild {
  key: string;
  name: string;
}

export interface TaxonomyNode {
  /**
   * The stable identity of this category, written to `seedKey` on the row and never
   * read off the name again. Unique across the whole tree, children included, which is
   * what lets `@@unique([userId, seedKey])` hold in one index; a child's stored key is
   * `parent/child`, composed by `seedKeyOf` and never spelled out below.
   */
  key: string;
  name: string;
  /**
   * Set on the parents of the income section below, so the section survives as data and
   * not only as the comment that opens it. Read by INCOME_CATEGORIES, which the keyword
   * ruleset consults before it files anything under one of these names.
   *
   * Only the parents carry it: a rule always names a parent, and every child of an income
   * parent is income by construction.
   */
  income?: true;
  children?: TaxonomyChild[];
}

export const DEFAULT_TAXONOMY: TaxonomyNode[] = [
  // --- Dépenses ---
  {
    key: 'abonnements-et-telephonie',
    name: 'Abonnements et téléphonie',
    children: [
      { key: 'journaux-et-magazines', name: 'Journaux et magazines' },
      { key: 'internet-et-television', name: 'Internet et télévision' },
      { key: 'telephonie', name: 'Téléphonie' },
    ],
  },
  {
    key: 'auto-et-moto',
    name: 'Auto et moto',
    children: [
      { key: 'assurance', name: 'Assurance' },
      { key: 'carburant', name: 'Carburant' },
      { key: 'contraventions', name: 'Contraventions' },
      { key: 'entretien-et-reparation', name: 'Entretien et réparation' },
      { key: 'financement', name: 'Financement' },
      { key: 'parking', name: 'Parking' },
      { key: 'peages', name: 'Péages' },
    ],
  },
  {
    key: 'cadeaux-et-solidarite',
    name: 'Cadeaux et solidarité',
    children: [
      { key: 'dons', name: 'Dons' },
      { key: 'cadeaux', name: 'Cadeaux' },
      { key: 'aide-a-un-proche', name: 'Aide à un proche' },
    ],
  },
  {
    key: 'education-et-famille',
    name: 'Éducation et famille',
    children: [
      { key: 'argent-de-poche', name: 'Argent de poche' },
      { key: 'garde-d-enfants', name: "Garde d'enfants" },
      { key: 'etudes-et-fournitures', name: 'Études et fournitures' },
      { key: 'pensions-versees', name: 'Pensions versées' },
    ],
  },
  {
    key: 'emprunts-hors-immobilier',
    name: 'Emprunts hors immobilier',
    children: [
      { key: 'credit-a-la-consommation', name: 'Crédit à la consommation' },
      { key: 'pret-etudiant', name: 'Prêt étudiant' },
    ],
  },
  {
    key: 'frais-professionnels',
    name: 'Frais professionnels',
  },
  {
    key: 'impots-et-taxes',
    name: 'Impôts et taxes',
    children: [
      { key: 'csg-et-crds', name: 'CSG et CRDS' },
      { key: 'impot-sur-le-revenu', name: 'Impôt sur le revenu' },
      { key: 'impot-sur-la-fortune-immobiliere', name: 'Impôt sur la fortune immobilière' },
      { key: 'taxe-d-habitation', name: "Taxe d'habitation" },
      { key: 'taxe-fonciere', name: 'Taxe foncière' },
      { key: 'cotisations-sociales', name: 'Cotisations sociales' },
    ],
  },
  {
    key: 'logement',
    name: 'Logement',
    children: [
      { key: 'loyer-et-charges', name: 'Loyer et charges' },
      { key: 'emprunt-immobilier', name: 'Emprunt immobilier' },
      { key: 'assurance-habitation', name: 'Assurance habitation' },
      { key: 'eau', name: 'Eau' },
      { key: 'energie', name: 'Énergie' },
      { key: 'travaux-et-entretien', name: 'Travaux et entretien' },
      { key: 'services-a-domicile', name: 'Services à domicile' },
      { key: 'frais-exceptionnels', name: 'Frais exceptionnels' },
    ],
  },
  {
    key: 'loisirs-et-sorties',
    name: 'Loisirs et sorties',
    children: [
      { key: 'restaurants-et-bars', name: 'Restaurants et bars' },
      { key: 'sorties-culturelles', name: 'Sorties culturelles' },
      { key: 'club-et-association', name: 'Club et association' },
      { key: 'jeux-et-paris', name: 'Jeux et paris' },
    ],
  },
  {
    key: 'numerique',
    name: 'Numérique',
    children: [
      { key: 'jeux-video', name: 'Jeux vidéo' },
      { key: 'logiciels-et-applications', name: 'Logiciels et applications' },
      { key: 'hebergement-et-services-en-ligne', name: 'Hébergement et services en ligne' },
      { key: 'contenus-en-ligne', name: 'Contenus en ligne' },
    ],
  },
  {
    key: 'sante',
    name: 'Santé',
    children: [
      { key: 'medecin-et-frais-medicaux', name: 'Médecin et frais médicaux' },
      { key: 'pharmacie-et-laboratoire', name: 'Pharmacie et laboratoire' },
      { key: 'complementaire-sante', name: 'Complémentaire santé' },
      { key: 'optique-et-audition', name: 'Optique et audition' },
    ],
  },
  {
    key: 'services-financiers-et-professionnels',
    name: 'Services financiers et professionnels',
    children: [
      { key: 'frais-bancaires', name: 'Frais bancaires' },
      { key: 'services-professionnels', name: 'Services professionnels' },
      { key: 'transfert-d-argent-a-l-etranger', name: "Transfert d'argent à l'étranger" },
    ],
  },
  {
    key: 'vie-quotidienne',
    name: 'Vie quotidienne',
    children: [
      { key: 'alimentation', name: 'Alimentation' },
      { key: 'vetements-et-accessoires', name: 'Vêtements et accessoires' },
      { key: 'bien-etre-et-soins', name: 'Bien-être et soins' },
      { key: 'mobilier-et-electromenager', name: 'Mobilier et électroménager' },
      { key: 'electronique-et-informatique', name: 'Électronique et informatique' },
      { key: 'bricolage-et-jardinage', name: 'Bricolage et jardinage' },
      { key: 'animaux', name: 'Animaux' },
      { key: 'livres-disques-et-jouets', name: 'Livres, disques et jouets' },
      { key: 'equipement-sportif', name: 'Équipement sportif' },
      { key: 'pressing-et-laverie', name: 'Pressing et laverie' },
      { key: 'tabac', name: 'Tabac' },
    ],
  },
  {
    key: 'voyages-et-transports',
    name: 'Voyages et transports',
    children: [
      { key: 'transports-quotidiens', name: 'Transports quotidiens' },
      { key: 'transports-longue-distance', name: 'Transports longue distance' },
      { key: 'taxis', name: 'Taxis' },
      { key: 'hebergement', name: 'Hébergement' },
      { key: 'location-de-vehicule', name: 'Location de véhicule' },
      { key: 'agence-de-voyages', name: 'Agence de voyages' },
    ],
  },
  // --- Recettes ---
  {
    key: 'revenus',
    name: 'Revenus',
    income: true,
    children: [
      { key: 'salaire', name: 'Salaire' },
      { key: 'revenus-independants', name: 'Revenus indépendants' },
      { key: 'primes-et-bonus', name: 'Primes et bonus' },
      { key: 'allocations-et-aides', name: 'Allocations et aides' },
      { key: 'pensions-recues', name: 'Pensions reçues' },
    ],
  },
  {
    key: 'revenus-du-patrimoine',
    name: 'Revenus du patrimoine',
    income: true,
    children: [
      { key: 'loyers-percus', name: 'Loyers perçus' },
      { key: 'dividendes-et-coupons', name: 'Dividendes et coupons' },
      { key: 'interets', name: 'Intérêts' },
      { key: 'plus-values-realisees', name: 'Plus-values réalisées' },
    ],
  },
  {
    key: 'remboursements',
    name: 'Remboursements',
    income: true,
    children: [
      { key: 'remboursement-de-sante', name: 'Remboursement de santé' },
      { key: 'remboursement-de-frais', name: 'Remboursement de frais' },
      { key: 'remboursement-entre-particuliers', name: 'Remboursement entre particuliers' },
    ],
  },
  // --- Ni dépense ni recette ---
  {
    key: 'epargne-et-placements',
    name: 'Épargne et placements',
    children: [
      { key: 'epargne-bancaire', name: 'Épargne bancaire' },
      { key: 'epargne-financiere', name: 'Épargne financière' },
      { key: 'placements-boursiers', name: 'Placements boursiers' },
      { key: 'placements-immobiliers', name: 'Placements immobiliers' },
      // Buying a coin is buying an asset, so it belongs here and not under
      // `Numérique`, which covers games and hosting, not the purchase of a holding.
      { key: 'cryptoactifs', name: 'Cryptoactifs' },
    ],
  },
  {
    key: 'mouvements-internes',
    name: 'Mouvements internes',
    children: [
      { key: 'virement-entre-mes-comptes', name: 'Virement entre mes comptes' },
      { key: 'retrait-d-especes', name: "Retrait d'espèces" },
      { key: 'cheque', name: 'Chèque' },
      { key: 'carte-a-debit-differe', name: 'Carte à débit différé' },
      { key: 'solde-initial', name: 'Solde initial' },
    ],
  },
];

/**
 * The tree's two families that are movement rather than consumption, by seed key.
 *
 * Written out rather than derived, unlike INCOME_CATEGORIES below: "does this come in?"
 * is a property of a family, and the `income` marker states it on the node; "is this
 * consumption?" is a judgement about two particular families, and there is nothing on a
 * node for it to be read off.
 *
 * By key and not by name, which is what the whole column is for. Everything downstream
 * of `isNonExpense` drops what carries one of these: the donut, the budget, the
 * recurring charges, the insights, the recommendations, the profile. A reader who calls
 * `Mouvements internes` something of their own has not turned their transfers into
 * spending, which is what naming them by label does.
 */
export const NON_EXPENSE_KEYS = new Set(['epargne-et-placements', 'mouvements-internes']);

/**
 * Every key those two families hand out: the family keys themselves, and the composed
 * key of each of their children.
 *
 * A child's key already names its family in its first segment, which is what lets the
 * exclusion read the answer off the row itself. Asking only the two family keys made it
 * depend on the child still having a parent to ask, and `onDelete: SetNull` on the tree
 * means it may not: deleting `Mouvements internes` leaves its five children at the root
 * with their keys intact, and every cash withdrawal and every transfer filed under one of
 * them then read as spending.
 */
const NON_EXPENSE_SEED_KEYS = new Set(
  DEFAULT_TAXONOMY.filter((n) => NON_EXPENSE_KEYS.has(n.key)).flatMap((n) => [
    n.key,
    ...(n.children ?? []).map((c) => seedKeyOf(n.key, c.key)),
  ]),
);

// Money-movement categories that are not consumption: excluded from the Dépenses
// view so it reflects actual spending, not transfers between your own accounts.
//
// The two families of the tree are named by their seed key in NON_EXPENSE_SEED_KEYS, so
// the exclusion survives a rename: a reader who calls `Mouvements internes` something
// else has not turned their transfers into spending, and naming them by label here made
// that exactly what happened. Every key of those families is in that set, a child's
// included, so a child left at the root by the deletion of its parent still answers.
//
// Below is the same pair by name, for the accounts no key has reached: the ten flat
// categories, whose two names are on the second line, and any account whose categories
// `adoptSeedKeys` has not run over yet. An account created before the taxonomy has
// thousands of operations filed under these names, and dropping them from this set would
// move every one of those into its owner's spending overnight.
export const NON_EXPENSE_CATEGORIES = new Set([
  'Épargne et placements',
  'Mouvements internes',
  'Virements internes',
  'Épargne & investissement',
]);

/**
 * Is this the category of a move rather than of spending? Key first, then name.
 *
 * The one form of the question, always asked of a top-level row: every caller hands it
 * the answer of `topLevelCategory`.
 *
 * Writing the same rule a second time as a Prisma `where`, so a query can filter in the
 * database, costs more than it saves. Renaming is cosmetic and moving is semantic, so a
 * child the reader moved has to answer through whoever it now hangs from on both sides,
 * or the same euro is spending on one screen and a move on the other. A `where` is also
 * only half the rule: it excludes the categories and says nothing about a transfer
 * between the reader's own accounts, which is the half that makes a figure a third too
 * high.
 */
export function isNonExpense(
  category: { name: string; seedKey?: string | null } | null | undefined,
): boolean {
  if (!category) return false;
  if (category.seedKey && NON_EXPENSE_SEED_KEYS.has(category.seedKey)) return true;
  return NON_EXPENSE_CATEGORIES.has(category.name);
}

/**
 * The tree's income families, by the seed key of the parent.
 *
 * Money coming in, and only that: a salary, a benefit, a pension, a bonus, a dividend,
 * a rent received, a refund. None of them ever leaves the account, which is what makes
 * the set usable as a guard on the sign (see `matchCategory` in auto-categorize.ts).
 *
 * Derived from the `income` markers above rather than written out again, so a family
 * added to the "Recettes" section is protected the day it is added and cannot be
 * protected by half.
 *
 * NOT the same set as NON_EXPENSE_KEYS, and the two must not be merged: that one
 * holds `Épargne et placements` and `Mouvements internes`, the third section, whose
 * whole nature is to run in both directions. Putting money on a savings book is
 * negative, taking it back off is positive, and a transfer between the reader's own
 * accounts is one of each. A sign guard built on that set would refuse every deposit
 * the ruleset files under `Épargne et placements`. The two sets are disjoint on purpose
 * and answer different questions: "is this consumption?" and "does this come in?".
 */
export const INCOME_CATEGORIES = new Set(
  DEFAULT_TAXONOMY.filter((n) => n.income).map((n) => n.key),
);

/**
 * Every name the tree hands out on the second level, in one flat list.
 *
 * Read by the `sub_category` achievement, which rewards making one and can only
 * tell a made one from a given one by its name. By its name and not by its key on
 * purpose, and the badge says why: "a name the seeding never wrote is one the reader
 * typed, including a default one they renamed". A renamed sub-category counts as a made
 * one there, which is a decision about the badge and not the accident this key is
 * closing everywhere else.
 */
export const DEFAULT_SUB_CATEGORY_NAMES = DEFAULT_TAXONOMY.flatMap((n) =>
  (n.children ?? []).map((c) => c.name),
);

/**
 * The key a child is stored under: its parent's, then its own.
 *
 * Qualified rather than bare, for the reason the resolver looks a child up under its
 * parent and never by name alone: the tree has an `Assurance` under the car and an
 * `Hébergement` under travel, and two of those bare keys would be one row of
 * `@@unique([userId, seedKey])`. Composed here and never spelled out in the tree, so
 * the two halves cannot drift.
 */
export function seedKeyOf(parentKey: string, childKey?: string): string {
  return childKey ? `${parentKey}/${childKey}` : parentKey;
}

/**
 * Every key the tree hands out, parents and children alike, children under the composed
 * form `parent/child` that `Category.seedKey` actually stores.
 *
 * Derived here rather than written out, for the reason everything else in this file is:
 * a second list would be a second thing to keep in step. Read where a key arrives from
 * outside the build, a backup file, and the question is whether it came from this tree
 * at all.
 */
export const SEED_KEYS = new Set(
  DEFAULT_TAXONOMY.flatMap((n) => [
    n.key,
    ...(n.children ?? []).map((c) => seedKeyOf(n.key, c.key)),
  ]),
);

/** The tree's node for a top-level key, or undefined when nothing in the tree carries it. */
function taxonomyNode(parentKey: string): TaxonomyNode | undefined {
  return DEFAULT_TAXONOMY.find((n) => n.key === parentKey);
}

/**
 * The name the tree gives a key, for the one thing a key cannot do: be shown.
 *
 * Read where a category has to be *created* from a rule that names a key, and by the
 * tests that state a path in the words the screen uses. Everywhere a category already
 * exists, its own name is the one to show, whatever it was seeded as: the reader
 * renamed it because they wanted to read their own word.
 *
 * Total, and it throws rather than answering nothing: every caller comes here holding a
 * key the tree gave it, so a key with no name is a tree and a ruleset that have fallen
 * out of step, not an input to accept. Answering a fallback name there would file the
 * reader's operations under a category nobody wrote, in silence.
 */
export function defaultName(parentKey: string, childKey?: string): string {
  const node = taxonomyNode(parentKey);
  const name = childKey ? node?.children?.find((c) => c.key === childKey)?.name : node?.name;
  if (name === undefined) {
    throw new Error(`No default category carries the seed key ${seedKeyOf(parentKey, childKey)}`);
  }
  return name;
}

/**
 * Enough of Prisma to write the tree, so the two callers that seed it, a fresh
 * account and the demonstration one, lay down the same categories from the same
 * list rather than each carrying its own copy of it.
 */
interface CategoryWriter {
  createMany(args: {
    data: { userId: string; name: string; parentId?: string | null; seedKey?: string | null }[];
    skipDuplicates?: boolean;
  }): Promise<unknown>;
  findMany(args: {
    where: { userId: string; parentId: null };
    select: { id: true; name: true; seedKey: true };
  }): Promise<{ id: string; name: string; seedKey: string | null }[]>;
}

/**
 * Writes the default tree for a user, parents first so the children have an id to
 * hang from. Two round trips, never more: the parents go down in one `createMany`,
 * are read back once to learn their ids, and every child of every parent goes down
 * in the second.
 *
 * It only ever creates. Nothing here reads, renames or removes a category the
 * account already has, which is what lets an account seeded with the older flat
 * names keep them untouched.
 */
export async function seedDefaultCategories(
  category: CategoryWriter,
  userId: string,
): Promise<void> {
  await category.createMany({
    data: DEFAULT_TAXONOMY.map((node) => ({
      userId,
      name: node.name,
      parentId: null,
      seedKey: node.key,
    })),
    skipDuplicates: true,
  });
  const parents = await category.findMany({
    where: { userId, parentId: null },
    select: { id: true, name: true, seedKey: true },
  });
  // Read back by key and not by name, which is the whole point of the key: this same
  // function runs against an account that already carries part of the tree, and one of
  // those parents may have been renamed since it was written.
  const idByKey = new Map(parents.filter((p) => p.seedKey).map((p) => [p.seedKey!, p.id]));
  const children = DEFAULT_TAXONOMY.flatMap((node) =>
    (node.children ?? []).map((child) => ({
      userId,
      name: child.name,
      parentId: idByKey.get(node.key),
      seedKey: seedKeyOf(node.key, child.key),
    })),
  ).filter((c): c is { userId: string; name: string; parentId: string; seedKey: string } =>
    Boolean(c.parentId),
  );
  if (children.length > 0) await category.createMany({ data: children, skipDuplicates: true });
}
