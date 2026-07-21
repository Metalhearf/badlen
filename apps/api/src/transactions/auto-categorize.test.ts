import { describe, it, expect } from 'vitest';
import { matchCategory, normalizeLabel } from './auto-categorize';

describe('normalizeLabel', () => {
  it('uppercases and strips accents', () => {
    expect(normalizeLabel('Impôt Santé été')).toBe('IMPOT SANTE ETE');
  });
});

describe('matchCategory', () => {
  const cases: Array<[string, string | null]> = [
    // Alimentation
    ['CB FRANPRIX 1024 FACT 181119', 'Alimentation'],
    ['CARTE 09/05/23 MONOPRIX CB*0000', 'Alimentation'],
    ['CB COSTCO FRANCE', 'Alimentation'],
    // Restauration (avant Transport et Alimentation)
    ['CB UBER *EATS FACT 010121', 'Restauration'],
    ['CB MCDONALDS 115 2', 'Restauration'],
    ['CB BRASSERIE LA COMETE FACT 130821', 'Restauration'],
    // Transport (UBER hors EATS)
    ['CB UBER *TRIP FACT 040821', 'Transport'],
    ['PRLV SEPA NAVIGO ANNUEL - GIE COMUTITRES', 'Transport'],
    ['CARTE 12/07/23 SNCF INTERNET CB*0000', 'Transport'],
    ['CARTE 21/09/25 SANEF 4 CB*0000', 'Transport'],
    ['CARTE 09/05/23 TOTAL 4 CB*0000', 'Transport'],
    // Logement
    ['PRLV ELECTRICITE DE FRANCE', 'Logement'],
    ['VIR INST AGENCE IMMO LOYERS', 'Logement'],
    // Abonnements (AMAZON PRIME avant AMAZON achats)
    ['CB SPOTIFY FRANCE FACT 090120', 'Abonnements'],
    ['CB AMAZON PRIME FR 2', 'Abonnements'],
    ['PRLV FREE TELECOM', 'Abonnements'],
    ['PRLV ACBD FITNESS GRAND CERF PARIS 12', 'Abonnements'],
    ['CB BLIZZARD EU204517', 'Abonnements'],
    // Achats
    ['CB AMAZON PAYMENTS FACT 111116', 'Achats'],
    ['CARTE 11/05/24 ADEO*LEROY MERLIN CB*0000', 'Achats'],
    ['CB DECATHLON 4', 'Achats'],
    // Santé
    ['CB PHARMACIE DU LAVOIR 2', 'Santé'],
    ['DOCTOLIB* DR AUBIER', 'Santé'],
    // Impôts & taxes
    ['PRLV SEPA DIRECTION GENERALE DES FINANCE SOLDE IMPOT REVENUS 2024', 'Impôts & taxes'],
    ['VIR SEPA DGFIP FINANCES PUBLIQU', 'Impôts & taxes'],
    // Retraits
    ['RETRAIT DAB 01/03/26 VALFLEURY CE CB*0000', 'Retraits'],
    // Revenus (sources sûres)
    ['VIR SEPA ACME CORP', 'Revenus'],
    ['VIR SEPA POLE EMPLOI DR PDL ALL', 'Revenus'],
    ['VIR SEPA CAF DE PARIS', 'Revenus'],
    // Épargne & investissement
    ['BB12 K40X QPLM ZRTW KRAKEN.COM', 'Épargne & investissement'],
    ['VIR SEPA PARQUET DIRECT VRT PARQUET DIRECT 58210394', 'Épargne & investissement'],
    // PayPal (processeur générique) -> Achats faute de mieux
    ['PRLV PayPal Europe S.a.r.l. et C', 'Achats'],
    // Informatique / cloud (marques nationales/internationales)
    ['CB SCALEWAY INVOICE', 'Informatique'],
    ['PRLV SEPA OVH SAS', 'Informatique'],
    ['CB AMAZON WEB SERVICES', 'Informatique'],
    // Transport (VTC nationaux, distributeurs nationaux)
    ['CB HEETCH PARIS', 'Transport'],
    ['CB TAXIFY', 'Transport'],
    ['CB UBERFR_EATS UBE', 'Restauration'],
    ['CB IVS FRANCE PARIS', 'Restauration'],
    // Personnes / commerces locaux: non gérés par le ruleset générique (catégorisés en base)
    ['VIR SEPA MR JEAN DUPONT', null],
    ['CB LA BINOUZE', null],
    ['VIR SEPA LEROY REMBOURSEMENT 10/22', null],
    ['CBAEURXGQJATOU', null],
  ];

  for (const [label, expected] of cases) {
    it(`${label} -> ${expected ?? 'null'}`, () => {
      expect(matchCategory(label)).toBe(expected);
    });
  }

  it('income and unknown labels stay uncategorized when no rule matches', () => {
    expect(matchCategory('VIR SEPA MLLE ANNE DURAND')).toBeNull();
    expect(matchCategory('Dépôt EUR')).toBeNull();
  });
});
