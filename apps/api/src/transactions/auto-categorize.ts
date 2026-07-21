/**
 * Déterministe: catégorisation d'opérations bancaires par mots-clés / enseignes.
 *
 * Aucun appel IA. Le libellé est normalisé (majuscules, accents retirés) puis
 * confronté, dans l'ordre, aux règles ci-dessous. La PREMIERE règle qui matche
 * gagne, donc l'ordre compte (les cas spécifiques d'abord, ex. "UBER EATS" avant
 * le "UBER" transport, ou "AMAZON PRIME" avant "AMAZON" achats).
 *
 * Les noms de catégorie doivent correspondre soit aux catégories par défaut du
 * seed (voir categories.service.ts), soit aux catégories créées au besoin par
 * la catégorisation: "Restauration", "Achats", "Retraits" et "Informatique".
 *
 * Ruleset volontairement exporté et lisible: ajouter une enseigne = ajouter un
 * motif dans le bon groupe.
 */

export interface CategoryRule {
  category: string;
  patterns: RegExp[];
}

/** Majuscules + suppression des accents pour un matching robuste. */
export function normalizeLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
}

export const CATEGORY_RULES: CategoryRule[] = [
  // Retraits d'espèces (avant tout: un "RETRAIT DAB ... CARREFOUR" reste un retrait).
  {
    category: 'Retraits',
    patterns: [/\bRETRAIT\b/, /\bDAB\b/],
  },

  // Impôts, taxes, cotisations obligatoires.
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

  // Logement: loyer, énergie, eau, syndic.
  {
    category: 'Logement',
    patterns: [
      /\bLOYER/,
      /DUPONT/,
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

  // Restauration (avant Transport pour capter "UBER EATS", avant Alimentation).
  {
    category: 'Restauration',
    patterns: [
      /UBER[ *]*EATS/,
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
      /LA BINOUZE/,
      /\bIVS FRANCE/,
      /SARL LE COMPTOIR/,
    ],
  },

  // Transport: train, métro, essence, péage, VTC, avion, parking.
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
      /BOUQUET LIBERTE/,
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

  // Courses / alimentation (supermarchés, épiceries).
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

  // Santé.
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

  // Abonnements (streaming, télécom, jeux vidéo, sport). Avant "Achats" pour
  // capter "AMAZON PRIME" avant le "AMAZON" générique.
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

  // Informatique / cloud: hébergement, serveurs, seedbox, abonnements dev.
  // Avant "Achats" pour capter "AMAZON WEB SERVICES" avant le "AMAZON" générique.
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

  // Achats (e-commerce, mode, bricolage, high-tech, déco).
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

  // Loisirs (cinéma, billetterie, parcs, culture, sorties).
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

  // Revenus (salaire, allocations). Prudence: on ne mappe QUE des sources sûres,
  // on laisse les remboursements ambigus non catégorisés plutôt que mal classés.
  {
    category: 'Revenus',
    patterns: [/SALAIRE/, /\bPAIE\b/, /ACME CORP/, /POLE EMPLOI/, /\bCAF\b/],
  },

  // Épargne & investissement (transferts vers brokers, crypto, assurance-vie).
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

/** Retourne le nom de catégorie de la première règle qui matche, sinon null. */
export function matchCategory(label: string): string | null {
  const normalized = normalizeLabel(label);
  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((p) => p.test(normalized))) return rule.category;
  }
  return null;
}
