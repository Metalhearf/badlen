/**
 * Deterministic categorization of bank operations by keyword and merchant name, with no
 * model call. The label is normalized, then matched in order against the rules below, and
 * the first rule that matches wins, so specific cases come first.
 *
 * Every rule names a category of the default tree (see default-taxonomy.ts) by its parent
 * and, where the merchant says which one, by the child under it. A rule stopping at the
 * parent is not half-done: an operation filed under the parent alone is the other case,
 * which is why the tree carries no "Autres" child.
 *
 * It names them by their seed key and never by the label the reader sees, because a rule
 * naming a category by name breaks the day the reader renames it: the lookup finds
 * nothing, and the catch-up makes a filled duplicate out of a rename. Every key has to
 * exist in the tree at the level the rule names it, or the resolver creates a category
 * off-tree on first use, silently.
 *
 * The ruleset is exported and readable on purpose: adding a merchant is adding a pattern
 * to the right group.
 *
 * The label is not the only thing read: a rule naming one of the tree's income families
 * is also held to the sign of the amount, which no pattern can express. See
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

/** The category a rule names, and the words of the label it recognised. */
export interface KeywordMatch extends CategoryTarget {
  match: string;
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
    patterns: [/\bVEOLIA\b/, /\bSUEZ\b/],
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
    patterns: [/\bFITNESS\b/, /BASIC ?FIT/, /SPORTS? CLUB/, /\bGYM\b/],
  },

  // Hosting, servers, cloud subscriptions. Before "purchases" to catch
  // "AMAZON WEB SERVICES" before the generic "AMAZON".
  {
    parent: 'numerique',
    child: 'hebergement-et-services-en-ligne',
    patterns: [
      /\bOVH/,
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

  // Income (salary, benefits). Only sources we are sure about are mapped; an ambiguous
  // refund is left uncategorized rather than misclassified.
  //
  // `\bCAF\b` is the family-benefit agency, and it is also every café the banks
  // truncate: after normalizeLabel the merchant substring is character-for-character the
  // institution's, so no pattern written on the name can separate the two. The sign is
  // what does (see `matchCategory`).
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
  //
  // The brokers, the life insurers and the lending platforms a transfer names are not
  // here: a payee reached by transfer is one firm per reader, where a card statement
  // names the shops a whole country walks into, so those operations are left for the
  // reader to file and the table carries no pattern for them.
  {
    parent: 'epargne-et-placements',
    child: 'cryptoactifs',
    patterns: [/KRAKEN/, /COINBASE/, /BINANCE/],
  },
];

/**
 * The matcher, on a table given to it. The table is a parameter because the invariant
 * below is a claim about every income family of the tree, including the ones the shipped
 * table names no rule for: a test that could only reach CATEGORY_RULES would pass
 * vacuously on those.
 */
export function matchCategoryIn(
  rules: CategoryRule[],
  label: string,
  amount: number,
): KeywordMatch | null {
  const normalized = normalizeLabel(label);
  for (const rule of rules) {
    const hit = rule.patterns.map((p) => normalized.match(p)).find(Boolean);
    if (!hit) continue;
    // The invariant: a rule whose target is an income family never applies to money
    // leaving the account. A salary, a benefit, a pension, a dividend, a rent received:
    // not one of them is ever paid out, so a negative amount is proof the pattern caught
    // something else, whatever the label reads like.
    //
    // `continue` rather than `return null`, so the operation is still offered to the rules
    // below: refusing one reading is not a reason to refuse every other.
    //
    // Written `!(amount > 0)` and not `amount < 0` so the guard fails closed on
    // `undefined` and `NaN` as well, since the API's test files escape the typecheck. A 0
    // is refused with them, which costs nothing.
    if (!(amount > 0) && INCOME_CATEGORIES.has(rule.parent)) continue;
    const match = hit[0].trim();
    return rule.child
      ? { parent: rule.parent, child: rule.child, match }
      : { parent: rule.parent, match };
  }
  return null;
}

/**
 * Returns the category of the first matching rule, else null.
 *
 * `amount` is the signed amount of the operation, negative for money out, and only its
 * sign is read. Required and not optional, which is the whole protection: an optional
 * amount would let any caller that forgets it go back to deciding on the label alone.
 */
export function matchCategory(label: string, amount: number): KeywordMatch | null {
  return matchCategoryIn(CATEGORY_RULES, label, amount);
}
