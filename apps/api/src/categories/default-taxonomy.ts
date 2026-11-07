import { LOCALES, type Locale } from '@badlen/shared';

/** A record, so adding a `Locale` is a type error on every node rather than a half-translation. */
export type TaxonomyName = Record<Locale, string>;

/** A second-level category: the stable key it is seeded with, and the name it is shown under. */
interface TaxonomyChild {
  key: string;
  name: TaxonomyName;
}

export interface TaxonomyNode {
  /** Unique across the tree; a child is stored as `parent/child`, composed by `seedKeyOf`. */
  key: string;
  name: TaxonomyName;
  /** On income parents only, read by INCOME_CATEGORIES; their children are income by construction. */
  income?: true;
  children?: TaxonomyChild[];
}

/**
 * The two-level categories a new account is given. No catch-all: an uncategorized
 * operation already is one. Cheques, withdrawals and transfers are means of payment, so
 * they sit under `Mouvements internes`, a non-expense family like savings.
 *
 * A seeded category is the reader's data: written once in the seeding language, never
 * retranslated. Rules, guards and exclusions name it by `key`, which survives renaming;
 * changing a key is a data migration.
 */
export const DEFAULT_TAXONOMY: TaxonomyNode[] = [
  // --- Dépenses ---
  {
    key: 'abonnements-et-telephonie',
    name: { fr: 'Abonnements et téléphonie', en: 'Subscriptions and phone' },
    children: [
      {
        key: 'journaux-et-magazines',
        name: { fr: 'Journaux et magazines', en: 'Newspapers and magazines' },
      },
      {
        key: 'internet-et-television',
        name: { fr: 'Internet et télévision', en: 'Internet and television' },
      },
      { key: 'telephonie', name: { fr: 'Téléphonie', en: 'Phone' } },
    ],
  },
  {
    key: 'auto-et-moto',
    name: { fr: 'Auto et moto', en: 'Car and motorbike' },
    children: [
      { key: 'assurance', name: { fr: 'Assurance', en: 'Insurance' } },
      { key: 'carburant', name: { fr: 'Carburant', en: 'Fuel' } },
      { key: 'contraventions', name: { fr: 'Contraventions', en: 'Fines' } },
      {
        key: 'entretien-et-reparation',
        name: { fr: 'Entretien et réparation', en: 'Servicing and repairs' },
      },
      { key: 'financement', name: { fr: 'Financement', en: 'Financing' } },
      { key: 'parking', name: { fr: 'Parking', en: 'Parking' } },
      { key: 'peages', name: { fr: 'Péages', en: 'Tolls' } },
    ],
  },
  {
    key: 'cadeaux-et-solidarite',
    name: { fr: 'Cadeaux et solidarité', en: 'Gifts and giving' },
    children: [
      { key: 'dons', name: { fr: 'Dons', en: 'Donations' } },
      { key: 'cadeaux', name: { fr: 'Cadeaux', en: 'Gifts' } },
      { key: 'aide-a-un-proche', name: { fr: 'Aide à un proche', en: 'Support for a relative' } },
    ],
  },
  {
    key: 'education-et-famille',
    name: { fr: 'Éducation et famille', en: 'Education and family' },
    children: [
      { key: 'argent-de-poche', name: { fr: 'Argent de poche', en: 'Pocket money' } },
      { key: 'garde-d-enfants', name: { fr: "Garde d'enfants", en: 'Childcare' } },
      {
        key: 'etudes-et-fournitures',
        name: { fr: 'Études et fournitures', en: 'Tuition and supplies' },
      },
      { key: 'pensions-versees', name: { fr: 'Pensions versées', en: 'Maintenance paid' } },
    ],
  },
  {
    key: 'emprunts-hors-immobilier',
    name: { fr: 'Emprunts hors immobilier', en: 'Loans excluding mortgage' },
    children: [
      {
        key: 'credit-a-la-consommation',
        name: { fr: 'Crédit à la consommation', en: 'Consumer credit' },
      },
      { key: 'pret-etudiant', name: { fr: 'Prêt étudiant', en: 'Student loan' } },
    ],
  },
  {
    key: 'frais-professionnels',
    name: { fr: 'Frais professionnels', en: 'Work expenses' },
  },
  {
    key: 'impots-et-taxes',
    name: { fr: 'Impôts et taxes', en: 'Taxes and contributions' },
    children: [
      { key: 'csg-et-crds', name: { fr: 'CSG et CRDS', en: 'CSG and CRDS' } },
      { key: 'impot-sur-le-revenu', name: { fr: 'Impôt sur le revenu', en: 'Income tax' } },
      {
        key: 'impot-sur-la-fortune-immobiliere',
        name: { fr: 'Impôt sur la fortune immobilière', en: 'Property wealth tax' },
      },
      { key: 'taxe-d-habitation', name: { fr: "Taxe d'habitation", en: 'Residence tax' } },
      { key: 'taxe-fonciere', name: { fr: 'Taxe foncière', en: 'Property tax' } },
      {
        key: 'cotisations-sociales',
        name: { fr: 'Cotisations sociales', en: 'Social contributions' },
      },
    ],
  },
  {
    key: 'logement',
    name: { fr: 'Logement', en: 'Housing' },
    children: [
      { key: 'loyer-et-charges', name: { fr: 'Loyer et charges', en: 'Rent and service charges' } },
      { key: 'emprunt-immobilier', name: { fr: 'Emprunt immobilier', en: 'Mortgage' } },
      { key: 'assurance-habitation', name: { fr: 'Assurance habitation', en: 'Home insurance' } },
      { key: 'eau', name: { fr: 'Eau', en: 'Water' } },
      { key: 'energie', name: { fr: 'Énergie', en: 'Energy' } },
      {
        key: 'travaux-et-entretien',
        name: { fr: 'Travaux et entretien', en: 'Repairs and maintenance' },
      },
      { key: 'services-a-domicile', name: { fr: 'Services à domicile', en: 'Home services' } },
      { key: 'frais-exceptionnels', name: { fr: 'Frais exceptionnels', en: 'One-off costs' } },
    ],
  },
  {
    key: 'loisirs-et-sorties',
    name: { fr: 'Loisirs et sorties', en: 'Leisure and going out' },
    children: [
      {
        key: 'restaurants-et-bars',
        name: { fr: 'Restaurants et bars', en: 'Restaurants and bars' },
      },
      {
        key: 'sorties-culturelles',
        name: { fr: 'Sorties culturelles', en: 'Culture and entertainment' },
      },
      {
        key: 'club-et-association',
        name: { fr: 'Club et association', en: 'Clubs and memberships' },
      },
      { key: 'jeux-et-paris', name: { fr: 'Jeux et paris', en: 'Gambling and betting' } },
    ],
  },
  {
    key: 'numerique',
    name: { fr: 'Numérique', en: 'Digital' },
    children: [
      { key: 'jeux-video', name: { fr: 'Jeux vidéo', en: 'Video games' } },
      {
        key: 'logiciels-et-applications',
        name: { fr: 'Logiciels et applications', en: 'Software and apps' },
      },
      {
        key: 'hebergement-et-services-en-ligne',
        name: { fr: 'Hébergement et services en ligne', en: 'Hosting and online services' },
      },
      { key: 'contenus-en-ligne', name: { fr: 'Contenus en ligne', en: 'Online content' } },
    ],
  },
  {
    key: 'sante',
    name: { fr: 'Santé', en: 'Health' },
    children: [
      {
        key: 'medecin-et-frais-medicaux',
        name: { fr: 'Médecin et frais médicaux', en: 'Doctors and medical fees' },
      },
      {
        key: 'pharmacie-et-laboratoire',
        name: { fr: 'Pharmacie et laboratoire', en: 'Pharmacy and lab tests' },
      },
      { key: 'complementaire-sante', name: { fr: 'Complémentaire santé', en: 'Health insurance' } },
      {
        key: 'optique-et-audition',
        name: { fr: 'Optique et audition', en: 'Optical and hearing' },
      },
    ],
  },
  {
    key: 'services-financiers-et-professionnels',
    name: {
      fr: 'Services financiers et professionnels',
      en: 'Financial and professional services',
    },
    children: [
      { key: 'frais-bancaires', name: { fr: 'Frais bancaires', en: 'Bank charges' } },
      {
        key: 'services-professionnels',
        name: { fr: 'Services professionnels', en: 'Professional services' },
      },
      {
        key: 'transfert-d-argent-a-l-etranger',
        name: { fr: "Transfert d'argent à l'étranger", en: 'Money transfers abroad' },
      },
    ],
  },
  {
    key: 'vie-quotidienne',
    name: { fr: 'Vie quotidienne', en: 'Everyday spending' },
    children: [
      { key: 'alimentation', name: { fr: 'Alimentation', en: 'Groceries' } },
      {
        key: 'vetements-et-accessoires',
        name: { fr: 'Vêtements et accessoires', en: 'Clothing and accessories' },
      },
      { key: 'bien-etre-et-soins', name: { fr: 'Bien-être et soins', en: 'Personal care' } },
      {
        key: 'mobilier-et-electromenager',
        name: { fr: 'Mobilier et électroménager', en: 'Furniture and appliances' },
      },
      {
        key: 'electronique-et-informatique',
        name: { fr: 'Électronique et informatique', en: 'Electronics and computing' },
      },
      {
        key: 'bricolage-et-jardinage',
        name: { fr: 'Bricolage et jardinage', en: 'DIY and gardening' },
      },
      { key: 'animaux', name: { fr: 'Animaux', en: 'Pets' } },
      {
        key: 'livres-disques-et-jouets',
        name: { fr: 'Livres, disques et jouets', en: 'Books, music and toys' },
      },
      { key: 'equipement-sportif', name: { fr: 'Équipement sportif', en: 'Sports equipment' } },
      {
        key: 'pressing-et-laverie',
        name: { fr: 'Pressing et laverie', en: 'Dry cleaning and laundry' },
      },
      { key: 'tabac', name: { fr: 'Tabac', en: 'Tobacco' } },
    ],
  },
  {
    key: 'voyages-et-transports',
    name: { fr: 'Voyages et transports', en: 'Travel and transport' },
    children: [
      {
        key: 'transports-quotidiens',
        name: { fr: 'Transports quotidiens', en: 'Everyday transport' },
      },
      {
        key: 'transports-longue-distance',
        name: { fr: 'Transports longue distance', en: 'Long-distance travel' },
      },
      { key: 'taxis', name: { fr: 'Taxis', en: 'Taxis' } },
      { key: 'hebergement', name: { fr: 'Hébergement', en: 'Accommodation' } },
      { key: 'location-de-vehicule', name: { fr: 'Location de véhicule', en: 'Car hire' } },
      { key: 'agence-de-voyages', name: { fr: 'Agence de voyages', en: 'Travel agency' } },
    ],
  },
  // --- Recettes ---
  {
    key: 'revenus',
    name: { fr: 'Revenus', en: 'Income' },
    income: true,
    children: [
      { key: 'salaire', name: { fr: 'Salaire', en: 'Salary' } },
      {
        key: 'revenus-independants',
        name: { fr: 'Revenus indépendants', en: 'Self-employed income' },
      },
      { key: 'primes-et-bonus', name: { fr: 'Primes et bonus', en: 'Bonuses' } },
      {
        key: 'allocations-et-aides',
        name: { fr: 'Allocations et aides', en: 'Benefits and allowances' },
      },
      { key: 'pensions-recues', name: { fr: 'Pensions reçues', en: 'Pensions received' } },
    ],
  },
  {
    key: 'revenus-du-patrimoine',
    name: { fr: 'Revenus du patrimoine', en: 'Investment income' },
    income: true,
    children: [
      { key: 'loyers-percus', name: { fr: 'Loyers perçus', en: 'Rent received' } },
      {
        key: 'dividendes-et-coupons',
        name: { fr: 'Dividendes et coupons', en: 'Dividends and coupons' },
      },
      { key: 'interets', name: { fr: 'Intérêts', en: 'Interest' } },
      { key: 'plus-values-realisees', name: { fr: 'Plus-values réalisées', en: 'Realised gains' } },
    ],
  },
  {
    key: 'remboursements',
    name: { fr: 'Remboursements', en: 'Refunds' },
    income: true,
    children: [
      {
        key: 'remboursement-de-sante',
        name: { fr: 'Remboursement de santé', en: 'Medical refunds' },
      },
      {
        key: 'remboursement-de-frais',
        name: { fr: 'Remboursement de frais', en: 'Expense refunds' },
      },
      {
        key: 'remboursement-entre-particuliers',
        name: { fr: 'Remboursement entre particuliers', en: 'Refunds from individuals' },
      },
    ],
  },
  // --- Ni dépense ni recette ---
  {
    key: 'epargne-et-placements',
    name: { fr: 'Épargne et placements', en: 'Savings and investments' },
    children: [
      { key: 'epargne-bancaire', name: { fr: 'Épargne bancaire', en: 'Bank savings' } },
      { key: 'epargne-financiere', name: { fr: 'Épargne financière', en: 'Financial savings' } },
      {
        key: 'placements-boursiers',
        name: { fr: 'Placements boursiers', en: 'Stock market investments' },
      },
      {
        key: 'placements-immobiliers',
        name: { fr: 'Placements immobiliers', en: 'Property investments' },
      },
      // A holding bought, not a digital service, so not under `Numérique`.
      { key: 'cryptoactifs', name: { fr: 'Cryptoactifs', en: 'Crypto-assets' } },
    ],
  },
  {
    key: 'mouvements-internes',
    name: { fr: 'Mouvements internes', en: 'Internal transfers' },
    children: [
      {
        key: 'virement-entre-mes-comptes',
        name: { fr: 'Virement entre mes comptes', en: 'Transfer between my accounts' },
      },
      { key: 'retrait-d-especes', name: { fr: "Retrait d'espèces", en: 'Cash withdrawal' } },
      { key: 'cheque', name: { fr: 'Chèque', en: 'Cheque' } },
      {
        key: 'carte-a-debit-differe',
        name: { fr: 'Carte à débit différé', en: 'Deferred debit card' },
      },
      { key: 'solde-initial', name: { fr: 'Solde initial', en: 'Opening balance' } },
    ],
  },
];

