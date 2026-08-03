/**
 * Deterministic: categorize bank operations by keyword / merchant name.
 *
 * No AI call. The label is normalized (uppercased, accents stripped) then
 * matched, in order, against the rules below. The FIRST rule that matches wins,
 * so order matters (specific cases first, e.g. "UBER EATS" before the "UBER"
 * transport rule, or "AMAZON PRIME" before "AMAZON" purchases).
 *
 * Every rule names a category of the default tree (see default-taxonomy.ts), by its
 * parent and, where the merchant says which one, by the child under it. A rule that
 * stops at the parent is not a rule left half-done: an operation filed under the
 * parent alone is exactly the "other" case, which is why the tree carries no
 * "Autres" child.
 *
 * The thirteen names this table used to give were the flat ten plus four the
 * categorization invented on the spot ("Restauration", "Achats", "Retraits",
 * "Informatique"). Ten of the thirteen name nothing in the tree, and an eleventh,
 * "Alimentation", is a child now and so is no longer a top-level name the resolver
 * would find: 178 of the 206 patterns pointed at a category a new account no longer
 * has, and each of them would have had one created, off-tree, on first use.
 *
 * Ruleset intentionally exported and readable: adding a merchant = adding a
 * pattern in the right group.
 *
 * The label is not the only thing read: a rule that names one of the tree's income
 * families is also held to the sign of the amount, which no pattern can express. See
 * `matchCategory` at the bottom of this file.
 */

import { INCOME_CATEGORIES } from '../categories/default-taxonomy';

/** The category a rule files an operation under: a parent, and a child when known. */
export interface CategoryTarget {
  parent: string;
  child?: string;
}

export interface CategoryRule extends CategoryTarget {
  patterns: RegExp[];
}

