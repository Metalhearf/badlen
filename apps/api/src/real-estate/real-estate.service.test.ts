import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { LOAN_TERM_MAX_MONTHS, loanInstalment } from '@badlen/shared';
import { PatchAccountDto } from '../accounts/dto';
import { emptyDatabase } from '../common/test-db';
import { RealEstateService } from './real-estate.service';

interface Stated {
  balance: string;
  date: Date;
}

/** An account of the reader `u1`, with the balances stated on it. */
type Held = Record<string, unknown> & { id: string; manualBalances: Stated[] };

async function makeService(accounts: Held[]) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  await seed(
    'Account',
    accounts.map(({ manualBalances: _, ...account }) => ({ userId: 'u1', ...account })),
  );
  await seed(
    'ManualBalance',
    accounts.flatMap((a) => a.manualBalances.map((b) => ({ accountId: a.id, ...b }))),
  );
  return new RealEstateService(db);
}

// The stored rows always carry the day the figure was stated, and the payload now
// hands that day on: a fixture without one is not a balance this service can meet.
const stated = (v: string, date = '2026-06-30'): Stated => ({
  balance: v,
  date: new Date(`${date}T00:00:00.000Z`),
});

describe('RealEstateService.computeForUser', () => {
  it('pairs 1 000 properties with their loans in linear time, where they took 12 s', async () => {
    const n = 1_000;
    const svc = await makeService([
      ...[...Array(n).keys()].map((i) => ({
        id: `p${i}`,
        type: 'real_estate',
        name: 'Bien',
        linkedAccountId: null,
        manualBalances: [stated('1000')],
      })),
      ...[...Array(n).keys()].map((i) => ({
        id: `l${i}`,
        type: 'loan',
        name: 'Prêt',
        linkedAccountId: `p${i % 2 ? i - 1 : i}`,
        manualBalances: [stated('400')],
      })),
    ]);
    const t0 = performance.now();
    const res = await svc.computeForUser('u1');
    // The call reads its 2 000 accounts from the database too: 0.3 s alone, three times
    // that beside the web suite. The pairing this guards took 12 s.
    expect(performance.now() - t0).toBeLessThan(4_000);
    expect(res.properties[0]!.equity).toBe(200);
    expect(res.properties[1]!.equity).toBe(1000);
  });

  it('amortizes a fixed-rate loan (payment, total interest, payoff, zero balance)', async () => {
    const svc = await makeService([
      {
        id: 'loan1',
        type: 'loan',
        name: 'Prêt immobilier',
        institution: 'Banque du Toucan',
        openedAt: new Date('2015-01-15'),
        loanOriginalPrincipal: '200000',
        loanRatePct: '2.4',
        loanTermMonths: 240,
        linkedAccountId: null,
        manualBalances: [stated('120000')],
      },
    ]);
    const res = await svc.computeForUser('u1');
    expect(res.loans).toHaveLength(1);
    const l = res.loans[0]!;
    const sch = l.schedule!;
    // Annuity payment for 200000 at 2.4% over 240 months.
    expect(sch.monthlyPayment).toBeCloseTo(1050.09, 1);
    expect(sch.totalInterest).toBeCloseTo(1050.09 * 240 - 200000, 0);
    // The day as it was entered: the amortization snaps to the first of the month to
    // walk its schedule, but what the payload serves is the reader's own datum.
    expect(l.startDate).toBe('2015-01-15');
    expect(sch.points[0]!.date).toBe('2015-01-01');
    expect(sch.payoffDate).toBe('2035-01-01');
    // Fully amortized: the last schedule point is a zero balance.
    expect(sch.points.at(-1)!.balance).toBeCloseTo(0, 1);
    /* The identity holds INSIDE the model, between `paidPrincipal` and the model's own
       balance, never against `remainingBalance`, which is the reader's 120 000 and is
       under no obligation to fit the schedule's arithmetic. Written the other way round,
       this assertion was the very confusion the two names now keep apart. */
    expect(sch.paidPrincipal + sch.modelledBalance).toBeCloseTo(200000, 0);
    expect(l.remainingBalance).toBe(120000);
    expect(sch.progressPct).toBeGreaterThan(0);
    expect(sch.progressPct).toBeLessThan(100);
    // The current payment splits into principal and interest summing to the payment.
    expect(sch.currentPrincipal + sch.currentInterest).toBeCloseTo(sch.monthlyPayment, 1);
  });

  /**
   * The schedule and the mortgage simulator quote one loan, and used to quote it twice.
   * The formula was written here and again in the tool, character for character, and the
   * tool had since gained a term this copy never did: the borrower's insurance. So the
   * fiche and the simulator answered a reader with two monthly payments for one loan, and
   * this side's answer is the one that feeds `loanMonthly`, the debt ratio and the "below
   * / above the HCSF ceiling" verdict.
   *
   * Both sides call `loanInstalment` now. This side passes no `insurancePct` because no
   * column carries one, the omission is a named missing input rather than a missing
   * branch in a second copy of the formula, and it is what the assertion below states.
   */
  it('quotes the instalment the simulators quote, insurance excepted', async () => {
    const svc = await makeService([
      {
        id: 'loan1',
        type: 'loan',
        name: 'Prêt immobilier',
        institution: null,
        openedAt: new Date('2015-01-15'),
        loanOriginalPrincipal: '200000',
        loanRatePct: '2.4',
        loanTermMonths: 240,
        linkedAccountId: null,
        manualBalances: [stated('120000')],
      },
    ]);
    const terms = { principal: 200_000, ratePct: 2.4, termMonths: 240 };
    const monthly = (await svc.computeForUser('u1')).loans[0]!.schedule!.monthlyPayment;

    // To the cent, which is what the response carries: the service rounds its figures
    // before returning them.
    expect(monthly).toBeCloseTo(loanInstalment(terms).payment, 2);

    // And the whole of the difference with what a reader is quoted in the simulator is
    // the premium this side has nowhere to read: 25 EUR a month at 0.15 % a year.
    const insured = loanInstalment({ ...terms, insurancePct: 0.15 });
    expect(insured.monthly - monthly).toBeCloseTo(insured.insurance, 2);
    expect(insured.insurance).toBeCloseTo(25, 6);
  });

  it('pairs a property with its financing loan and computes equity + LTV', async () => {
    const svc = await makeService([
      {
        id: 'house',
        type: 'real_estate',
        name: 'Maison',
        institution: null,
        openedAt: new Date('2015-01-15'),
        loanOriginalPrincipal: null,
        loanRatePct: null,
        loanTermMonths: null,
        linkedAccountId: null,
        manualBalances: [stated('300000', '2021-04-18')],
      },
      {
        id: 'loan1',
        type: 'loan',
        name: 'Prêt',
        institution: null,
        openedAt: new Date('2015-01-15'),
        loanOriginalPrincipal: '200000',
        loanRatePct: '2.4',
        loanTermMonths: 240,
        linkedAccountId: 'house',
        manualBalances: [stated('120000')],
      },
    ]);
    const res = await svc.computeForUser('u1');
    expect(res.properties).toHaveLength(1);
    const p = res.properties[0]!;
    expect(p.value).toBe(300000);
    expect(p.loan?.accountId).toBe('loan1');
    // Equity = value - what the loan OWES, which is the 120 000 the reader stated and not
    // the 140 000-odd its schedule would imply five years short of the end.
    expect(p.loan!.remainingBalance).toBe(120000);
    expect(p.loan!.schedule!.modelledBalance).not.toBeCloseTo(120000, 0);
    expect(p.equity).toBe(300000 - 120000);
    expect(p.ltv).toBeCloseTo(40, 6);
    expect(res.totals.equity).toBeCloseTo(res.totals.propertyValue - res.totals.debt, 1);
  });

  it('takes every loan a property funds off its equity', async () => {
    const loan = (id: string, owed: string) => ({
      id,
      type: 'loan',
      name: id,
      institution: null,
      openedAt: null,
      loanOriginalPrincipal: null,
      loanRatePct: null,
      loanTermMonths: null,
      linkedAccountId: 'house',
      manualBalances: [stated(owed)],
    });
    const svc = await makeService([
      {
        id: 'house',
        type: 'real_estate',
        name: 'Maison',
        institution: null,
        openedAt: null,
        linkedAccountId: null,
        manualBalances: [stated('300000')],
      },
      loan('main', '150000'),
      loan('ptz', '40000'),
    ]);
    const res = await svc.computeForUser('u1');
    const p = res.properties[0]!;
    expect(p.equity).toBe(110000);
    expect(p.ltv).toBeCloseTo(63.33, 2);
    expect(p.equity).toBe(res.totals.equity);
  });

  /**
   * A loan without terms has no schedule and still owes what its reader stated.
   *
   * Dropped from the response entirely, it puts 18 000 EUR of a reader's borrowings on no
   * screen at all while net worth goes on subtracting them. `schedule: null` is the whole
   * of what missing terms mean: no split, no payoff day, no progress, and a capital
   * restant du like any other loan's.
   */
  it('serves a loan with no terms, with its balance and no schedule', async () => {
    const svc = await makeService([
      {
        id: 'loanx',
        type: 'loan',
        name: 'Prêt conso',
        institution: null,
        openedAt: null,
        loanOriginalPrincipal: null,
        loanRatePct: null,
        loanTermMonths: null,
        linkedAccountId: null,
        manualBalances: [stated('5000')],
      },
    ]);
    const res = await svc.computeForUser('u1');
    expect(res.loans).toHaveLength(1);
    const l = res.loans[0]!;
    expect(l.schedule).toBeNull();
    expect(l.startDate).toBeNull();
    expect(l.termMonths).toBeNull();
    expect(l.remainingBalance).toBe(5000);
    expect(res.totals.debt).toBe(5000);
  });
});

describe('a loan term past fifty years', () => {
  it('is refused by the edit route', () => {
    const fields = (loanTermMonths: number) =>
      validateSync(plainToInstance(PatchAccountDto, { loanTermMonths })).map((e) => e.property);
    expect(fields(LOAN_TERM_MAX_MONTHS)).toEqual([]);
    expect(fields(2147483647)).toEqual(['loanTermMonths']);
    expect(fields(240.5)).toEqual(['loanTermMonths']);
  });

  it('builds no schedule when one is already stored', async () => {
    const svc = await makeService([
      {
        id: 'loan1',
        type: 'loan',
        name: 'Prêt',
        institution: null,
        openedAt: new Date('2015-01-15'),
        loanOriginalPrincipal: '200000',
        loanRatePct: '2.4',
        loanTermMonths: 2147483647,
        linkedAccountId: null,
        manualBalances: [stated('120000')],
      },
    ]);
    const started = performance.now();
    const res = await svc.computeForUser('u1');
    expect(performance.now() - started).toBeLessThan(1000);
    expect(res.loans[0]!.schedule).toBeNull();
    expect(res.loans[0]!.remainingBalance).toBe(120000);
  });
});
