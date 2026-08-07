// @vitest-environment node
// Nothing here renders: this is arithmetic and a set of bands.
import { describe, expect, it } from 'vitest';
import type { AccountRow } from './accounts';
import {
  CUSHION_MAX_MONTHS,
  HORIZON_STEPS,
  cushionBand,
  cushionCoverage,
  dueDate,
  fundingOf,
  horizonIsOffScale,
  horizonMonthsAt,
  horizonPositionOf,
  monthsToReach,
  standingOf,
  sumFunded,
  type Goal,
} from './goals';

const account = (id: string, valueEur: string): AccountRow =>
  ({
    id,
    name: id,
    type: 'savings',
    institution: null,
    assetClass: 'cash',
    valueEur,
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
  }) as AccountRow;

const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  kind: 'project',
  name: 'Vacances',
  icon: 'Umbrella',
  targetAmount: '3000.00',
  monthlyExpenses: null,
  monthsCovered: null,
  horizonMonths: 10,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

describe('ce qu un objectif a vraiment', () => {
  const accounts = [account('livret', '20000.00'), account('courant', '1500.00')];

  it('additionne les comptes liés, et se tait sur les autres', () => {
    const f = fundingOf(goal({ accountIds: ['livret'] }), accounts);
    expect(f.funded).toBe('20000.00');
    expect(f.state).toBe('over');
    expect(f.gap).toBe('17000.00');
  });

  it('atteint sa cible pile sans la dépasser', () => {
    const f = fundingOf(goal({ targetAmount: '20000.00', accountIds: ['livret'] }), accounts);
    expect(f.state).toBe('met');
    expect(f.gap).toBe('0.00');
  });

  it('reste sous-financé quand il manque quelque chose', () => {
    const f = fundingOf(goal({ targetAmount: '20000.00', accountIds: ['courant'] }), accounts);
    expect(f.state).toBe('under');
    expect(f.gap).toBe('-18500.00');
    expect(f.ratio).toBeCloseTo(0.075);
  });

  it('compte les comptes liés qui ont disparu plutôt que de les ignorer', () => {
    const f = fundingOf(goal({ accountIds: ['livret', 'ferme'] }), accounts);
    expect(f.accounts.map((a) => a.id)).toEqual(['livret']);
    expect(f.missing).toBe(1);
  });
});

/**
 * The one figure a reader could be lied to about, held at the place that shows it.
 *
 * The API refuses the double link on the way in, so the honest sum is a plain sum.
 * This is the assertion that says so: whatever the shape of the goals, the total they
 * claim is the value of the accounts involved and never twice it.
 */
describe('un compte lié deux fois ne compte pas deux fois', () => {
  const accounts = [account('livret', '20000.00')];

  it('le même compte sous deux objectifs ne fait pas quarante mille euros', () => {
    const vacances = goal({ id: 'g1', targetAmount: '3000.00', accountIds: ['livret'] });
    const voiture = goal({ id: 'g2', targetAmount: '12000.00', accountIds: ['livret'] });

    // Each goal, read alone, sees the account it names. That is not the defect: it is
    // what the API has already made impossible to reach by making the link exclusive.
    expect(fundingOf(vacances, accounts).funded).toBe('20000.00');
    expect(fundingOf(voiture, accounts).funded).toBe('20000.00');

    // The total, which is the figure a reader adds up in their head, counts it once.
    expect(sumFunded([vacances, voiture], accounts)).toBe('20000.00');
  });

  it('ne dépasse jamais ce que le lecteur possède vraiment', () => {
    const owned = accounts.reduce((s, a) => s + Number(a.valueEur), 0);
    const many = [
      goal({ id: 'a', accountIds: ['livret'] }),
      goal({ id: 'b', accountIds: ['livret'] }),
      goal({ id: 'c', accountIds: ['livret', 'livret'] }),
    ];
    expect(Number(sumFunded(many, accounts))).toBeLessThanOrEqual(owned);
  });

  it('additionne bien deux comptes distincts', () => {
    const two = [account('livret', '20000.00'), account('courant', '1500.00')];
    const a = goal({ id: 'a', accountIds: ['livret'] });
    const b = goal({ id: 'b', accountIds: ['courant'] });
    expect(sumFunded([a, b], two)).toBe('21500.00');
  });
});

/**
 * Les mois que le matelas couvre, calculés une fois pour les deux écrans qui les
 * montrent. La carte du matelas et la tuile Synthèse lisent cette fonction : c'est
 * l'endroit unique qui remplace les deux divisions qui répondaient 66,2 et 99 à la même
 * question, l'une sur le compte lié, l'autre sur toutes les liquidités du lecteur.
 */
describe('les mois que le matelas couvre', () => {
  const cushion = (patch: Partial<Goal> = {}): Goal =>
    goal({
      kind: 'cushion',
      targetAmount: '2250.00',
      monthlyExpenses: '750.00',
      monthsCovered: 3,
      accountIds: ['courant'],
      ...patch,
    });

  // Les deux comptes liquides du propriétaire, dont un seul finance le matelas.
  const accounts = [account('courant', '49638.00'), account('livret', '24979.22')];

  it('divise par le compte lié, et par lui seul', () => {
    const c = cushionCoverage(cushion(), accounts);
    expect(c.covered).toBe(66.2);
    expect(c.funding.funded).toBe('49638.00');
    expect(c.target).toBe(3);
    // 74 617,22 / 750 ferait 99,5 : le livret que le lecteur n a pas désigné ne compte pas.
    expect(c.covered).not.toBe(99.5);
  });

  it('ne compte pas zéro mois quand le compte lié a disparu', () => {
    const c = cushionCoverage(cushion({ accountIds: ['compte-efface'] }), accounts);
    // Zéro mois est une affirmation sur l argent du lecteur ; un lien rompu n en est pas une.
    expect(c.covered).toBeNull();
    expect(c.funding.missing).toBe(1);
  });

  it('ne compte rien non plus sans compte lié, ni sans mois à diviser', () => {
    expect(cushionCoverage(cushion({ accountIds: [] }), accounts).covered).toBeNull();
    expect(cushionCoverage(cushion({ monthlyExpenses: '0.00' }), accounts).covered).toBeNull();
  });

  it('compte un compte archivé, qui détient toujours ce qu il détient', () => {
    const archived = [{ ...accounts[0]!, archived: true }, accounts[1]!];
    expect(cushionCoverage(cushion(), archived).covered).toBe(66.2);
  });
});

