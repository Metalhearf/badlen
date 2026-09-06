// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect } from 'vitest';
import {
  AGE_BUMP_FROM,
  deriveProfile,
  emergencyFundStatus,
  riskBand,
  targetWhy,
  type ProfileData,
  type Situation,
} from './profile';

/**
 * The emergency-fund target and everything reading it. The derived formula is pinned
 * first: the override added below must replace that figure without disturbing how it is
 * computed when nobody sets one.
 */
const data = (over: Partial<ProfileData> = {}): ProfileData => ({
  risk: { score: 50, byClass: [] },
  monthlyExpenses: 2_000,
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
    // Six mois pour un contrat court, la valeur que retient le conseil financier
    // francais, et non le cinq qu un decalage mecanique du bareme y avait laisse.
    expect(deriveProfile(data(), sit({ pro: 'cdd' })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ pro: 'interim' })).targetMonths).toBe(6);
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

  /**
   * Le seuil d age etait ecrit deux fois : une fois dans la formule qui ajoute le mois,
   * une fois dans la phrase qui l explique. Le test lit les deux a l age exact de la
   * constante et un an avant, donc un seuil deplace dans un seul des deux endroits
   * rougit ici au lieu de laisser la tuile crediter un age qui n ajoute plus rien.
   */
  it('produit et explique le mois de l age au meme seuil', () => {
    const annee = new Date().getUTCFullYear();
    const nee = (age: number) => `${annee - age}-01-01`;
    const dit = (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;

    const pile = sit({ birthDate: nee(AGE_BUMP_FROM) });
    const avant = sit({ birthDate: nee(AGE_BUMP_FROM - 1) });

    expect(deriveProfile(data(), pile).derivedMonths).toBe(4);
    expect(deriveProfile(data(), avant).derivedMonths).toBe(3);

    const derivee = { age: AGE_BUMP_FROM, targetIsCustom: false };
    expect(targetWhy(dit, pile, derivee)).toContain('emergencyFund.whyAge');
    expect(targetWhy(dit, avant, { ...derivee, age: AGE_BUMP_FROM - 1 })).not.toContain(
      'emergencyFund.whyAge',
    );
  });

  /** La phrase nomme l age, donc elle le recoit : aucune locale ne le recopie. */
  it('donne son age a la phrase plutot que de le laisser l ecrire', () => {
    const recu: Array<Record<string, unknown> | undefined> = [];
    const dit = (key: string, params?: Record<string, unknown>) => {
      if (key === 'emergencyFund.whyAge') recu.push(params);
      return key;
    };
    const annee = new Date().getUTCFullYear();
    targetWhy(dit, sit({ birthDate: `${annee - AGE_BUMP_FROM}-01-01` }), {
      age: AGE_BUMP_FROM,
      targetIsCustom: false,
    });
    expect(recu).toEqual([{ age: AGE_BUMP_FROM }]);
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
      data({ loanMonthly: 500 }),
      sit({ salary: 3_000, fixedExpenses: 1_500, targetMonthsOverride: 3 }),
    );
    // monthlyNeed = depenses incompressibles + mensualites de credit. Le formulaire du
    // matelas s ouvre dessus ; plus rien ne divise d argent par cette valeur.
    expect(p.monthlyNeed).toBe(2_000);
    // 500 / 3 000 : le taux d endettement ne depend pas de la cible.
    expect(p.debtRatio).toBeCloseTo(16.667, 2);
  });
});

/**
 * Le verdict, qui ne connait plus que deux nombres.
 *
 * Il se calculait dans `deriveProfile`, a partir d un total de liquidites que le lecteur
 * n a jamais designe : il portait donc sur de l argent que le matelas ne detient pas. Il
 * recoit maintenant les mois que le compte lie couvre vraiment, ceux que `cushionCoverage`
 * produit pour les deux ecrans a la fois.
 */
describe('emergencyFundStatus', () => {
  it('classe la couverture par rapport a la cible', () => {
    // Six mois couverts pour une cible de trois : la cible est depassee.
    expect(emergencyFundStatus(6, 3)).toBe('good');
    // Dix de cible : six mois font 60 % de la cible, la borne exacte du palier 'ok'.
    expect(emergencyFundStatus(6, 10)).toBe('ok');
    // Douze de cible : six mois n'en font plus que 50 %, sous la borne, donc faible.
    expect(emergencyFundStatus(6, 12)).toBe('low');
    // La cible atteinte au mois pres reste confortable.
    expect(emergencyFundStatus(3, 3)).toBe('good');
  });
});

/**
 * La couleur d'une bande de risque est une mesure, pas une note.
 *
 * Deux des quatre portaient `--positive` et `--negative` : la tuile disait donc en
 * couleur qu'Équilibré est bien et qu'Offensif est mauvais, alors que le produit
 * n'a pas cet avis. `risk.info` l'écrit désormais noir sur blanc, et un avertissement
 * qu'un vert et un rouge contredisent à trois lignes de distance ne vaut rien. Les
 * quatre suivent maintenant l'ordre de `RISK_WEIGHT` côté API, dans les couleurs de
 * classes d'actifs que la légende sous la tuile emploie déjà.
 *
 * Le test porte sur les tokens et non sur des hex : les palettes vivent dans
 * `index.css`, et une valeur recopiée ici cesserait d'être la vraie au premier
 * changement de thème.
 */
describe('les couleurs des bandes de risque', () => {
  const BANDS = [10, 40, 60, 90].map(riskBand);

  it('ne portent aucun jugement', () => {
    for (const band of BANDS) {
      expect(band.color).not.toContain('--positive');
      expect(band.color).not.toContain('--negative');
    }
  });

  it('suivent la rampe d exposition, des liquidites a la crypto', () => {
    expect(BANDS.map((b) => b.key)).toEqual(['cautious', 'balanced', 'dynamic', 'aggressive']);
    expect(BANDS.map((b) => b.color)).toEqual([
      'var(--c-cash)',
      'var(--c-bonds)',
      'var(--c-equities)',
      'var(--c-crypto)',
    ]);
  });
});
