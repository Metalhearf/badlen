// @vitest-environment node
// Nothing here renders: this is arithmetic.
import { describe, expect, it } from 'vitest';
import type { AccountRow } from './accounts';
import {
  HORIZON_STEPS,
  byUrgency,
  cushionCoverage,
  dueDate,
  fundingOf,
  horizonIsOffScale,
  horizonMonthsAt,
  horizonPositionOf,
  monthsToReach,
  orderGoals,
  standingOf,
  sumFunded,
  trajectoryOf,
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

describe('what a goal really holds', () => {
  const accounts = [
    account('livret', '20000.00'),
    account('courant', '1500.00'),
    account('vide', '0.00'),
  ];

  it('sums the linked accounts and says nothing about the others', () => {
    const f = fundingOf(goal({ accountIds: ['livret'] }), accounts);
    expect(f.funded).toBe('20000.00');
    expect(f.state).toBe('over');
    expect(f.gap).toBe('17000.00');
  });

  it('reaches its target exactly without overshooting it', () => {
    const f = fundingOf(goal({ targetAmount: '20000.00', accountIds: ['livret'] }), accounts);
    expect(f.state).toBe('met');
    expect(f.gap).toBe('0.00');
  });

  it('stays underfunded when something is missing', () => {
    const f = fundingOf(goal({ targetAmount: '20000.00', accountIds: ['courant'] }), accounts);
    expect(f.state).toBe('under');
    expect(f.gap).toBe('-18500.00');
    expect(f.ratio).toBeCloseTo(0.075);
  });

  it('counts the linked accounts that are gone rather than ignoring them', () => {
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
describe('an account linked twice does not count twice', () => {
  const accounts = [account('livret', '20000.00')];

  it('one account under two goals does not double its money', () => {
    const holiday = goal({ id: 'g1', targetAmount: '3000.00', accountIds: ['livret'] });
    const car = goal({ id: 'g2', targetAmount: '12000.00', accountIds: ['livret'] });

    // Each goal, read alone, sees the account it names. That is not the defect: it is
    // what the API has already made impossible to reach by making the link exclusive.
    expect(fundingOf(holiday, accounts).funded).toBe('20000.00');
    expect(fundingOf(car, accounts).funded).toBe('20000.00');

    // The total, which is the figure a reader adds up in their head, counts it once.
    expect(sumFunded([holiday, car], accounts)).toBe('20000.00');
  });

  it('never exceeds what the reader really owns', () => {
    const owned = accounts.reduce((s, a) => s + Number(a.valueEur), 0);
    const many = [
      goal({ id: 'a', accountIds: ['livret'] }),
      goal({ id: 'b', accountIds: ['livret'] }),
      goal({ id: 'c', accountIds: ['livret', 'livret'] }),
    ];
    expect(Number(sumFunded(many, accounts))).toBeLessThanOrEqual(owned);
  });

  it('does sum two distinct accounts', () => {
    const two = [account('livret', '20000.00'), account('courant', '1500.00')];
    const a = goal({ id: 'a', accountIds: ['livret'] });
    const b = goal({ id: 'b', accountIds: ['courant'] });
    expect(sumFunded([a, b], two)).toBe('21500.00');
  });
});

/**
 * The months the cushion covers, computed once for the two screens that show them: the
 * cushion card and the Synthèse tile read this one function, rather than each dividing
 * their own way and answering one question with two figures.
 */
describe('the months the cushion covers', () => {
  const cushion = (patch: Partial<Goal> = {}): Goal =>
    goal({
      kind: 'cushion',
      targetAmount: '2250.00',
      monthlyExpenses: '750.00',
      monthsCovered: 3,
      accountIds: ['courant'],
      ...patch,
    });

  // Two liquid accounts, only one of which funds the cushion.
  const accounts = [account('courant', '18540.00'), account('livret', '9300.00')];

  it('divides by the linked account, and by it alone', () => {
    const c = cushionCoverage(cushion(), accounts);
    expect(c.covered).toBe(24.7);
    expect(c.funding.funded).toBe('18540.00');
    expect(c.target).toBe(3);
    // Counting the passbook the reader did not name would give a far larger figure.
    expect(c.covered).not.toBe(37.1);
  });

  it('does not count zero months when the linked account is gone', () => {
    const c = cushionCoverage(cushion({ accountIds: ['compte-efface'] }), accounts);
    // Zero months is a statement about the reader's money; a broken link is not one.
    expect(c.covered).toBeNull();
    expect(c.funding.missing).toBe(1);
  });

  it('counts nothing either with no linked account or no month to divide', () => {
    expect(cushionCoverage(cushion({ accountIds: [] }), accounts).covered).toBeNull();
    expect(cushionCoverage(cushion({ monthlyExpenses: '0.00' }), accounts).covered).toBeNull();
  });

  it('counts an archived account, which still holds what it holds', () => {
    const archived = [{ ...accounts[0]!, archived: true }, accounts[1]!];
    expect(cushionCoverage(cushion(), archived).covered).toBe(24.7);
  });
});

describe('the horizon, monthly then annual', () => {
  it('gives one month per step up to two years', () => {
    expect(horizonMonthsAt(0)).toBe(1);
    expect(horizonMonthsAt(9)).toBe(10);
    expect(horizonMonthsAt(23)).toBe(24);
  });

  it('moves to years past that, and runs to thirty', () => {
    expect(horizonMonthsAt(24)).toBe(36);
    expect(horizonMonthsAt(HORIZON_STEPS - 1)).toBe(360);
  });

  it('finds the position of a stored value back, on both halves', () => {
    for (const position of [0, 9, 23, 24, 30, HORIZON_STEPS - 1]) {
      expect(horizonPositionOf(horizonMonthsAt(position))).toBe(position);
    }
  });

  it('flags a stored horizon the scale has no position for', () => {
    // What a goal dated under the older, longer scale holds: the handle clamps to the
    // ceiling, the stored value says more, and the gap has to be visible.
    expect(horizonIsOffScale(480)).toBe(true);
    expect(horizonMonthsAt(horizonPositionOf(480))).toBe(360);
    // And a value on no step at all, such as thirty months between two and three years.
    expect(horizonIsOffScale(30)).toBe(true);
  });

  it('flags nothing for a horizon the scale does carry', () => {
    for (const months of [1, 10, 24, 36, 168, 360]) {
      expect(horizonIsOffScale(months)).toBe(false);
    }
  });
});

describe('what a regular contribution projects', () => {
  const accounts = [account('livret', '1000.00')];

  it('divides what is missing by a month of contributions, with no return', () => {
    const g = goal({
      targetAmount: '3000.00',
      accountIds: ['livret'],
      contributionAmount: '200.00',
      contributionFrequency: 'month',
    });
    // Ten months of contributions and not nine: there is no return in this projection.
    expect(monthsToReach(g, fundingOf(g, accounts))).toBe(10);
  });

  it('counts a week as 52/12 of a month and not as a quarter', () => {
    const g = goal({
      targetAmount: '3000.00',
      accountIds: ['livret'],
      contributionAmount: '100.00',
      contributionFrequency: 'week',
    });
    // Five months, which four weeks to a month would also have rounded to five but for
    // the wrong reason; the bound is what is checked here.
    expect(monthsToReach(g, fundingOf(g, accounts))).toBe(5);
  });

  it('rounds no rhythm to the cent before dividing, so a year of a yearly one is a year', () => {
    const reach = (
      targetAmount: string,
      contributionAmount: string,
      contributionFrequency: Goal['contributionFrequency'],
    ) => {
      const g = goal({
        targetAmount,
        accountIds: ['vide'],
        contributionAmount,
        contributionFrequency,
      });
      return monthsToReach(g, fundingOf(g, [account('vide', '0.00')]));
    };
    expect(reach('1000.00', '1000.00', 'year')).toBe(12);
    expect(reach('1000.00', '100.00', 'quarter')).toBe(30);
    expect(reach('1300.00', '10.00', 'week')).toBe(30);
  });

  /* Audit finding: a goal with no linked account held nothing, so its stated rhythm was
     counted from zero every day and the goal slid to "late" on its own. */
  it('projects nothing for a goal with no linked account', () => {
    const g = goal({
      targetAmount: '1000.00',
      accountIds: [],
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });
    expect(monthsToReach(g, fundingOf(g, accounts))).toBeNull();
  });

  it('projects nothing with no contribution, nor on a goal already reached', () => {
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

describe('where a goal stands', () => {
  const accounts = [account('livret', '20000.00')];
  const today = new Date('2026-08-06T00:00:00.000Z');

  it('is running while its date is ahead of it', () => {
    const g = goal({ horizonMonths: 24, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('running');
  });

  it('is overdue when its date has passed without it being reached', () => {
    const g = goal({ horizonMonths: 3, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('overdue');
  });

  it('is reached, and stays reached once the date has passed', () => {
    const g = goal({ horizonMonths: 3, accountIds: ['livret'] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('reached');
  });

  it('has no date when the reader gave it none', () => {
    const g = goal({ horizonMonths: null, accountIds: [] });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('undated');
    expect(dueDate(g)).toBeNull();
  });

  it('counts its horizon from the day it was created', () => {
    expect(
      dueDate(goal({ horizonMonths: 10 }))
        ?.toISOString()
        .slice(0, 7),
    ).toBe('2026-11');
  });
});

/**
 * The subtraction between the two halves of a goal, and the four silences around it.
 *
 * Every goal below states its own `createdAt`, because the months left are counted from
 * today to the date and the date is counted from the day the goal was made: a fixture
 * reusing one creation day would have tested one horizon over and over.
 */
describe('whether the rhythm lands on the date', () => {
  const today = new Date('2026-08-06T00:00:00.000Z');
  // Linked but empty: a goal with no account at all is not projected (see `monthsToReach`).
  const empty: AccountRow[] = [account('vide', '0.00')];
  /** A goal made this month, so the months left are its horizon. */
  const fresh = (patch: Partial<Goal>) =>
    goal({ createdAt: '2026-08-01T00:00:00.000Z', accountIds: ['vide'], ...patch });

  it('is on time when the contributions land well before the date', () => {
    // Twenty months left, a tenth of them is two, and eighteen months of contributions
    // cover the target: two months of slack is the band itself, which is still on time.
    const g = fresh({
      horizonMonths: 20,
      targetAmount: '1800.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBe('onTime');
  });

  it('is close when it lands inside the last tenth of the horizon', () => {
    const g = fresh({
      horizonMonths: 20,
      targetAmount: '1900.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBe('close');
  });

  it('is behind from the first month past the date', () => {
    const g = fresh({
      horizonMonths: 20,
      targetAmount: '2100.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBe('behind');
  });

  /**
   * What the goal already holds shortens the projection, so the state is about the whole
   * goal and not only about its rhythm. The same plan, with and without a funded account.
   */
  it('counts what the linked accounts already hold', () => {
    const accounts = [account('livret', '1000.00')];
    const g = goal({
      createdAt: '2026-08-01T00:00:00.000Z',
      horizonMonths: 20,
      targetAmount: '2100.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
      accountIds: ['livret'],
    });
    expect(trajectoryOf(g, fundingOf(g, accounts), today)).toBe('onTime');
  });

  /**
   * The months left and the horizon part company on any goal not made this month, and it
   * is the first of the two the slack is read on.
   */
  it('counts the months left over the date, not the horizon it was given', () => {
    // Made two years ago with a four-year horizon: twenty-four months left, not
    // forty-eight, and twenty-two months of contributions to make. A slack of two
    // against a band of 4.8 months is thin; read on the horizon it would have been
    // twenty-six months of slack and comfortably on time.
    const g = goal({
      createdAt: '2024-08-01T00:00:00.000Z',
      horizonMonths: 48,
      targetAmount: '2200.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
      accountIds: ['vide'],
    });
    expect(monthsToReach(g, fundingOf(g, empty))).toBe(22);
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBe('close');
  });

  it('says nothing of a goal that states no rhythm', () => {
    const g = fresh({ horizonMonths: 20, targetAmount: '1800.00' });
    // Not a fourth state: there is no projection to compare, and the row falls back on
    // its standing, which is all a goal with no contribution ever had.
    expect(monthsToReach(g, fundingOf(g, empty))).toBeNull();
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBeNull();
  });

  it('says nothing of a goal with no date to land on', () => {
    const g = fresh({
      horizonMonths: null,
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBeNull();
  });

  it('says nothing of a goal already reached, whose standing is the answer', () => {
    const accounts = [account('livret', '20000.00')];
    const g = goal({
      createdAt: '2026-08-01T00:00:00.000Z',
      horizonMonths: 20,
      targetAmount: '1800.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
      accountIds: ['livret'],
    });
    expect(standingOf(g, fundingOf(g, accounts), today)).toBe('reached');
    expect(trajectoryOf(g, fundingOf(g, accounts), today)).toBeNull();
  });

  it('says nothing of a goal whose date has already passed', () => {
    const g = goal({
      createdAt: '2020-01-01T00:00:00.000Z',
      horizonMonths: 12,
      targetAmount: '1800.00',
      contributionAmount: '100.00',
      contributionFrequency: 'month',
      accountIds: [],
    });
    expect(standingOf(g, fundingOf(g, empty), today)).toBe('overdue');
    // The question was asked by the date itself and answered the hard way; a projection
    // badge beside that row would be asking it again.
    expect(trajectoryOf(g, fundingOf(g, empty), today)).toBeNull();
  });
});

describe('the order the projects are read in', () => {
  const accounts = [account('livret', '20000.00')];
  const today = new Date('2026-08-06T00:00:00.000Z');
  const names = (goals: Goal[]) => byUrgency(goals, accounts, today).map((g) => g.name);

  it('puts what has slipped first and what is done last', () => {
    expect(
      names([
        goal({ id: 'a', name: 'atteint', horizonMonths: 3, accountIds: ['livret'] }),
        goal({ id: 'b', name: 'sans date', horizonMonths: null }),
        goal({ id: 'c', name: 'en retard', horizonMonths: 3 }),
        goal({ id: 'd', name: 'en cours', horizonMonths: 24 }),
      ]),
    ).toEqual(['en retard', 'en cours', 'sans date', 'atteint']);
  });

  it('reads the nearest date first inside one standing', () => {
    expect(
      names([
        goal({ id: 'a', name: 'dans deux ans', horizonMonths: 24 }),
        goal({ id: 'b', name: 'dans dix mois', horizonMonths: 10 }),
        goal({ id: 'c', name: 'dans un an', horizonMonths: 12 }),
      ]),
    ).toEqual(['dans dix mois', 'dans un an', 'dans deux ans']);
  });

  it("leaves the answer's own order where nothing tells two apart", () => {
    // Two undated projects have no date to compare, and a list that reshuffled them
    // between two renders would move a row under the reader's pointer.
    expect(
      names([
        goal({ id: 'a', name: 'premier', horizonMonths: null }),
        goal({ id: 'b', name: 'second', horizonMonths: null }),
      ]),
    ).toEqual(['premier', 'second']);
  });

  it('does not touch the array it is given', () => {
    const goals = [goal({ id: 'a', horizonMonths: 24 }), goal({ id: 'b', horizonMonths: 3 })];
    byUrgency(goals, accounts, today);
    expect(goals.map((g) => g.id)).toEqual(['a', 'b']);
  });
});

describe('the order the reader asks for', () => {
  const accounts = [
    account('petit', '500.00'),
    account('gros', '2500.00'),
    account('vide', '0.00'),
  ];
  const today = new Date('2026-08-06T00:00:00.000Z');
  const names = (goals: Goal[], order: Parameters<typeof orderGoals>[3]) =>
    orderGoals(goals, accounts, today, order).map((g) => g.name);

  const saving = (patch: Partial<Goal>) =>
    goal({
      contributionAmount: '100.00',
      contributionFrequency: 'month',
      accountIds: ['vide'],
      ...patch,
    });

  it('reads the soonest reachable date first', () => {
    expect(
      names(
        [
          saving({ id: 'a', name: 'lointain', targetAmount: '3000.00' }),
          saving({ id: 'b', name: 'proche', targetAmount: '300.00' }),
          saving({ id: 'c', name: 'moyen', targetAmount: '900.00' }),
        ],
        'date',
      ),
    ).toEqual(['proche', 'moyen', 'lointain']);
  });

  it('keeps a project with no reachable date in the list, at its end', () => {
    // No contribution to project with, and a target already covered: two silences, one
    // place. Dropping either would answer a question about order by hiding a row.
    expect(
      names(
        [
          goal({ id: 'a', name: 'sans versement' }),
          saving({ id: 'b', name: 'en chemin', targetAmount: '900.00' }),
          saving({ id: 'c', name: 'atteint', targetAmount: '300.00', accountIds: ['petit'] }),
        ],
        'date',
      ),
    ).toEqual(['en chemin', 'sans versement', 'atteint']);
  });

  it('reads the most advanced first', () => {
    expect(
      names(
        [
          goal({ id: 'a', name: 'vide', targetAmount: '3000.00' }),
          goal({ id: 'b', name: 'plein', targetAmount: '2500.00', accountIds: ['gros'] }),
          goal({ id: 'c', name: 'entamé', targetAmount: '2500.00', accountIds: ['petit'] }),
        ],
        'completion',
      ),
    ).toEqual(['plein', 'entamé', 'vide']);
  });

  it('groups by standing, what has slipped first', () => {
    expect(
      names(
        [
          goal({ id: 'a', name: 'sans date', horizonMonths: null }),
          goal({ id: 'b', name: 'en retard', horizonMonths: 3 }),
          goal({ id: 'c', name: 'en cours', horizonMonths: 24 }),
        ],
        'standing',
      ),
    ).toEqual(['en retard', 'en cours', 'sans date']);
  });

  it("leaves the answer's own order where two compare equal, under every criterion", () => {
    const pair = [
      goal({ id: 'a', name: 'premier', horizonMonths: null }),
      goal({ id: 'b', name: 'second', horizonMonths: null }),
    ];
    for (const order of ['urgency', 'date', 'completion', 'standing'] as const) {
      expect(names(pair, order)).toEqual(['premier', 'second']);
    }
  });

  it('does not touch the array it is given', () => {
    const goals = [goal({ id: 'a', horizonMonths: 24 }), goal({ id: 'b', horizonMonths: 3 })];
    orderGoals(goals, accounts, today, 'completion');
    expect(goals.map((g) => g.id)).toEqual(['a', 'b']);
  });
});