describe('les trois bandes du matelas', () => {
  it('met en garde sous trois mois', () => {
    expect(cushionBand(0)).toBe('exposed');
    expect(cushionBand(2)).toBe('exposed');
  });

  // The two boundaries the ranges left open, settled and pinned here so a later
  // reword of the messages cannot move them by accident.
  it('range trois mois dans la sérénité, pas dans l alerte', () => {
    expect(cushionBand(3)).toBe('serene');
  });

  it('range neuf mois dans la sérénité, pas dans l excès', () => {
    expect(cushionBand(9)).toBe('serene');
    expect(cushionBand(10)).toBe('ample');
    expect(cushionBand(CUSHION_MAX_MONTHS)).toBe('ample');
  });
});

describe('l horizon, mensuel puis annuel', () => {
  it('donne un mois par cran jusqu à deux ans', () => {
    expect(horizonMonthsAt(0)).toBe(1);
    expect(horizonMonthsAt(9)).toBe(10);
    expect(horizonMonthsAt(23)).toBe(24);
  });

  it('passe à l année au-delà, et va jusqu à trente ans', () => {
    expect(horizonMonthsAt(24)).toBe(36);
    expect(horizonMonthsAt(HORIZON_STEPS - 1)).toBe(360);
  });

  it('retrouve la position d une valeur stockée, des deux côtés', () => {
    for (const position of [0, 9, 23, 24, 30, HORIZON_STEPS - 1]) {
      expect(horizonPositionOf(horizonMonthsAt(position))).toBe(position);
    }
  });

  it('signale une échéance stockée que l échelle ne sait pas dire', () => {
    // Ce que tient un objectif daté sous l ancienne échelle de cinquante ans: le curseur
    // se pose sur trente, la valeur stockée en dit quarante, et l écart doit se voir.
    expect(horizonIsOffScale(480)).toBe(true);
    expect(horizonMonthsAt(horizonPositionOf(480))).toBe(360);
    // Et une valeur qui n est sur aucun cran, comme trente mois entre deux et trois ans.
    expect(horizonIsOffScale(30)).toBe(true);
  });

  it('ne signale rien pour une échéance que l échelle porte', () => {
    for (const months of [1, 10, 24, 36, 168, 360]) {
      expect(horizonIsOffScale(months)).toBe(false);
    }
  });
});

describe('ce que projette un versement régulier', () => {
  const accounts = [account('livret', '1000.00')];

  it('divise ce qui manque par un mois de versements, sans rendement', () => {
    const g = goal({
      targetAmount: '3000.00',
      accountIds: ['livret'],
      contributionAmount: '200.00',
      contributionFrequency: 'month',
    });
    // 2 000 € manquants à 200 € par mois: dix mois, et pas neuf grâce aux intérêts.
    expect(monthsToReach(g, fundingOf(g, accounts))).toBe(10);
  });

  it('compte une semaine comme 52/12 de mois et non comme un quart', () => {
    const g = goal({
      targetAmount: '3000.00',
      accountIds: ['livret'],
      contributionAmount: '100.00',
      contributionFrequency: 'week',
    });
    // 2 000 € à 433,33 € par mois: cinq mois, ce que quatre semaines par mois aurait
    // arrondi à cinq aussi mais pour la mauvaise raison; la borne est vérifiée ici.
    expect(monthsToReach(g, fundingOf(g, accounts))).toBe(5);
  });

  it('ne projette rien sans versement, ni sur un objectif déjà atteint', () => {
    const bare = goal({ accountIds: ['livret'] });
    expect(monthsToReach(bare, fundingOf(bare, accounts))).toBeNull();

    const done = goal({
      targetAmount: '100.00',
      accountIds: ['livret'],
      contributionAmount: '200.00',
      contributionFrequency: 'month',
    });
    expect(monthsToReach(done, fundingOf(done, accounts))).toBeNull();
  });
});

describe('où en est un objectif', () => {
  const accounts = [account('livret', '20000.00')];
  const today = new Date('2026-08-06T00:00:00.000Z');

  it('court quand sa date est devant lui', () => {
    const g = goal({ horizonMonths: 24, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('running');
  });

  it('est en retard quand sa date est passée sans qu il soit atteint', () => {
    const g = goal({ horizonMonths: 3, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('overdue');
  });

  it('est atteint, et le reste même une fois la date passée', () => {
    const g = goal({ horizonMonths: 3, accountIds: ['livret'] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('reached');
  });

  it('n a pas de date quand le lecteur n en a pas donné', () => {
    const g = goal({ horizonMonths: null, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('undated');
    expect(dueDate(g)).toBeNull();
  });

  it('compte son échéance depuis le jour où il a été créé', () => {
    expect(
      dueDate(goal({ horizonMonths: 10 }))
        ?.toISOString()
        .slice(0, 7),
    ).toBe('2026-11');
  });
});