/** The two families that are movement, not consumption, by key so a rename changes nothing. */
export const NON_EXPENSE_KEYS = new Set(['epargne-et-placements', 'mouvements-internes']);

/**
 * Those families' keys and their children's, so a child left at the root by its parent's
 * deletion still answers.
 */
const NON_EXPENSE_SEED_KEYS = new Set(
  DEFAULT_TAXONOMY.filter((n) => NON_EXPENSE_KEYS.has(n.key)).flatMap((n) => [
    n.key,
    ...(n.children ?? []).map((c) => seedKeyOf(n.key, c.key)),
  ]),
);

// The same families by name, for accounts no key has reached yet: dropping a name here
// would move years of transfers into their owner's spending overnight.
export const NON_EXPENSE_CATEGORIES = new Set([
  'Épargne et placements',
  'Mouvements internes',
  'Virements internes',
  'Épargne & investissement',
]);

/**
 * Is this top-level category a move rather than spending? Key first, then name. Not also a
 * Prisma `where`: that would be half the rule, and would drift.
 */
export function isNonExpense(
  category: { name: string; seedKey?: string | null } | null | undefined,
): boolean {
  if (!category) return false;
  if (category.seedKey && NON_EXPENSE_SEED_KEYS.has(category.seedKey)) return true;
  return NON_EXPENSE_CATEGORIES.has(category.name);
}