/** Uppercase + strip accents for robust matching. */
export function normalizeLabel(label: string): string {
  return label.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

export const CATEGORY_RULES: CategoryRule[] = [
  // Cash withdrawals (first of all: a "RETRAIT DAB ... CARREFOUR" is still a
  // withdrawal). A means of payment, not a nature of spending, hence the parent.
  {
    parent: 'Mouvements internes',
    child: "Retrait d'espèces",
    patterns: [/\bRETRAIT\b/, /\bDAB\b/],
  },

  // Taxes, duties, mandatory contributions.
  {
    parent: 'Auto et moto',
    child: 'Contraventions',
    patterns: [/\bAMENDE/, /\bANTAI\b/],
  },
  {
    parent: 'Impôts et taxes',
    child: 'Cotisations sociales',
    patterns: [/\bURSSAF\b/],
  },
  {
    parent: 'Impôts et taxes',
    patterns: [
      /\bIMPOT/,
      /\bDGFIP\b/,
      /DIRECTION GENERALE DES FIN/,
      /FINANCES PUBLIQU/,
      /TRESOR PUBLIC/,
      /\bTAXE/,
    ],
  },

  // Housing: rent, energy, water, building management.
  {
    parent: 'Logement',
    child: 'Loyer et charges',
    patterns: [/\bLOYER/, /\bSYNDIC/, /FONCIA/],
  },
  {
    parent: 'Logement',
    child: 'Énergie',
    patterns: [/\bEDF\b/, /ELECTRICITE DE FRANCE/, /\bENGIE\b/, /\bENEDIS\b/],
  },
  {
    parent: 'Logement',
    child: 'Eau',
    patterns: [/\bVEOLIA\b/, /\bSUEZ\b/, /EAU DE PARIS/],
  },

  // Eating out (before Transport to catch "UBER EATS", before groceries).
  {
    parent: 'Loisirs et sorties',
    child: 'Restaurants et bars',
    patterns: [
      /UBER[ *_A-Z]*EATS/,
      /DELIVEROO/,
      /JUST ?EAT/,
      /FRICHTI/,
      /\bMCDO/,
      /MC ?DONALD/,
      /\bKFC\b/,
      /BURGER KING/,
      /\bSUBWAY\b/,
      /\bPIZZA/,
      /SUSHI/,
      /\bRAMEN\b/,
      /BOULANGERIE/,
      /STARBUCKS/,
      /BRASSERIE/,
      /MICROBRASSERIE/,
      /RESTAURANT/,
      /\bTACOS\b/,
      /\bBAGEL/,
      /CREPERIE/,
      /NINKASI/,
      /\bGELATO\b/,
      /\bIVS FRANCE/,
    ],
  },

  // Getting about: public transport, long distance, ride-hailing, then the car
  // itself (fuel, tolls, parking), which the tree keeps apart from the journey.
  {
    parent: 'Voyages et transports',
    child: 'Transports quotidiens',
    patterns: [/\bNAVIGO\b/, /COMUTITRES/, /\bRATP\b/, /\bKEOLIS\b/, /\bVELIB\b/, /\bLIME\b/],
  },
  {
    parent: 'Voyages et transports',
    child: 'Transports longue distance',
    patterns: [/\bSNCF/, /BLABLACAR/, /\bVUELING\b/, /TRANSAVIA/, /AIR FRANCE/],
  },
  {
    parent: 'Voyages et transports',
    child: 'Taxis',
    patterns: [/\bUBER\b/, /\bKAPTEN\b/, /HEETCH/, /TAXIFY/, /\bBOLT\b/],
  },
  {
    parent: 'Auto et moto',
    child: 'Carburant',
    patterns: [/\bTOTAL\b/, /TOTALENERGIES/, /\bESSO\b/, /\bSHELL\b/, /\bESSENCE\b/, /\bBP\b/],
  },
  {
    parent: 'Auto et moto',
    child: 'Péages',
    patterns: [/\bSANEF\b/, /AUTOROUTE/],
  },
  {
    parent: 'Auto et moto',
    child: 'Parking',
    patterns: [/\bINDIGO\b/, /HORODAT/, /STATIOMT/],
  },

  // Groceries / food (supermarkets, grocery stores).
  {
    parent: 'Vie quotidienne',
    child: 'Alimentation',
    patterns: [
      /CARREFOUR/,
      /CARREFCITY/,
      /\bLECLERC\b/,
      /MONOPRIX/,
      /FRANPRIX/,
      /\bLIDL\b/,
      /\bAUCHAN\b/,
      /INTERMARCHE/,
      /\bPICARD/,
      /BIOCOOP/,
      /\bCOSTCO/,
      /SUPER U\b/,
      /\bG20\b/,
      /GRAND FRAIS/,
      /\bNETTO\b/,
      /PETIT CASINO/,
      /TANG FRERES/,
      /PROXY DELHAIZE/,
      /\bCOURSES\b/,
    ],
  },

  // Health.
  {
    parent: 'Santé',
    child: 'Pharmacie et laboratoire',
    patterns: [/PHARMACIE/, /LABORATOIRE/, /\bLABO\b/],
  },
  {
    parent: 'Santé',
    child: 'Complémentaire santé',
    patterns: [/MUTUELLE/],
  },
  {
    parent: 'Santé',
    child: 'Optique et audition',
    patterns: [/OPTICIEN/],
  },
  {
    parent: 'Santé',
    child: 'Médecin et frais médicaux',
    patterns: [
      /DOCTOLIB/,
      /DENTAIRE/,
      /DENTISTE/,
      /MEDECIN/,
      /MEDICAL/,
      /\bKINE\b/,
      /HOPITAL/,
      /CLINIQUE/,
      /INFIRMIER/,
    ],
  },

  // Subscriptions, which the tree splits by what is subscribed to rather than by
  // the fact of subscribing. Before "purchases" to catch "AMAZON PRIME" before the
  // generic "AMAZON".
  {
    parent: 'Numérique',
    child: 'Contenus en ligne',
    // `DISNEY` without the exclusion caught "DISNEYLAND PARIS" here, three groups above
    // the amusement-park rule that was written for it: a day at the park was filed as a
    // streaming subscription. Made precise rather than reordered, so the park keeps its
    // place among the other outings and no later shuffle of the groups can undo the fix.
    patterns: [/NETFLIX/, /SPOTIFY/, /\bDISNEY(?!LAND)/, /AMAZON PRIME/, /PRIME VIDEO/, /YOUTUBE/],
  },
  {
    parent: 'Abonnements et téléphonie',
    child: 'Téléphonie',
    patterns: [/FREE MOBILE/, /FREE TELECOM/, /\bSFR\b/, /\bORANGE\b/, /BOUYGUES/],
  },
  {
    parent: 'Numérique',
    child: 'Logiciels et applications',
    patterns: [/\bADOBE\b/, /MICROSOFT/, /\bICLOUD\b/, /APPLE\.COM/],
  },
  {
    parent: 'Numérique',
    child: 'Jeux vidéo',
    patterns: [
      /BLIZZARD/,
      /ACTIVISION/,
      /\bSTEAM/,
      /EPIC GAMES/,
      /INSTANT GAMING/,
      /\bKINGUIN/,
      /PLAYSTATION/,
      /NINTENDO/,
    ],
  },
  {
    parent: 'Numérique',
    child: 'Hébergement et services en ligne',
    patterns: [/GITHUB/, /SHOPIFY/],
  },
  {
    parent: 'Loisirs et sorties',
    child: 'Club et association',
    patterns: [/\bFITNESS\b/, /GRAND CERF/, /BASIC ?FIT/, /SPORTS? CLUB/, /CMG SPORTS/, /\bGYM\b/],
  },

  // Hosting, servers, seedbox, dev subscriptions. Before "purchases" to catch
  // "AMAZON WEB SERVICES" before the generic "AMAZON".
  {
    parent: 'Numérique',
    child: 'Hébergement et services en ligne',
    patterns: [
      /NUAGE\.?BOX/,
      /SCALEWAY/,
      /\bOVH/,
      /NUAGEBOX/,
      /AMAZON WEB SERVICES/,
      /\bAWS\b/,
      /GOOGLE CLOUD/,
      /\bGCP\b/,
      /ORACLE CLOUD/,
      /HETZNER/,
      /SCALEWAY/,
      /DIGITAL ?OCEAN/,
      /\bVULTR\b/,
      /\bLINODE\b/,
      /HOSTINGER/,
      /CLOUDFLARE/,
    ],
  },

  // Purchases. The tree files them by what was bought, so the merchants that sell
  // one kind of thing name a child and the marketplaces that sell everything stop
  // at the parent.
  {
    parent: 'Vie quotidienne',
    child: 'Électronique et informatique',
    patterns: [/\bFNAC/, /\bDARTY/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Bricolage et jardinage',
    patterns: [/LEROY MERLIN/, /\bADEO/, /BRICORAMA/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Équipement sportif',
    patterns: [/DECATHLON/, /\bPUMA\b/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Vêtements et accessoires',
    patterns: [/\bZARA\b/, /UNIQLO/, /ZALANDO/, /\bKIABI/, /PRIMARK/, /SHEIN/, /VINTED/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Mobilier et électroménager',
    patterns: [/\bIKEA\b/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Livres, disques et jouets',
    patterns: [/CULTURA/, /MICROMANIA/, /\bLEGO\b/],
  },
  {
    parent: 'Vie quotidienne',
    child: 'Bien-être et soins',
    patterns: [/SEPHORA/],
  },
  {
    parent: 'Vie quotidienne',
    patterns: [
      /AMAZON/,
      /\bAMZN\b/,
      /\bGIFI\b/,
      /\bACTION\b/,
      /ALIEXPRESS/,
      /\bEBAY\b/,
      /\bETSY/,
      /PAYPAL/,
    ],
  },

  // Leisure (cinema, ticketing, parks, culture, outings).
  {
    parent: 'Loisirs et sorties',
    child: 'Sorties culturelles',
    patterns: [
      /\bPATHE\b/,
      /GAUMONT/,
      /\bCGR\b/,
      /\bUGC\b/,
      /CINEMA/,
      /TICKETMASTER/,
      /WEEZEVENT/,
      /\bFEVER/,
      /\bMUSEE/,
      /CONCERT/,
      /THEATRE/,
      /SPECTACLE/,
      /BILLETTERIE/,
    ],
  },
  {
    parent: 'Loisirs et sorties',
    patterns: [/EUROPA[ -]?PARK/, /DISNEYLAND/],
  },

  // Income (salary, benefits). Careful: we only map sources we are sure about,
  // leaving ambiguous refunds uncategorized rather than misclassified.
  //
  // `\bCAF\b` is the family-benefit agency, and it is also every café the banks
  // truncate: "Café de Paris" arrives as `CB CAF DE PARIS FACT`, against the agency's
  // own `VIR SEPA CAF DE PARIS`. After normalizeLabel the merchant substring is
  // character-for-character the institution's, so no pattern written on the name can
  // separate the two, and three card payments sat in the owner's income until the
  // matcher started reading the sign as well (see `matchCategory`).
  {
    parent: 'Revenus',
    child: 'Salaire',
    patterns: [/SALAIRE/, /\bPAIE\b/],
  },
  {
    parent: 'Revenus',
    child: 'Allocations et aides',
    patterns: [/POLE EMPLOI/, /\bCAF\b/],
  },

  // Savings & investment: a move, not spending, which is why the parent is one of
  // NON_EXPENSE_CATEGORIES. An exchange buys a holding, so it belongs here rather
  // than under `Numérique`, which covers games and hosting.
  {
    parent: 'Épargne et placements',
    child: 'Placements boursiers',
    patterns: [/PARQUET DIRECT/],
  },
  {
    parent: 'Épargne et placements',
    child: 'Épargne financière',
    patterns: [/SPIRICA/, /GENERALI VIE/, /LINXEA/, /\bCNP EV\b/],
  },
  {
    parent: 'Épargne et placements',
    child: 'Placements immobiliers',
    patterns: [/PREMIERE BRIQUE/],
  },
  {
    parent: 'Épargne et placements',
    child: 'Cryptoactifs',
    patterns: [/KRAKEN/, /COINBASE/, /BINANCE/],
  },
];

/**
 * The matcher, on a table given to it.
 *
 * The table is a parameter for one reason: the invariant below is a claim about every
 * income family of the tree, including the ones the shipped table names no rule for yet
 * (`Remboursements` and `Revenus du patrimoine` today). A test that could only reach
 * CATEGORY_RULES would prove it on `Revenus` and pass vacuously on the other two, which
 * is exactly the "one test on the merchant that surfaced" this exists to avoid.
 */
export function matchCategoryIn(
  rules: CategoryRule[],
  label: string,
  amount: number,
): CategoryTarget | null {
  const normalized = normalizeLabel(label);
  for (const rule of rules) {
    if (!rule.patterns.some((p) => p.test(normalized))) continue;
    // The invariant: a rule whose target is an income family never applies to money
    // leaving the account. A salary, a benefit, a pension, a bonus, a dividend, a rent
    // received: not one of them is ever paid out, so a negative amount is proof the
    // pattern caught something else, whatever the label reads like.
    //
    // `continue` rather than `return null`, so the operation is still offered to the
    // rules below: refusing one reading is not a reason to refuse every other. The café
    // reaches the end of the table and comes back uncategorized, which is where the
    // ruleset leaves everything it cannot name.
    //
    // Written `!(amount > 0)` and not `amount < 0` on purpose, so the guard fails closed:
    // `undefined` and `NaN` are refused too. The compiler already refuses a caller that
    // omits the amount, but apps/api/tsconfig.json excludes `src/**/*.test.ts`, so no
    // test file is typechecked and a suite calling `matchCategory(label)` would compile
    // nowhere and run everywhere. Fail-closed turns that into a red test instead of a
    // protection quietly lost. A 0 is refused with them, which costs nothing: an
    // operation of zero is not a benefit payment either.
    if (!(amount > 0) && INCOME_CATEGORIES.has(rule.parent)) continue;
    return rule.child ? { parent: rule.parent, child: rule.child } : { parent: rule.parent };
  }
  return null;
}

/**
 * Returns the category of the first matching rule, else null.
 *
 * `amount` is the signed amount of the operation, in its own currency, negative for
 * money out: only its sign is read. It is required and not optional, which is the whole
 * protection: an optional amount would let every caller that forgets it, and every
 * caller written after this line, silently go back to deciding on the label alone. The
 * one production caller reads it off the row it is categorizing.
 */
export function matchCategory(label: string, amount: number): CategoryTarget | null {
  return matchCategoryIn(CATEGORY_RULES, label, amount);
}
