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
 * It names them by their **seed key**, never by the French label the reader sees. A
 * rule saying `parent: 'Logement'` was a rule that broke the day the reader renamed
 * that category: the lookup found nothing under the old name, the catch-up made a
 * second `Logement` beside the renamed one and filled it, and the reader got a
 * duplicate out of asking for a rename. The key is written once, when the tree is
 * seeded, and no rename touches it.
 *
 * Every key here has to exist in the tree, at the level the rule names it, and
 * `auto-categorize.test.ts` holds that. A pattern pointing at a key the tree does not
 * carry gets a category created off-tree on first use, silently, and a key that belongs
 * to a child ("vie-quotidienne/alimentation") is not a top-level key the resolver finds.
 *
 * Ruleset intentionally exported and readable: adding a merchant = adding a
 * pattern in the right group.
 *
 * The label is not the only thing read: a rule that names one of the tree's income
 * families is also held to the sign of the amount, which no pattern can express. See
 * `matchCategory` at the bottom of this file.
 */

import { INCOME_CATEGORIES } from '../categories/default-taxonomy';

/**
 * The category a rule files an operation under: a parent, and a child when known.
 *
 * Both are seed keys of the default tree (`key` in default-taxonomy.ts), and a child is
 * its own bare key, not the `parent/child` the column stores: the pair below already
 * says which parent it is under, and composing the two is `seedKeyOf`'s job.
 */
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
    parent: 'mouvements-internes',
    child: 'retrait-d-especes',
    patterns: [/\bRETRAIT\b/, /\bDAB\b/],
  },

  // Taxes, duties, mandatory contributions.
  {
    parent: 'auto-et-moto',
    child: 'contraventions',
    patterns: [/\bAMENDE/, /\bANTAI\b/],
  },
  {
    parent: 'impots-et-taxes',
    child: 'cotisations-sociales',
    patterns: [/\bURSSAF\b/],
  },
  {
    parent: 'impots-et-taxes',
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
    parent: 'logement',
    child: 'loyer-et-charges',
    patterns: [/\bLOYER/, /\bSYNDIC/, /FONCIA/],
  },
  {
    parent: 'logement',
    child: 'energie',
    patterns: [/\bEDF\b/, /ELECTRICITE DE FRANCE/, /\bENGIE\b/, /\bENEDIS\b/],
  },
  {
    parent: 'logement',
    child: 'eau',
    patterns: [/\bVEOLIA\b/, /\bSUEZ\b/, /EAU DE PARIS/],
  },

  // Eating out (before Transport to catch "UBER EATS", before groceries).
  {
    parent: 'loisirs-et-sorties',
    child: 'restaurants-et-bars',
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
    parent: 'voyages-et-transports',
    child: 'transports-quotidiens',
    patterns: [/\bNAVIGO\b/, /COMUTITRES/, /\bRATP\b/, /\bKEOLIS\b/, /\bVELIB\b/, /\bLIME\b/],
  },
  {
    parent: 'voyages-et-transports',
    child: 'transports-longue-distance',
    patterns: [/\bSNCF/, /BLABLACAR/, /\bVUELING\b/, /TRANSAVIA/, /AIR FRANCE/],
  },
  {
    parent: 'voyages-et-transports',
    child: 'taxis',
    patterns: [/\bUBER\b/, /\bKAPTEN\b/, /HEETCH/, /TAXIFY/, /\bBOLT\b/],
  },
  {
    parent: 'auto-et-moto',
    child: 'carburant',
    patterns: [/\bTOTAL\b/, /TOTALENERGIES/, /\bESSO\b/, /\bSHELL\b/, /\bESSENCE\b/, /\bBP\b/],
  },
  {
    parent: 'auto-et-moto',
    child: 'peages',
    patterns: [/\bSANEF\b/, /AUTOROUTE/],
  },
  {
    parent: 'auto-et-moto',
    child: 'parking',
    patterns: [/\bINDIGO\b/, /HORODAT/, /STATIOMT/],
  },

  // Groceries / food (supermarkets, grocery stores).
  {
    parent: 'vie-quotidienne',
    child: 'alimentation',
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
    parent: 'sante',
    child: 'pharmacie-et-laboratoire',
    patterns: [/PHARMACIE/, /LABORATOIRE/, /\bLABO\b/],
  },
  {
    parent: 'sante',
    child: 'complementaire-sante',
    patterns: [/MUTUELLE/],
  },
  {
    parent: 'sante',
    child: 'optique-et-audition',
    patterns: [/OPTICIEN/],
  },
  {
    parent: 'sante',
    child: 'medecin-et-frais-medicaux',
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
    parent: 'numerique',
    child: 'contenus-en-ligne',
    // `DISNEY` without the exclusion caught "DISNEYLAND PARIS" here, three groups above
    // the amusement-park rule that was written for it: a day at the park was filed as a
    // streaming subscription. Made precise rather than reordered, so the park keeps its
    // place among the other outings and no later shuffle of the groups can undo the fix.
    patterns: [/NETFLIX/, /SPOTIFY/, /\bDISNEY(?!LAND)/, /AMAZON PRIME/, /PRIME VIDEO/, /YOUTUBE/],
  },
  {
    parent: 'abonnements-et-telephonie',
    child: 'telephonie',
    patterns: [/FREE MOBILE/, /FREE TELECOM/, /\bSFR\b/, /\bORANGE\b/, /BOUYGUES/],
  },
  {
    parent: 'numerique',
    child: 'logiciels-et-applications',
    patterns: [/\bADOBE\b/, /MICROSOFT/, /\bICLOUD\b/, /APPLE\.COM/],
  },
  {
    parent: 'numerique',
    child: 'jeux-video',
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
    parent: 'numerique',
    child: 'hebergement-et-services-en-ligne',
    patterns: [/GITHUB/, /SHOPIFY/],
  },
  {
    parent: 'loisirs-et-sorties',
    child: 'club-et-association',
    patterns: [/\bFITNESS\b/, /GRAND CERF/, /BASIC ?FIT/, /SPORTS? CLUB/, /CMG SPORTS/, /\bGYM\b/],
  },

  // Hosting, servers, seedbox, dev subscriptions. Before "purchases" to catch
  // "AMAZON WEB SERVICES" before the generic "AMAZON".
  {
    parent: 'numerique',
    child: 'hebergement-et-services-en-ligne',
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
    parent: 'vie-quotidienne',
    child: 'electronique-et-informatique',
    patterns: [/\bFNAC/, /\bDARTY/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'bricolage-et-jardinage',
    patterns: [/LEROY MERLIN/, /\bADEO/, /BRICORAMA/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'equipement-sportif',
    patterns: [/DECATHLON/, /\bPUMA\b/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'vetements-et-accessoires',
    patterns: [/\bZARA\b/, /UNIQLO/, /ZALANDO/, /\bKIABI/, /PRIMARK/, /SHEIN/, /VINTED/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'mobilier-et-electromenager',
    patterns: [/\bIKEA\b/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'livres-disques-et-jouets',
    patterns: [/CULTURA/, /MICROMANIA/, /\bLEGO\b/],
  },
  {
    parent: 'vie-quotidienne',
    child: 'bien-etre-et-soins',
    patterns: [/SEPHORA/],
  },
  {
    parent: 'vie-quotidienne',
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
    parent: 'loisirs-et-sorties',
    child: 'sorties-culturelles',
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
    parent: 'loisirs-et-sorties',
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
    parent: 'revenus',
    child: 'salaire',
    patterns: [/SALAIRE/, /\bPAIE\b/],
  },
  {
    parent: 'revenus',
    child: 'allocations-et-aides',
    patterns: [/POLE EMPLOI/, /\bCAF\b/],
  },

  // Savings & investment: a move, not spending, which is why the parent is one of
  // NON_EXPENSE_KEYS. An exchange buys a holding, so it belongs here rather
  // than under `Numérique`, which covers games and hosting.
  {
    parent: 'epargne-et-placements',
    child: 'placements-boursiers',
    patterns: [/PARQUET DIRECT/],
  },
  {
    parent: 'epargne-et-placements',
    child: 'epargne-financiere',
    patterns: [/SPIRICA/, /GENERALI VIE/, /LINXEA/, /\bCNP EV\b/],
  },
  {
    parent: 'epargne-et-placements',
    child: 'placements-immobiliers',
    patterns: [/PREMIERE BRIQUE/],
  },
  {
    parent: 'epargne-et-placements',
    child: 'cryptoactifs',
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