/**
 * Income families by parent key, derived from the `income` markers. A sign guard for the
 * ruleset; never merge with NON_EXPENSE_KEYS, whose families run in both directions.
 */
export const INCOME_CATEGORIES = new Set(
  DEFAULT_TAXONOMY.filter((n) => n.income).map((n) => n.key),
);

/**
 * Every second-level name in every language, for the `sub_category` achievement, which
 * tells a made category from a given one by name: a renamed default counts as made.
 */
export const DEFAULT_SUB_CATEGORY_NAMES = DEFAULT_TAXONOMY.flatMap((n) =>
  (n.children ?? []).flatMap((c) => LOCALES.map((locale) => c.name[locale])),
);

/** Qualified, since bare child keys repeat across parents (`Assurance`). */
export function seedKeyOf(parentKey: string, childKey?: string): string {
  return childKey ? `${parentKey}/${childKey}` : parentKey;
}

/** Every key as stored, to check one arriving in a backup file. */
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
 * The default name of a key, to create a category from a rule. No default language, and it
 * throws on an unknown key: a fallback name would file operations under nobody's category.
 */
export function defaultName(locale: Locale, parentKey: string, childKey?: string): string {
  const node = taxonomyNode(parentKey);
  const name = childKey ? node?.children?.find((c) => c.key === childKey)?.name : node?.name;
  if (name === undefined) {
    throw new Error(`No default category carries the seed key ${seedKeyOf(parentKey, childKey)}`);
  }
  return name[locale];
}

