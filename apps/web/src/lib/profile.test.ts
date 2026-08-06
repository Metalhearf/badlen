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
  // Le bareme part de trois mois sur la situation la plus stable, qui est le plancher
  // voulu : trois mois est le point ou le cours dit couvert plutot qu expose.
  it('part du bareme de la profession', () => {
    expect(deriveProfile(data(), sit({ pro: 'cdi' })).targetMonths).toBe(3);
    expect(deriveProfile(data(), sit({ pro: 'independant' })).targetMonths).toBe(7);
    expect(deriveProfile(data(), sit({ pro: 'sans_emploi' })).targetMonths).toBe(8);
    // Une profession inconnue retombe sur le bareme 'autre'.
    expect(deriveProfile(data(), sit({ pro: 'astronaute' })).targetMonths).toBe(4);
  });

  it('ajoute un mois au proprietaire, un demi par personne a charge, un a 55 ans', () => {
    expect(deriveProfile(data(), sit({ owner: true })).targetMonths).toBe(4);
    // 3 + 2 x 0,5 = 4
    expect(deriveProfile(data(), sit({ dependents: 2 })).targetMonths).toBe(4);
    // Les personnes a charge sont plafonnees a 3, donc +1,5 au plus : 4,5 arrondi a 5.
    expect(deriveProfile(data(), sit({ dependents: 10 })).targetMonths).toBe(5);
    expect(deriveProfile(data(), sit({ birthDate: '1960-01-01' })).targetMonths).toBe(4);
  });

  it('n annonce pas une cible personnalisee quand elle est derivee', () => {
    expect(deriveProfile(data(), sit()).targetIsCustom).toBe(false);
  });
});

describe('deriveProfile : la cible fixee par le lecteur', () => {
  it('remplace la cible derivee au lieu de la corriger', () => {
    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.targetMonths).toBe(4);

    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.targetMonths).toBe(9);
    expect(forcee.targetIsCustom).toBe(true);
  });

  /**
   * Le formulaire du matelas montre l estimation a cote du champ qui la remplace, donc
   * la valeur derivee doit survivre a l arrivee de celle du lecteur. C est le meme calcul
   * qui produit les deux : rien d autre dans l application ne redit ce bareme.
   */
  it('garde la valeur derivee a cote de celle du lecteur', () => {
    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.derivedMonths).toBe(4);
    expect(forcee.targetMonths).toBe(9);

    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.derivedMonths).toBe(4);
    expect(derivee.targetMonths).toBe(4);
  });

  it('entraine le statut du matelas avec elle', () => {
    // 12 000 de liquidites, 2 000 de depenses mensuelles : six mois couverts.
    const base = data({ cash: 12_000, monthlyExpenses: 2_000, monthsCovered: 6 });
    // Cible derivee a 3 mois : six mois couverts la depassent, donc confortable.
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
    // Le curseur du matelas descend jusqu a zero, et GET /profile ne transmet pas ce
    // zero-la : la fonction ne depend pas de cette garde pour autant, car zero
    // signifierait « aucun matelas n'est necessaire », ce que rien ne doit affirmer.
    for (const v of [0, -3]) {
      const p = deriveProfile(data(), sit({ pro: 'cdi', targetMonthsOverride: v }));
      expect(p.targetMonths).toBe(3);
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
