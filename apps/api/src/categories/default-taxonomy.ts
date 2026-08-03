/**
 * The categories a new account is given, on two levels.
 *
 * Established with the owner from the taxonomy his bank exports, normalized: the
 * "X - Others" suffix under every parent is gone (an operation filed under the
 * parent alone *is* the "other" case, and a flat export was the only reason to
 * spell it), the explanatory parentheses are gone from the names (a name is read on
 * every row, every dropdown and every legend; a definition belongs in a tooltip),
 * and the spellings are unified on "et" rather than "&" or "/", with a single
 * leading capital.
 *
 * There is no catch-all category, and that is the same decision one step further: an
 * operation with no category at all already *is* the catch-all, and the breakdown and
 * the budget both already name that bucket "Non catégorisé". Seeding a category under
 * that name would have put two identical lines in front of the reader, one holding
 * what was filed nowhere and one holding what was filed there on purpose.
 *
 * Cheques, cash withdrawals and transfers sit under `Mouvements internes` because
 * they are means of payment, not natures of spending: a cheque pays a plumber as
 * readily as a gift. Putting money on a savings book is a move, not a purchase, so
 * `Épargne et placements` is not an expense either; both parents are named in
 * NON_EXPENSE_CATEGORIES.
 *
 * The names are French literals, like the ten flat ones they replace: a category is
 * the reader's data, not the product's wording, and it is displayed in whatever
 * language it was created in (see the SYNTHETIC_LABELS note in budget.service.ts).
 *
 * The order below is the one the taxonomy was agreed in, and it is deliberate:
 * spending first, then income, then the moves that are neither. `list()` sorts by
 * name, so the screen does not show it; the seeding still writes it, so a display
 * that wants it later has it.
 */
interface TaxonomyNode {
  name: string;
  /**
   * Set on the parents of the "Recettes" section below, so the section survives as data
   * and not only as the comment that opens it. Read by INCOME_CATEGORIES, which the
   * keyword ruleset consults before it files anything under one of these names.
   *
   * Only the parents carry it: a rule always names a parent, and every child of an
   * income parent is income by construction, so marking the leaves too would be a
   * second list of the same fact.
   */
  income?: true;
  children?: string[];
}

export const DEFAULT_TAXONOMY: TaxonomyNode[] = [
  // --- Dépenses ---
  {
    name: 'Abonnements et téléphonie',
    children: ['Journaux et magazines', 'Internet et télévision', 'Téléphonie'],
  },
  {
    name: 'Auto et moto',
    children: [
      'Assurance',
      'Carburant',
      'Contraventions',
      'Entretien et réparation',
      'Financement',
      'Parking',
      'Péages',
    ],
  },
  { name: 'Cadeaux et solidarité', children: ['Dons', 'Cadeaux', 'Aide à un proche'] },
  {
    name: 'Éducation et famille',
    children: ['Argent de poche', "Garde d'enfants", 'Études et fournitures', 'Pensions versées'],
  },
  { name: 'Emprunts hors immobilier', children: ['Crédit à la consommation', 'Prêt étudiant'] },
  { name: 'Frais professionnels' },
  {
    name: 'Impôts et taxes',
    children: [
      'CSG et CRDS',
      'Impôt sur le revenu',
      'Impôt sur la fortune immobilière',
      "Taxe d'habitation",
      'Taxe foncière',
      'Cotisations sociales',
    ],
  },
  {
    name: 'Logement',
    children: [
      'Loyer et charges',
      'Emprunt immobilier',
      'Assurance habitation',
      'Eau',
      'Énergie',
      'Travaux et entretien',
      'Services à domicile',
      'Frais exceptionnels',
    ],
  },
  {
    name: 'Loisirs et sorties',
    children: [
      'Restaurants et bars',
      'Sorties culturelles',
      'Club et association',
      'Jeux et paris',
    ],
  },
  {
    name: 'Numérique',
    children: [
      'Jeux vidéo',
      'Logiciels et applications',
      'Hébergement et services en ligne',
      'Contenus en ligne',
    ],
  },
  {
    name: 'Santé',
    children: [
      'Médecin et frais médicaux',
      'Pharmacie et laboratoire',
      'Complémentaire santé',
      'Optique et audition',
    ],
  },
  {
    name: 'Services financiers et professionnels',
    children: ['Frais bancaires', 'Services professionnels', "Transfert d'argent à l'étranger"],
  },
  {
    name: 'Vie quotidienne',
    children: [
      'Alimentation',
      'Vêtements et accessoires',
      'Bien-être et soins',
      'Mobilier et électroménager',
      'Électronique et informatique',
      'Bricolage et jardinage',
      'Animaux',
      'Livres, disques et jouets',
      'Équipement sportif',
      'Pressing et laverie',
      'Tabac',
    ],
  },
  {
    name: 'Voyages et transports',
    children: [
      'Transports quotidiens',
      'Transports longue distance',
      'Taxis',
      'Hébergement',
      'Location de véhicule',
      'Agence de voyages',
    ],
  },

  // --- Recettes ---
  {
    name: 'Revenus',
    income: true,
    children: [
      'Salaire',
      'Revenus indépendants',
      'Primes et bonus',
      'Allocations et aides',
      'Pensions reçues',
    ],
  },
  {
    name: 'Revenus du patrimoine',
    income: true,
    children: ['Loyers perçus', 'Dividendes et coupons', 'Intérêts', 'Plus-values réalisées'],
  },
  {
    name: 'Remboursements',
    income: true,
    children: [
      'Remboursement de santé',
      'Remboursement de frais',
      'Remboursement entre particuliers',
    ],
  },

  // --- Ni dépense ni recette ---
  {
    name: 'Épargne et placements',
    children: [
      'Épargne bancaire',
      'Épargne financière',
      'Placements boursiers',
      'Placements immobiliers',
      // Buying a coin is buying an asset, so it belongs here and not under
      // `Numérique`, which covers games and hosting, not the purchase of a holding.
      'Cryptoactifs',
    ],
  },
  {
    name: 'Mouvements internes',
    children: [
      'Virement entre mes comptes',
      "Retrait d'espèces",
      'Chèque',
      'Carte à débit différé',
      'Solde initial',
    ],
  },
];

