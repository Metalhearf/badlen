// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect } from 'vitest';
import {
  AGE_BUMP_FROM,
  deriveProfile,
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

describe('deriveProfile: the derived target', () => {
  // Le bareme part de trois mois sur la situation la plus stable, qui est le plancher
  // voulu : trois mois est le point ou le cours dit couvert plutot qu expose.
  it('starts from the scale of the profession', () => {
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

  it('adds a month for an owner, half per dependent, one past the age threshold', () => {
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
  it('produces and explains the age month at the same threshold', () => {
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
  it('hands the sentence its age rather than letting it write one', () => {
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

  it('does not announce a custom target when the target is derived', () => {
    expect(deriveProfile(data(), sit()).targetIsCustom).toBe(false);
  });
});

describe('deriveProfile: the target the reader set', () => {
  it('replaces the derived target rather than correcting it', () => {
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
  it("keeps the derived value beside the reader's own", () => {
    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.derivedMonths).toBe(4);
    expect(forcee.targetMonths).toBe(9);

    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.derivedMonths).toBe(4);
    expect(derivee.targetMonths).toBe(4);
  });

  it('rounds a fractional value the way the derived target does', () => {
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.4 })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.5 })).targetMonths).toBe(7);
  });

  it('ignores a null or negative value and falls back to the derived target', () => {
    // Le curseur du matelas descend jusqu a zero, et GET /profile ne transmet pas ce
    // zero-la : la fonction ne depend pas de cette garde pour autant, car zero
    // signifierait « aucun matelas n'est necessaire », ce que rien ne doit affirmer.
    for (const v of [0, -3]) {
      const p = deriveProfile(data(), sit({ pro: 'cdi', targetMonthsOverride: v }));
      expect(p.targetMonths).toBe(3);
      expect(p.targetIsCustom).toBe(false);
    }
  });

  it('leaves the rest of the profile alone', () => {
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
describe('the colours of the risk bands', () => {
  const BANDS = [10, 40, 60, 90].map(riskBand);

  it('carry no verdict', () => {
    for (const band of BANDS) {
      expect(band.color).not.toContain('--positive');
      expect(band.color).not.toContain('--negative');
    }
  });

  it('follow the exposure ramp, from cash to crypto', () => {
    expect(BANDS.map((b) => b.key)).toEqual(['cautious', 'balanced', 'dynamic', 'aggressive']);
    expect(BANDS.map((b) => b.color)).toEqual([
      'var(--c-cash)',
      'var(--c-bonds)',
      'var(--c-equities)',
      'var(--c-crypto)',
    ]);
  });
});
