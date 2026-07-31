/**
 * Deterministic: categorize bank operations by keyword / merchant name.
 *
 * No AI call. The label is normalized (uppercased, accents stripped) then
 * matched, in order, against the rules below. The FIRST rule that matches wins,
 * so order matters (specific cases first, e.g. "UBER EATS" before the "UBER"
 * transport rule, or "AMAZON PRIME" before "AMAZON" purchases).
 *
 * Category names must match either the default seed categories (see
 * categories.service.ts) or the categories created on demand by the
 * categorization: "Restauration", "Achats", "Retraits" and "Informatique".
 *
 * Ruleset intentionally exported and readable: adding a merchant = adding a
 * pattern in the right group.
 */

interface CategoryRule {
  category: string;
  patterns: RegExp[];
}

/** Uppercase + strip accents for robust matching. */
export function normalizeLabel(label: string): string {
  return label.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

/** @contract The rule table this module applies, kept exported as its readable contract. */
export const CATEGORY_RULES: CategoryRule[] = [
  // Cash withdrawals (first of all: a "RETRAIT DAB ... CARREFOUR" is still a withdrawal).
  {
    category: 'Retraits',
    patterns: [/\bRETRAIT\b/, /\bDAB\b/],
  },

  // Taxes, duties, mandatory contributions.
  {
    category: 'Impôts & taxes',
    patterns: [
      /\bIMPOT/,
      /\bDGFIP\b/,
      /DIRECTION GENERALE DES FIN/,
      /FINANCES PUBLIQU/,
      /TRESOR PUBLIC/,
      /\bURSSAF\b/,
      /\bTAXE/,
      /\bAMENDE/,
      /\bANTAI\b/,
    ],
  },

  // Housing: rent, energy, water, building management.
  {
    category: 'Logement',
    patterns: [
      /\bLOYER/,
      /\bEDF\b/,
      /ELECTRICITE DE FRANCE/,
      /\bENGIE\b/,
      /\bENEDIS\b/,
      /\bVEOLIA\b/,
      /\bSUEZ\b/,
      /EAU DE PARIS/,
      /\bSYNDIC/,
      /FONCIA/,
    ],
  },

  // Restauration (before Transport to catch "UBER EATS", before Alimentation).
  {
    category: 'Restauration',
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

  // Transport: train, metro, fuel, tolls, ride-hailing, flights, parking.
  {
    category: 'Transport',
    patterns: [
      /\bSNCF/,
      /\bNAVIGO\b/,
      /COMUTITRES/,
      /\bRATP\b/,
      /\bUBER\b/,
      /\bKAPTEN\b/,
      /HEETCH/,
      /TAXIFY/,
      /\bBOLT\b/,
      /BLABLACAR/,
      /\bVELIB\b/,
      /\bLIME\b/,
      /\bSANEF\b/,
      /AUTOROUTE/,
      /\bTOTAL\b/,
      /TOTALENERGIES/,
      /\bESSO\b/,
      /\bSHELL\b/,
      /\bESSENCE\b/,
      /\bBP\b/,
      /\bVUELING\b/,
      /TRANSAVIA/,
      /AIR FRANCE/,
      /\bKEOLIS\b/,
      /\bINDIGO\b/,
      /HORODAT/,
      /STATIOMT/,
    ],
  },

  // Groceries / food (supermarkets, grocery stores).
  {
    category: 'Alimentation',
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
    category: 'Santé',
    patterns: [
      /PHARMACIE/,
      /DOCTOLIB/,
      /DENTAIRE/,
      /DENTISTE/,
      /MEDECIN/,
      /MEDICAL/,
      /LABORATOIRE/,
      /\bLABO\b/,
      /MUTUELLE/,
      /OPTICIEN/,
      /\bKINE\b/,
      /HOPITAL/,
      /CLINIQUE/,
      /INFIRMIER/,
    ],
  },

  // Subscriptions (streaming, telecom, video games, sport). Before "Achats" to
  // catch "AMAZON PRIME" before the generic "AMAZON".
  {
    category: 'Abonnements',
    patterns: [
      /NETFLIX/,
      /SPOTIFY/,
      /DISNEY/,
      /FREE MOBILE/,
      /FREE TELECOM/,
      /\bSFR\b/,
      /\bORANGE\b/,
      /BOUYGUES/,
      /\bADOBE\b/,
      /BLIZZARD/,
      /ACTIVISION/,
      /\bSTEAM/,
      /GITHUB/,
      /EPIC GAMES/,
      /INSTANT GAMING/,
      /\bKINGUIN/,
      /SHOPIFY/,
      /AMAZON PRIME/,
      /PRIME VIDEO/,
      /\bICLOUD\b/,
      /APPLE\.COM/,
      /MICROSOFT/,
      /PLAYSTATION/,
      /NINTENDO/,
      /YOUTUBE/,
      /\bFITNESS\b/,
      /GRAND CERF/,
      /BASIC ?FIT/,
      /SPORTS? CLUB/,
      /CMG SPORTS/,
      /\bGYM\b/,
    ],
  },

  // IT / cloud: hosting, servers, seedbox, dev subscriptions.
  // Before "Achats" to catch "AMAZON WEB SERVICES" before the generic "AMAZON".
  {
    category: 'Informatique',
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

  // Purchases (e-commerce, fashion, DIY, tech, decor).
  {
    category: 'Achats',
    patterns: [
      /AMAZON/,
      /\bAMZN\b/,
      /\bFNAC/,
      /\bDARTY/,
      /LEROY MERLIN/,
      /\bADEO/,
      /DECATHLON/,
      /\bZARA\b/,
      /\bIKEA\b/,
      /CULTURA/,
      /\bGIFI\b/,
      /\bACTION\b/,
      /BRICORAMA/,
      /UNIQLO/,
      /ZALANDO/,
      /SEPHORA/,
      /\bKIABI/,
      /PRIMARK/,
      /ALIEXPRESS/,
      /\bEBAY\b/,
      /VINTED/,
      /\bETSY/,
      /MICROMANIA/,
      /\bLEGO\b/,
      /\bPUMA\b/,
      /SHEIN/,
      /PAYPAL/,
    ],
  },

  // Leisure (cinema, ticketing, parks, culture, outings).
  {
    category: 'Loisirs',
    patterns: [
      /\bPATHE\b/,
      /GAUMONT/,
      /\bCGR\b/,
      /\bUGC\b/,
      /CINEMA/,
      /TICKETMASTER/,
      /WEEZEVENT/,
      /\bFEVER/,
      /EUROPA[ -]?PARK/,
      /DISNEYLAND/,
      /\bMUSEE/,
      /CONCERT/,
      /THEATRE/,
      /SPECTACLE/,
      /BILLETTERIE/,
    ],
  },

  // Income (salary, benefits). Careful: we only map sources we are sure about,
  // leaving ambiguous refunds uncategorized rather than misclassified.
  {
    category: 'Revenus',
    patterns: [/SALAIRE/, /\bPAIE\b/, /POLE EMPLOI/, /\bCAF\b/],
  },

  // Savings & investment (transfers to brokers, crypto, assurance-vie).
  {
    category: 'Épargne & investissement',
    patterns: [
      /KRAKEN/,
      /COINBASE/,
      /BINANCE/,
      /PARQUET DIRECT/,
      /SPIRICA/,
      /GENERALI VIE/,
      /LINXEA/,
      /PREMIERE BRIQUE/,
      /\bCNP EV\b/,
    ],
  },
];

/** Returns the category name of the first matching rule, else null. */
export function matchCategory(label: string): string | null {
  const normalized = normalizeLabel(label);
  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((p) => p.test(normalized))) return rule.category;
  }
  return null;
}
