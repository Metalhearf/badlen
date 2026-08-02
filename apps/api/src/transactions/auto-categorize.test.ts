import { describe, it, expect } from 'vitest';
import { CATEGORY_RULES, matchCategory, normalizeLabel } from './auto-categorize';
import { DEFAULT_TAXONOMY } from '../categories/default-taxonomy';

describe('normalizeLabel', () => {
  it('uppercases and strips accents', () => {
    expect(normalizeLabel('Impôt Santé été')).toBe('IMPOT SANTE ETE');
  });
});

/**
 * Every rule names a category the default tree actually has.
 *
 * This is the failure the whole re-accord was about. The table used to name the ten
 * flat categories plus four it invented on the spot, and eleven of those thirteen
 * name nothing a new account is given any more. A rule pointing at a missing name
 * does not fail loudly: `resolveCategoryIds` creates what it cannot find, so the
 * operations were filed away perfectly well, into a top-level category off the tree,
 * next to the one they belonged in. This test is what makes the next such drift a
 * red suite instead of a quiet second taxonomy.
 */
describe('the rule table against the default tree', () => {
  const childrenOf = new Map(DEFAULT_TAXONOMY.map((n) => [n.name, n.children ?? []]));

  it('names an existing parent, and an existing child of that parent', () => {
    const unknown = CATEGORY_RULES.filter((r) => {
      const children = childrenOf.get(r.parent);
      if (!children) return true;
      return r.child !== undefined && !children.includes(r.child);
    }).map((r) => (r.child ? `${r.parent} > ${r.child}` : r.parent));
    expect(unknown).toEqual([]);
  });

  it('still carries every pattern the flat table did', () => {
    // The re-accord moved 206 patterns between groups and split groups in two; it
    // was not allowed to drop any of them along the way.
    expect(CATEGORY_RULES.flatMap((r) => r.patterns).length).toBe(206);
  });
});

describe('matchCategory', () => {
  const cases: Array<[string, string | null]> = [
    // Alimentation, a child of everyday life now
    ['CB FRANPRIX 1024 FACT 181119', 'Vie quotidienne > Alimentation'],
    ['CARTE 09/05/23 MONOPRIX CB*0000', 'Vie quotidienne > Alimentation'],
    ['CB COSTCO FRANCE', 'Vie quotidienne > Alimentation'],
    // Eating out (before Transport and groceries)
    ['CB UBER *EATS FACT 010121', 'Loisirs et sorties > Restaurants et bars'],
    ['CB MCDONALDS 115 2', 'Loisirs et sorties > Restaurants et bars'],
    ['CB BRASSERIE LA COMETE FACT 130821', 'Loisirs et sorties > Restaurants et bars'],
    // Getting about (UBER excluding EATS), and the car kept apart from the journey
    ['CB UBER *TRIP FACT 040821', 'Voyages et transports > Taxis'],
    ['PRLV SEPA NAVIGO ANNUEL - GIE COMUTITRES', 'Voyages et transports > Transports quotidiens'],
    ['CARTE 12/07/23 SNCF INTERNET CB*0000', 'Voyages et transports > Transports longue distance'],
    ['CARTE 21/09/25 SANEF 4 CB*0000', 'Auto et moto > Péages'],
    ['CARTE 09/05/23 TOTAL 4 CB*0000', 'Auto et moto > Carburant'],
    // Logement
    ['PRLV ELECTRICITE DE FRANCE', 'Logement > Énergie'],
    ['VIR INST AGENCE IMMO LOYERS', 'Logement > Loyer et charges'],
    // Subscriptions, split by what is subscribed to (AMAZON PRIME before AMAZON)
    ['CB SPOTIFY FRANCE FACT 090120', 'Numérique > Contenus en ligne'],
    ['CB AMAZON PRIME FR 2', 'Numérique > Contenus en ligne'],
    ['PRLV FREE TELECOM', 'Abonnements et téléphonie > Téléphonie'],
    ['PRLV ACBD FITNESS GRAND CERF PARIS 12', 'Loisirs et sorties > Club et association'],
    ['CB BLIZZARD EU204517', 'Numérique > Jeux vidéo'],
    // Purchases: the marketplace stops at the parent, the specialist names a child
    ['CB AMAZON PAYMENTS FACT 111116', 'Vie quotidienne'],
    ['CARTE 11/05/24 ADEO*LEROY MERLIN CB*0000', 'Vie quotidienne > Bricolage et jardinage'],
    ['CB DECATHLON 4', 'Vie quotidienne > Équipement sportif'],
    // Santé
    ['CB PHARMACIE DU LAVOIR 2', 'Santé > Pharmacie et laboratoire'],
    ['DOCTOLIB* DR AUBIER', 'Santé > Médecin et frais médicaux'],
    // Impôts et taxes
    ['PRLV SEPA DIRECTION GENERALE DES FINANCE SOLDE IMPOT REVENUS 2024', 'Impôts et taxes'],
    ['VIR SEPA DGFIP FINANCES PUBLIQU', 'Impôts et taxes'],
    // A withdrawal is a means of payment, so it is an internal move
    ['RETRAIT DAB 01/03/26 VALFLEURY CE CB*0000', "Mouvements internes > Retrait d'espèces"],
    // Revenus (trusted sources)
    ['VIR SEPA POLE EMPLOI DR PDL ALL', 'Revenus > Allocations et aides'],
    ['VIR SEPA CAF DE PARIS', 'Revenus > Allocations et aides'],
    // An exchange buys a holding, so it is a placement and not a digital expense
    ['BB12 K40X QPLM ZRTW KRAKEN.COM', 'Épargne et placements > Cryptoactifs'],
    [
      'VIR SEPA PARQUET DIRECT VRT PARQUET DIRECT 58210394',
      'Épargne et placements > Placements boursiers',
    ],
    // PayPal (generic processor) -> the everyday parent for lack of anything better
    ['PRLV PayPal Europe S.a.r.l. et C', 'Vie quotidienne'],
    // Hosting / cloud (national/international brands)
    ['CB SCALEWAY INVOICE', 'Numérique > Hébergement et services en ligne'],
    ['PRLV SEPA OVH SAS', 'Numérique > Hébergement et services en ligne'],
    ['CB AMAZON WEB SERVICES', 'Numérique > Hébergement et services en ligne'],
    // National ride-hailing
    ['CB HEETCH PARIS', 'Voyages et transports > Taxis'],
    ['CB TAXIFY', 'Voyages et transports > Taxis'],
    ['CB UBERFR_EATS UBE', 'Loisirs et sorties > Restaurants et bars'],
    ['CB IVS FRANCE PARIS', 'Loisirs et sorties > Restaurants et bars'],
    // People / local businesses: not handled by the generic ruleset (categorized in DB)
    ['VIR SEPA MR JEAN DUPONT', null],
    ['CB LA BINOUZE', null],
    ['VIR SEPA LEROY REMBOURSEMENT 10/22', null],
    ['CBAEURXGQJATOU', null],
  ];

  for (const [label, expected] of cases) {
    it(`${label} -> ${expected ?? 'null'}`, () => {
      const target = matchCategory(label);
      const path = target
        ? target.child
          ? `${target.parent} > ${target.child}`
          : target.parent
        : null;
      expect(path).toBe(expected);
    });
  }

  it('income and unknown labels stay uncategorized when no rule matches', () => {
    expect(matchCategory('VIR SEPA MLLE ANNE DURAND')).toBeNull();
    expect(matchCategory('Dépôt EUR')).toBeNull();
  });
});
