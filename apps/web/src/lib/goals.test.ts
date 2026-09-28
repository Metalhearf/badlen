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

describe('what a goal really holds', () => {
  const accounts = [account('livret', '20000.00'), account('courant', '1500.00')];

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
    const vacances = goal({ id: 'g1', targetAmount: '3000.00', accountIds: ['livret'] });
    const voiture = goal({ id: 'g2', targetAmount: '12000.00', accountIds: ['livret'] });

    // Each goal, read alone, sees the account it names. That is not the defect: it is
    // what the API has already made impossible to reach by making the link exclusive.
    expect(fundingOf(vacances, accounts).funded).toBe('20000.00');
    expect(fundingOf(voiture, accounts).funded).toBe('20000.00');

    // The total, which is the figure a reader adds up in their head, counts it once.
    expect(sumFunded([vacances, voiture], accounts)).toBe('20000.00');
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
  const accounts = [account('courant', '49638.00'), account('livret', '24979.22')];

  it('divides by the linked account, and by it alone', () => {
    const c = cushionCoverage(cushion(), accounts);
    expect(c.covered).toBe(66.2);
    expect(c.funding.funded).toBe('49638.00');
    expect(c.target).toBe(3);
    // Counting the passbook the reader did not name would give a far larger figure.
    expect(c.covered).not.toBe(99.5);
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
    expect(cushionCoverage(cushion(), archived).covered).toBe(66.2);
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
