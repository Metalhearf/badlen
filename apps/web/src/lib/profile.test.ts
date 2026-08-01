// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect } from 'vitest';
import { deriveProfile, type ProfileData, type Situation } from './profile';

/**
 * The emergency-fund target and everything reading it. The derived formula is pinned
 * first: the override added below must replace that figure without disturbing how it is
 * computed when nobody sets one.
 */
const data = (over: Partial<ProfileData> = {}): ProfileData => ({
  risk: { score: 50, byClass: [] },
  cash: 12_000,
  monthlyExpenses: 2_000,
  monthsCovered: 6,
  loanMonthly: 0,
  situation: null,
  ...over,
});

const sit = (over: Partial<Situation> = {}): Situation => ({ pro: 'cdi', ...over });

describe('deriveProfile : la cible derivee', () => {
  it('part du bareme de la profession', () => {
    expect(deriveProfile(data(), sit({ pro: 'cdi' })).targetMonths).toBe(4);
    expect(deriveProfile(data(), sit({ pro: 'independant' })).targetMonths).toBe(8);
    expect(deriveProfile(data(), sit({ pro: 'sans_emploi' })).targetMonths).toBe(9);
    // Une profession inconnue retombe sur le bareme 'autre'.
    expect(deriveProfile(data(), sit({ pro: 'astronaute' })).targetMonths).toBe(5);
  });

  it('ajoute un mois au proprietaire, un demi par personne a charge, un a 55 ans', () => {
    expect(deriveProfile(data(), sit({ owner: true })).targetMonths).toBe(5);
    // 4 + 2 x 0,5 = 5
    expect(deriveProfile(data(), sit({ dependents: 2 })).targetMonths).toBe(5);
    // Les personnes a charge sont plafonnees a 3, donc +1,5 au plus.
    expect(deriveProfile(data(), sit({ dependents: 10 })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ birthDate: '1960-01-01' })).targetMonths).toBe(5);
  });

  it('n annonce pas une cible personnalisee quand elle est derivee', () => {
    expect(deriveProfile(data(), sit()).targetIsCustom).toBe(false);
  });
});

describe('deriveProfile : la cible fixee par le lecteur', () => {
  it('remplace la cible derivee au lieu de la corriger', () => {
    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.targetMonths).toBe(5);

    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.targetMonths).toBe(9);
    expect(forcee.targetIsCustom).toBe(true);
  });

  it('entraine le statut du matelas avec elle', () => {
    // 12 000 de liquidites, 2 000 de depenses mensuelles : six mois couverts.
    const base = data({ cash: 12_000, monthlyExpenses: 2_000, monthsCovered: 6 });
    // Cible derivee a 4 mois : six mois couverts la depassent, donc confortable.
    expect(deriveProfile(base, sit({ pro: 'cdi' })).emergencyFundStatus).toBe('good');
    // Portee a 10 : six mois font 60 % de la cible, la borne exacte du palier 'ok'.
    expect(deriveProfile(base, sit({ targetMonthsOverride: 10 })).emergencyFundStatus).toBe('ok');
    // Portee a 12 : six mois n'en font plus que 50 %, sous la borne, donc faible.
    expect(deriveProfile(base, sit({ targetMonthsOverride: 12 })).emergencyFundStatus).toBe('low');
  });

  it('arrondit une valeur fractionnaire comme le fait la cible derivee', () => {
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.4 })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.5 })).targetMonths).toBe(7);
  });

  it('ignore une valeur nulle ou negative et revient a la cible derivee', () => {
    // Le DTO plancher a 1, mais la fonction ne doit pas dependre de cette garde :
    // zero signifierait « aucun matelas n'est necessaire », ce que rien ne doit affirmer.
    for (const v of [0, -3]) {
      const p = deriveProfile(data(), sit({ pro: 'cdi', targetMonthsOverride: v }));
      expect(p.targetMonths).toBe(4);
      expect(p.targetIsCustom).toBe(false);
    }
  });

  it('laisse le reste du profil intact', () => {
    const p = deriveProfile(
      data({ cash: 9_000, loanMonthly: 500 }),
      sit({ salary: 3_000, fixedExpenses: 1_500, targetMonthsOverride: 3 }),
    );
    // monthlyNeed = depenses incompressibles + mensualites de credit.
    expect(p.monthlyNeed).toBe(2_000);
    expect(p.covered).toBeCloseTo(4.5, 5);
    // 500 / 3 000 : le taux d endettement ne depend pas de la cible.
    expect(p.debtRatio).toBeCloseTo(16.667, 2);
  });
});