/**
 * The tree's income families, by the name of the parent.
 *
 * Money coming in, and only that: a salary, a benefit, a pension, a bonus, a dividend,
 * a rent received, a refund. None of them ever leaves the account, which is what makes
 * the set usable as a guard on the sign (see `matchCategory` in auto-categorize.ts).
 *
 * Derived from the `income` markers above rather than written out again, so a family
 * added to the "Recettes" section is protected the day it is added and cannot be
 * protected by half.
 *
 * NOT the same set as NON_EXPENSE_CATEGORIES, and the two must not be merged: that one
 * holds `Épargne et placements` and `Mouvements internes`, the third section, whose
 * whole nature is to run in both directions. Putting money on a savings book is
 * negative, taking it back off is positive, and a transfer between the reader's own
 * accounts is one of each. A sign guard built on that set would refuse every deposit
 * the ruleset files under `Épargne et placements`. The two sets are disjoint on purpose
 * and answer different questions: "is this consumption?" and "does this come in?".
 */
export const INCOME_CATEGORIES = new Set(
  DEFAULT_TAXONOMY.filter((n) => n.income).map((n) => n.name),
);

/**
 * Every name the tree hands out on the second level, in one flat list.
 *
 * Read by the `sub_category` achievement, which rewards making one and can only
 * tell a made one from a given one by its name.
 */
export const DEFAULT_SUB_CATEGORY_NAMES = DEFAULT_TAXONOMY.flatMap((n) => n.children ?? []);

/**
 * Enough of Prisma to write the tree, so the two callers that seed it, a fresh
 * account and the demonstration one, lay down the same categories from the same
 * list rather than each carrying its own copy of it.
 */
interface CategoryWriter {
  createMany(args: {
    data: { userId: string; name: string; parentId?: string | null }[];
    skipDuplicates?: boolean;
  }): Promise<unknown>;
  findMany(args: {
    where: { userId: string; parentId: null };
    select: { id: true; name: true };
  }): Promise<{ id: string; name: string }[]>;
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
    data: DEFAULT_TAXONOMY.map((node) => ({ userId, name: node.name, parentId: null })),
    skipDuplicates: true,
  });
  const parents = await category.findMany({
    where: { userId, parentId: null },
    select: { id: true, name: true },
  });
  const idByName = new Map(parents.map((p) => [p.name, p.id]));
  const children = DEFAULT_TAXONOMY.flatMap((node) =>
    (node.children ?? []).map((name) => ({ userId, name, parentId: idByName.get(node.name) })),
  ).filter((c): c is { userId: string; name: string; parentId: string } => Boolean(c.parentId));
  if (children.length > 0) await category.createMany({ data: children, skipDuplicates: true });
}