/** Enough of Prisma for both seeders, a new account and the demo, to share one tree. */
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
 * Writes the default tree in two round trips, parents first. Only ever creates, so an
 * existing tree is left untouched; `locale` fixes its language for good.
 */
export async function seedDefaultCategories(
  category: CategoryWriter,
  userId: string,
  locale: Locale,
): Promise<void> {
  await category.createMany({
    data: DEFAULT_TAXONOMY.map((node) => ({
      userId,
      name: node.name[locale],
      parentId: null,
      seedKey: node.key,
    })),
    skipDuplicates: true,
  });
  const parents = await category.findMany({
    where: { userId, parentId: null },
    select: { id: true, name: true, seedKey: true },
  });
  // By key: a parent already present may have been renamed.
  const idByKey = new Map(parents.filter((p) => p.seedKey).map((p) => [p.seedKey!, p.id]));
  const children = DEFAULT_TAXONOMY.flatMap((node) =>
    (node.children ?? []).map((child) => ({
      userId,
      name: child.name[locale],
      parentId: idByKey.get(node.key),
      seedKey: seedKeyOf(node.key, child.key),
    })),
  ).filter((c): c is { userId: string; name: string; parentId: string; seedKey: string } =>
    Boolean(c.parentId),
  );
  if (children.length > 0) await category.createMany({ data: children, skipDuplicates: true });
}
