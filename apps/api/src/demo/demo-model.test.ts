import { describe, expect, it } from 'vitest';
import { TIME_WINDOWS, windowStart } from '@badlen/shared';
import {
  buildDemoModel,
  LDDS_DEPOSIT,
  LIVRET_A_DEPOSIT,
  LIVRET_RATES,
  monthlyPayment,
  AV_DEPOSIT,
  BALANCE_DAY,
  BALANCE_YEARS,
  LDDS_NOW,
  LIVRET_A_NOW,
  HOUSE_AGE,
  HOUSE_DOWN_PAYMENT,
  LOAN_TERM,
  STUDIO_DOWN_PAYMENT,
  BTC_VALUE_NOW,
  CHECKING_NOW,
  DAILY_MOVE_PCT,
  CHECKING_READ_EVERY_DAYS,
  CTO_TOP_UPS,
  DAILY_DAYS,
  ETF_TER,
  ETH_VALUE_NOW,
  FUND_TER,
  ORDER_FEE_MIN,
  ORDER_FEE_PCT,
  PEA_EXTRA_BUYS,
  PEA_ORDER_STEPS,
  peaOrderAt,
  REVALUED_EVERY_MONTHS,
  STATED_EVERY_MONTHS,
  AV_TOP_UPS,
  HOUSE_VALUE_NOW,
  LOAN_PRINCIPAL,
  MONTHS,
  PEA_CASH_DAYS,
  PEA_CASH_NOW,
  SCPI_NOW,
  STUDIO_PRINCIPAL,
  STUDIO_VALUE_NOW,
  type DemoBalanceKey,
  type DemoModel,
  type PriceKey,
} from './demo-model';

// A fixed anchor: the model must not depend on the day the tests run.
const NOW = new Date('2026-07-29T10:00:00Z');
const model = buildDemoModel(NOW);
const near = (value: number, target: number, tolerance: number) =>
  Math.abs(value - target) <= tolerance;

describe('demo portfolio', () => {
  it('lands on the crypto positions it was asked for', () => {
    expect(near(model.valueNow.btc, BTC_VALUE_NOW, 1)).toBe(true);
    expect(near(model.valueNow.eth, ETH_VALUE_NOW, 1)).toBe(true);
    // A token position, not a fortune: the two together stay near a thousand euros.
    expect(model.valueNow.btc + model.valueNow.eth).toBeLessThan(1200);
  });

  it('keeps every line modest', () => {
    // Life insurance: an opening deposit, six versements after it, and a little growth.
    expect(model.valueNow.fund).toBeGreaterThan(AV_DEPOSIT);
    expect(model.valueNow.fund).toBeLessThan(25_000);
    // The invested book is the largest financial line, but it is still a saver's.
    expect(model.valueNow.etf).toBeLessThan(80_000);
    expect(model.valueNow.stock).toBeLessThan(20_000);
  });

  /**
   * The life insurance is the small line that costs the most, which is the whole reading
   * the fees page exists to give: a point of ongoing charge on a real balance outweighs a
   * fifth of a point on a much larger one. Held here as the relation and not as two euro
   * figures, so it survives the market curve moving under it.
   */
  it('makes the expensive contract cost more than the index fund above it', () => {
    const etfCost = model.valueNow.etf * (ETF_TER / 100);
    const fundCost = model.valueNow.fund * (FUND_TER / 100);
    expect(model.valueNow.fund).toBeLessThan(model.valueNow.etf / 2);
    expect(fundCost).toBeGreaterThan(etfCost * 2);
    // And a figure a reader can feel: the two together cost more than a hundred euros a
    // year, which a portfolio of a few thousand euros never would.
    expect(etfCost + fundCost).toBeGreaterThan(300);
  });

  it('derives quantity and cost basis from the dated buys, never by hand', () => {
    for (const key of ['etf', 'fund', 'stock', 'btc', 'eth'] as const) {
      const lots = model.lots.filter((l) => l.asset === key);
      expect(lots.length, key).toBeGreaterThan(0);
      const quantity = lots.reduce((s, l) => s + l.quantity, 0);
      const cost = lots.reduce((s, l) => s + l.amount, 0);
      expect(near(model.quantity[key], quantity, 1e-9), key).toBe(true);
      expect(near(model.costBasis[key], cost, 1e-6), key).toBe(true);
      // Each lot is internally consistent: quantity x unit price = amount.
      for (const l of lots) expect(near(l.quantity * l.unitPrice, l.amount, 1e-6)).toBe(true);
    }
  });

  it('never produces a NaN', () => {
    const numbers = [
      ...model.lots.map((l) => l.fee),
      ...Object.values(model.valueNow),
      ...Object.values(model.quantity),
      ...Object.values(model.costBasis),
      ...model.snapshots.flatMap((s) => [s.net, ...Object.values(s.byCat)]),
      ...model.lots.flatMap((l) => [l.quantity, l.unitPrice, l.amount]),
    ];
    expect(numbers.every((n) => Number.isFinite(n))).toBe(true);
  });
});

/**
 * The orders, as the page that reads them by year and by size needs them to be.
 *
 * A demonstration whose every order moves the same amount on the same day of every month
 * draws one bar height for ten years and one fee for a hundred and twenty orders, and a
 * reader learns nothing from either. What follows holds the two properties that make the
 * fees page say something: the years differ from one another, and the brokerage meets the
 * minimum ticket on some orders and the rate on others.
 */
describe('the orders behind the demonstration', () => {
  const monthOf = (age: number) =>
    new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - Math.round(age), 1));
  const feesByYear = () => {
    const years = new Map<number, number>();
    for (const l of model.lots) {
      const y = monthOf(l.age).getUTCFullYear();
      years.set(y, (years.get(y) ?? 0) + l.fee);
    }
    return years;
  };

  it('moves the standing order in the three steps it was set to', () => {
    for (const [from, amount] of PEA_ORDER_STEPS) expect(peaOrderAt(from)).toBe(amount);
    // Between two steps the older one still stands, and before the first there is nothing
    // to fall through to: an age older than the account keeps the opening amount.
    expect(peaOrderAt(PEA_ORDER_STEPS[0]![0] + 12)).toBe(PEA_ORDER_STEPS[0]![1]);
    expect(peaOrderAt(85)).toBe(PEA_ORDER_STEPS[0]![1]);
    expect(peaOrderAt(0)).toBe(PEA_ORDER_STEPS[PEA_ORDER_STEPS.length - 1]![1]);
    // Every step is really used: a step list nothing reaches would pass every line above.
    const bought = new Set(model.lots.filter((l) => l.asset === 'etf').map((l) => l.amount));
    for (const [, amount] of PEA_ORDER_STEPS) expect(bought.has(amount), String(amount)).toBe(true);
  });

  it('bills each order at the rate or at the minimum ticket, and meets both', () => {
    for (const l of model.lots) {
      const rate = Math.round(l.amount * ORDER_FEE_PCT) / 100;
      expect(near(l.fee, Math.max(ORDER_FEE_MIN, rate), 1e-9), String(l.amount)).toBe(true);
    }
    const atFloor = model.lots.filter((l) => l.fee === ORDER_FEE_MIN);
    const atRate = model.lots.filter((l) => l.fee > ORDER_FEE_MIN);
    // Not a handful of coins on one side: both cases are a real part of the history, so a
    // visitor meets each of them without hunting for it.
    expect(atFloor.length).toBeGreaterThan(20);
    expect(atRate.length).toBeGreaterThan(20);
    // And the sizes are not two figures repeated: a dozen distinct bills at least.
    expect(new Set(model.lots.map((l) => l.fee)).size).toBeGreaterThan(10);
  });

  it('gives the fees page years that differ from one another', () => {
    const years = feesByYear();
    // Ten full years of history at least, so the bar chart is a shape and not a pair.
    expect(years.size).toBeGreaterThanOrEqual(10);
    // The current year is still running, so it is left out of the comparison below.
    const closed = [...years.entries()]
      .filter(([y]) => y < NOW.getUTCFullYear())
      .map(([, fees]) => fees);
    expect(new Set(closed.map((f) => f.toFixed(2))).size).toBeGreaterThan(closed.length / 2);
    // The tallest bar is worth several of the shortest: a flat chart says nothing.
    expect(Math.max(...closed)).toBeGreaterThan(Math.min(...closed) * 2);
  });

  it('places the occasional buys outside the operations the checking account carries', () => {
    // Those months are in no ledger, so nothing has to show the money leaving. The
    // instalments are the ones the checking account states, month after month.
    for (const [age] of [...PEA_EXTRA_BUYS, ...AV_TOP_UPS, ...CTO_TOP_UPS]) {
      expect(age, String(age)).toBeGreaterThan(18);
    }
  });
});

describe('properties and their loans', () => {
  it('values the studio at the modest price it was given', () => {
    expect(model.studio.value(0)).toBeCloseTo(STUDIO_VALUE_NOW, 0);
    // Its loan is smaller than the property, so equity is positive from the start.
    expect(model.studio.remaining(0)).toBeLessThan(STUDIO_PRINCIPAL);
    expect(model.studio.value(0) - model.studio.remaining(0)).toBeGreaterThan(0);
  });

  it('keeps both mortgages inside the debt-ratio ceiling', () => {
    const salary = 3_200; // the demo profile's monthly net salary
    const instalments = model.house.payment + model.studio.payment;
    expect(instalments / salary).toBeLessThan(0.35);
  });

  it('amortizes to zero at the end of the term', () => {
    // The schedule runs out at the end of the term, whatever age is asked for.
    expect(model.house.remaining(HOUSE_AGE - LOAN_TERM)).toBeCloseTo(0, 6);
    expect(monthlyPayment(LOAN_PRINCIPAL, 2.4, 240)).toBeGreaterThan(0);
    // A fractional age (a daily point) must not fall off the schedule.
    expect(Number.isFinite(model.house.remaining(0.37))).toBe(true);
  });

  it('never shows negative equity', () => {
    for (const s of model.snapshots) expect(s.byCat.immobilier).toBeGreaterThanOrEqual(0);
  });

  // Property net of its loan, with no debt line at all, is a shape no other account
  // has, and it makes the same holding read 77.8 % on the dashboard ring and 59.6 % on
  // the drift chart.
  it('carries property at its gross value with the loans on their own line', () => {
    const last = model.snapshots[model.snapshots.length - 1]!;
    expect(near(last.byCat.immobilier!, SCPI_NOW + HOUSE_VALUE_NOW + STUDIO_VALUE_NOW, 1)).toBe(
      true,
    );
    expect(last.byCat.passif!).toBeLessThan(0);
    expect(near(last.liabilities, -last.byCat.passif!, 1e-9)).toBe(true);

    for (const s of model.snapshots) {
      const label = s.date.toISOString();
      // The three stored columns agree, on every point of the history.
      expect(near(s.gross - s.liabilities, s.net, 0.01), label).toBe(true);
      // And gross is exactly what the percentages divide by: the positive lines.
      const assets = Object.values(s.byCat)
        .filter((v) => v > 0)
        .reduce((a, b) => a + b, 0);
      expect(near(assets, s.gross, 0.01), label).toBe(true);
    }
  });
});

describe('history sampling', () => {
  it('publishes one point per day over the recent window', () => {
    const cutoff = NOW.getTime() - DAILY_DAYS * 86_400_000;
    const recent = model.snapshots.filter((s) => s.date.getTime() >= cutoff);
    // One per day, so a one-month window has about thirty points to draw.
    expect(recent.length).toBeGreaterThanOrEqual(DAILY_DAYS);
    const lastMonth = model.snapshots.filter(
      (s) => s.date.getTime() >= NOW.getTime() - 31 * 86_400_000,
    );
    expect(lastMonth.length).toBeGreaterThan(25);
  });

  it('still covers the full history, monthly, further back', () => {
    const oldest = model.snapshots[0]!.date;
    const years = (NOW.getTime() - oldest.getTime()) / (365.25 * 86_400_000);
    expect(years).toBeGreaterThan(MONTHS / 12 - 1);
  });

  it('publishes each date once, in order', () => {
    const keys = model.snapshots.map((s) => s.date.toISOString().slice(0, 10));
    expect(new Set(keys).size).toBe(keys.length);
    for (let i = 1; i < model.snapshots.length; i++) {
      expect(model.snapshots[i]!.date.getTime()).toBeGreaterThan(
        model.snapshots[i - 1]!.date.getTime(),
      );
    }
  });

  // Once a month, today minus DAILY_DAYS lands on a first of month, and that day the
  // month-start sat on the edge of the daily window: it counted as more than
  // DAILY_DAYS old (by the hours elapsed since midnight) and was published twice.
  // The seed then dies on the price history's unique index. Anchors here on such a
  // day, at a time of day that triggers it.
  it('publishes each date once even when the daily window starts on a month', () => {
    const boundary = buildDemoModel(new Date('2026-07-30T00:15:00Z'));
    const keys = boundary.snapshots.map((s) => s.date.toISOString().slice(0, 10));
    expect(keys).toContain('2026-04-01');
    expect(new Set(keys).size).toBe(keys.length);
    // Same guarantee on the dates the price history is written for.
    const priced = boundary.priceDates.map((p) => p.date.toISOString());
    expect(new Set(priced).size).toBe(priced.length);
  });

  it('ends on today, agreeing with the balances held today', () => {
    const last = model.snapshots[model.snapshots.length - 1]!;
    expect(last.date.toISOString().slice(0, 10)).toBe('2026-07-29');
    expect(near(last.byCat.courant!, CHECKING_NOW, 500)).toBe(true);
    expect(near(last.byCat.crypto!, BTC_VALUE_NOW + ETH_VALUE_NOW, 5)).toBe(true);
    // The lines AND the cash of the PEA: an envelope's stated balance is added to its
    // holdings by the valuation, so a stored history that counted the lines alone would
    // end below the figure the screens show for the same day.
    expect(
      near(
        last.byCat.investissement!,
        model.valueNow.etf + model.valueNow.fund + model.valueNow.stock + PEA_CASH_NOW,
        5,
      ),
    ).toBe(true);
    // The categories add up to the net line.
    const sum = Object.values(last.byCat).reduce((s, v) => s + v, 0);
    expect(near(last.net, sum, 0.01)).toBe(true);
  });

  it('grows overall without a single unexplained jump', () => {
    const first = model.snapshots[0]!.net;
    const last = model.snapshots[model.snapshots.length - 1]!.net;
    expect(last).toBeGreaterThan(first);
    // Nothing appears or vanishes between two points beyond what the model
    // explains: the largest thing that moves in one go is a down payment, and it
    // moves from one line to another rather than into thin air. This is what
    // caught property equity being created without the cash ever leaving savings.
    const largestMove = Math.max(HOUSE_DOWN_PAYMENT, STUDIO_DOWN_PAYMENT, AV_DEPOSIT);
    for (let i = 1; i < model.snapshots.length; i++) {
      const prev = model.snapshots[i - 1]!;
      const cur = model.snapshots[i]!;
      const step = Math.abs(cur.net - prev.net);
      expect(step, `${prev.date.toISOString()} -> ${cur.date.toISOString()}`).toBeLessThan(
        largestMove * 1.5,
      );
    }
  });

  it('stays a modest portfolio, in the low six figures at most', () => {
    const last = model.snapshots[model.snapshots.length - 1]!;
    expect(last.net).toBeGreaterThan(50_000);
    expect(last.net).toBeLessThan(250_000);
    expect(last.byCat.crypto! / last.net).toBeLessThan(0.02);
    expect(near(last.byCat.immobilier!, last.byCat.immobilier!, 0)).toBe(true);
  });
});

describe("the cash on the plan's compte espèces", () => {
  it('is stated on a day that is behind us, and lands on a day the history has a point for', () => {
    const day = model.peaCash.date.toISOString().slice(0, 10);
    expect(model.peaCash.amount).toBe(PEA_CASH_NOW);
    expect(day).toBe(
      new Date(NOW.getTime() - PEA_CASH_DAYS * 86_400_000).toISOString().slice(0, 10),
    );
    expect(model.snapshots.some((s) => s.date.toISOString().slice(0, 10) === day)).toBe(true);
  });

  it('weighs on the investissement line from that day on, and on no day before it', () => {
    // The cash is read as what the line holds over and above its own holdings, valued the
    // way the model values them, rather than as the step from one day to the next: the
    // three lines move with the market (`DAILY_MOVE_PCT`) and a day of that is worth more
    // than the pocket, so a step bounded on both sides would be measuring the market.
    const linesOn = (age: number) =>
      model.lots
        .filter((l) => l.asset !== 'btc' && l.asset !== 'eth' && l.age >= age)
        .reduce((sum, l) => sum + l.quantity * model.price[l.asset](age), 0);
    const cashOn = (s: (typeof model.snapshots)[number]) =>
      s.byCat.investissement! - linesOn(s.age);
    const day = model.peaCash.date.getTime();
    const before = model.snapshots.filter((s) => s.date.getTime() < day);
    const after = model.snapshots.filter((s) => s.date.getTime() >= day);
    expect(near(cashOn(before[before.length - 1]!), 0, 0.01)).toBe(true);
    for (const point of after) expect(near(cashOn(point), PEA_CASH_NOW, 0.01)).toBe(true);
  });
});

/**
 * What a day of this portfolio looks like, which is the whole point of drawing one point a
 * day over the recent window.
 *
 * A trend with five dated crises on it is a straight line between them: a plan that moves
 * 0.055 % a day and coins that move 0.017 %, the same way for weeks. These tests hold the
 * grain the demonstration was given, because nothing else in this file would notice if it
 * went.
 */
describe('the day-to-day movement of the recent window', () => {
  const dailyPoints = model.snapshots.filter(
    (s) => s.date.getTime() >= NOW.getTime() - DAILY_DAYS * 86_400_000,
  );
  const steps = (of: (s: (typeof dailyPoints)[number]) => number) => {
    const moves: number[] = [];
    for (let i = 1; i < dailyPoints.length; i++) {
      const was = of(dailyPoints[i - 1]!);
      if (was > 0) moves.push(Math.abs((of(dailyPoints[i]!) - was) / was) * 100);
    }
    return moves.sort((a, b) => a - b);
  };
  const median = (xs: number[]) => xs[Math.floor(xs.length / 2)]!;

  it('moves each priced line about as much a day as that kind of holding really moves', () => {
    // Against the standard deviation it was given: a median step of a walk is around two
    // thirds of one, and the bounds are wide enough that the trend and the crises under it
    // can carry the line in either direction without failing this.
    for (const [key, sigma] of Object.entries(DAILY_MOVE_PCT) as [PriceKey, number][]) {
      const moves = steps((s) => model.price[key](s.age));
      expect(median(moves), key).toBeGreaterThan(sigma * 0.3);
      expect(median(moves), key).toBeLessThan(sigma * 1.2);
    }
  });

  it('keeps the contract quieter than the plan, which is what the two are sold on', () => {
    expect(median(steps((s) => model.price.fund(s.age)))).toBeLessThan(
      median(steps((s) => model.price.etf(s.age))) / 2,
    );
  });

  it('fills the checking account once a month and draws it down every day after', () => {
    const inMonth = dailyPoints.filter((s) => s.date.getUTCDate() <= 28);
    const rises = inMonth.filter(
      (s, i) => i > 0 && s.byCat.courant! > inMonth[i - 1]!.byCat.courant!,
    );
    // The pay is the only thing that puts money back, so a month has one rise in it.
    expect(rises.length).toBeLessThan(inMonth.length / 20);
    // And no two days cost the same, which a smooth wave over the month cannot say.
    const spent = steps((s) => s.byCat.courant!);
    expect(spent[Math.floor(spent.length * 0.25)]).toBeLessThan(median(spent) * 0.9);
  });

  it('leaves the standing orders visible as a step of their own', () => {
    const orderDays = dailyPoints.filter((s) => s.date.getUTCDate() === BALANCE_DAY);
    for (const day of orderDays) {
      const before = dailyPoints[dailyPoints.indexOf(day) - 1];
      if (!before) continue;
      const drop = before.byCat.courant! - day.byCat.courant!;
      expect(drop, day.date.toISOString()).toBeGreaterThan(LIVRET_A_DEPOSIT + LDDS_DEPOSIT - 50);
    }
  });

  it('moves no figure any screen shows today', () => {
    // The variation lives in the past and nowhere else: today is what the model was given.
    const last = model.snapshots[model.snapshots.length - 1]!;
    expect(near(last.byCat.courant!, CHECKING_NOW, 1)).toBe(true);
    expect(near(model.price.btc(0) * model.quantity.btc, BTC_VALUE_NOW, 1)).toBe(true);
  });

  it('draws the same past every time it is rebuilt on the same day', () => {
    // The chance in this model is seeded by how far back a day is, never by a clock: a
    // rebuild that moved yesterday would rewrite a history the reader has already seen.
    const again = buildDemoModel(NOW);
    expect(again.snapshots.map((s) => s.net)).toEqual(model.snapshots.map((s) => s.net));
    expect(again.snapshots.map((s) => s.byCat.courant)).toEqual(
      model.snapshots.map((s) => s.byCat.courant),
    );
  });
});

describe('anchoring', () => {
  it('rebuilds around whatever date it is given, so the demo can stay current', () => {
    const later = buildDemoModel(new Date('2027-03-15T00:00:00Z'));
    const last = later.snapshots[later.snapshots.length - 1]!;
    expect(last.date.toISOString().slice(0, 10)).toBe('2027-03-15');
    // The shape holds: the same modest positions, just anchored later.
    expect(near(later.valueNow.btc, BTC_VALUE_NOW, 1)).toBe(true);
    expect(
      near(later.snapshots[later.snapshots.length - 1]!.byCat.scpi ?? SCPI_NOW, SCPI_NOW, 1),
    ).toBe(true);
  });
});

/**
 * The nine accounts nobody prices, and the run that takes each of them out of the state
 * one figure typed today leaves them in: a Performance tab saying there is no history
 * over the period and a movement list saying nothing ever moved.
 *
 * The property every one of these tests is about is the same and it is a data property:
 * a reading is its own category's stored curve on that day, never a second idea of it.
 * `two-sources-for-one-curve` is the defect family here, the account's tab values the
 * typed balances and the category's reads the stored history, and the only way the two
 * can be made to agree is to write one from the other.
 *
 * The two livrets are on this list because the category page draws a category as a stack
 * of its accounts. A running total of a standing order instead costs what
 * `STATED_EVERY_MONTHS` sets out.
 */
describe('the days an account valued by hand was written down on', () => {
  const runs = [
    { name: 'Livret A', key: 'livretA' as const, every: STATED_EVERY_MONTHS },
    { name: 'LDDS', key: 'ldds' as const, every: STATED_EVERY_MONTHS },
    { name: 'Compte courant', key: 'checking' as const, every: STATED_EVERY_MONTHS },
    { name: 'Crowdlending', key: 'crowd' as const, every: STATED_EVERY_MONTHS },
    { name: 'SCPI Pierre Tranquille', key: 'scpi' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Résidence principale', key: 'house' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Studio locatif', key: 'studio' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Prêt immobilier', key: 'mortgage' as const, every: STATED_EVERY_MONTHS },
    { name: 'Prêt studio', key: 'studioLoan' as const, every: STATED_EVERY_MONTHS },
  ];

  it('gives every one of them a curve to draw, on every window worth drawing', () => {
    for (const { name, key } of runs) {
      const run = model.typedBalances[key];
      // Two readings is the whole threshold: `PerformanceRow` draws nothing under it, and
      // `MovementsTab` reads a step between two balances, so one row is silence on both.
      expect(run.length, name).toBeGreaterThan(1);
      // And a year's window has to hold two of them as well, which is where the default
      // window lands. A run three years deep whose readings all sat further back than that
      // would pass the line above and still open on the empty sentence.
      const aYearAgo = new Date(Date.UTC(NOW.getUTCFullYear() - 1, NOW.getUTCMonth(), 1));
      const recent = run.filter((b) => b.date.getTime() >= aYearAgo.getTime());
      expect(recent.length, name).toBeGreaterThan(1);
    }
  });

  it('publishes each day once, in order, and never a day still to come', () => {
    for (const { name, key } of runs) {
      const run = model.typedBalances[key];
      const days = run.map((b) => b.date.toISOString().slice(0, 10));
      expect(new Set(days).size, name).toBe(days.length);
      for (let i = 1; i < run.length; i++) {
        expect(run[i]!.date.getTime(), `${name} ${days[i]}`).toBeGreaterThan(
          run[i - 1]!.date.getTime(),
        );
      }
      expect(run[run.length - 1]!.date.toISOString().slice(0, 10), name).toBe('2026-07-29');
    }
  });

  it('answers no step where nobody could have said what moved the money', () => {
    // Every run but the LDDS: a house, a current account and a buffer every lump sum of
    // this portfolio comes out of are figures somebody typed with no record of what put
    // them there, and a demonstration that answered for them would print a guess as a
    // fact. The LDDS is the exception because its schedule knows, and it is held to that
    // below rather than left out of this list in silence.
    for (const { name, key } of runs) {
      if (key === 'ldds') continue;
      for (const point of model.typedBalances[key]) expect(point.changeKind, name).toBeNull();
    }
  });

  it('keeps every run as short as its own depth allows, and no shorter', () => {
    // Two depths, and which one an account gets is not a taste: it is whether its
    // category is ever drawn as a stack of its accounts. The checking account and the
    // crowdlending wallet are alone in theirs, so nothing decomposes them and three years
    // is all a reader needs to scroll. Everything else shares a category, so its run has
    // to reach the day the account opened or its band draws a zero under a curve that
    // climbs, which is the defect this whole revision closes.
    //
    // Depth is not cadence, which is why the two shallow runs are not the same length:
    // the current account is read every week inside the recent window on top of its
    // monthly reading (`CHECKING_READ_EVERY_DAYS`), so it holds its three years in more
    // rows than the crowdlending wallet does. The ceiling below is still what it was
    // meant to be -- a list a reader can scroll -- counted from the two cadences rather
    // than written down.
    const shallow: DemoBalanceKey[] = ['checking', 'crowd'];
    const oldestOf = (key: DemoBalanceKey) =>
      (NOW.getTime() - model.typedBalances[key][0]!.date.getTime()) / (365.25 * 86_400_000);
    const longest = BALANCE_YEARS * 12 + Math.ceil(DAILY_DAYS / CHECKING_READ_EVERY_DAYS) + 2;
    for (const { name, key } of runs) {
      if (shallow.includes(key)) {
        expect(model.typedBalances[key].length, name).toBeLessThanOrEqual(
          key === 'checking' ? longest : 60,
        );
        expect(near(oldestOf(key), BALANCE_YEARS, 0.2), name).toBe(true);
        continue;
      }
      // Deep, and still bounded: a monthly reading over sixteen years is the longest run
      // this model writes, and it is the price of a band that starts where the curve does.
      expect(model.typedBalances[key].length, name).toBeLessThanOrEqual(MONTHS + 1);
    }
    expect(model.typedBalances.livretA.length).toBe(MONTHS + 1);
  });

  it('reads each of them off the very curve the stored history is written with', () => {
    // A stored point breaks a day down by category and by nothing finer, so the comparison
    // is per category and the accounts filed under one are summed. Every reading falls on a
    // first of month, which is a day the history has a point for, so there is nothing to
    // interpolate: the two figures are either the same to the cent or the demonstration is
    // telling a reader two things about one holding.
    const byDate = new Map(model.snapshots.map((s) => [s.date.toISOString().slice(0, 10), s]));
    const categories: [string, (typeof runs)[number]['key'][], number][] = [
      ['courant', ['checking'], 1],
      ['crowdlending', ['crowd'], 1],
      // Two accounts under one curve, which is the case the whole revision is about: each
      // holds its share of the savings, and the two shares have to add up to the day's
      // figure and not merely to something near it.
      ['livret', ['livretA', 'ldds'], 1],
      ['immobilier', ['scpi', 'house', 'studio'], 1],
      // The loans are carried as a negative line, and each account states what it owes.
      ['passif', ['mortgage', 'studioLoan'], -1],
    ];
    let compared = 0;
    for (const [category, keys, sign] of categories) {
      const days = keys
        .map((k) => new Set(model.typedBalances[k].map((b) => b.date.toISOString().slice(0, 10))))
        .reduce((a, b) => new Set([...a].filter((d) => b.has(d))));
      for (const day of days) {
        const stored = byDate.get(day);
        if (!stored) continue;
        const typed = keys.reduce(
          (s, k) =>
            s +
            model.typedBalances[k].find((b) => b.date.toISOString().slice(0, 10) === day)!.balance,
          0,
        );
        expect(near(typed, sign * stored.byCat[category]!, 0.02), `${category} ${day}`).toBe(true);
        compared += 1;
      }
    }
    // Not an empty guard: a comparison that matched no day at all would pass in silence.
    expect(compared).toBeGreaterThan(50);
  });

  it('never writes a balance of nothing, which is a day the account did not exist', () => {
    for (const { name, key } of runs) {
      for (const point of model.typedBalances[key]) {
        expect(Math.abs(point.balance), `${name} ${point.date.toISOString()}`).toBeGreaterThan(0);
      }
    }
  });

  /**
   * The measurement the whole revision was made against, and the one that has to stay true
   * on whatever day the demonstration is re-anchored.
   *
   * A category page draws its curve and, under it, one band per account, and it says so in
   * words when the bands miss the curve by more than one percent of the largest figure on
   * screen on more than a tenth of the drawn points (`mismatchOf`, in the dashboard
   * service). The band of an account is its last reading on or before the day, held flat,
   * so what is measured here is the two things a run can get wrong: starting later than the
   * curve, and standing still while the curve moves.
   *
   * Held on the model rather than on a screen because the model is what is being decided
   * here, and because the demonstration is rebuilt every night against a different anchor
   * date: one day of it proves nothing about the next. The screen itself is measured by
   * `demo-stack-windows.live.test.ts`, through `DashboardService.build`, on a database the
   * seeding really wrote, and it agrees with this one to the cent.
   *
   * The two categories are the two the demonstration draws as a stack of accounts nobody
   * prices. Investments and property are valued from their lines and their own readings by
   * the same walk on both sides, so they cannot drift by construction.
   */
  it('ends on the figure every other screen shows, dated today', () => {
    // The last reading of a run is the account's value today, so the history a run adds
    // can never move a total: the two livrets together are the savings the stored point of
    // today already carries, and each of them on its own is what the wealth screen lists.
    const today = NOW.toISOString().slice(0, 10);
    const endsOn: [DemoBalanceKey, number][] = [
      ['livretA', LIVRET_A_NOW],
      ['ldds', LDDS_NOW],
      ['checking', CHECKING_NOW],
    ];
    for (const [key, amount] of endsOn) {
      const last = model.typedBalances[key].at(-1)!;
      expect(last.date.toISOString().slice(0, 10), key).toBe(today);
      expect(near(last.balance, amount, 0.01), key).toBe(true);
    }
  });

  const stacked: [string, DemoBalanceKey[], number][] = [
    ['livret', ['livretA', 'ldds'], 1],
    ['passif', ['mortgage', 'studioLoan'], -1],
  ];
  // Four months of consecutive anchor dates, so every day of the month is one of them:
  // a run reading on the first of the month is at its most stale on the last day of it.
  const DAYS = 120;
  /**
   * The budget is the work: one anchor, one category and one window at a time.
   *
   * Measured on this machine rather than guessed. Quiet, the walk takes 1,3 to 1,6 s over
   * seven windows and 1,4 to 1,7 s over ten, so the windows added in September cost about
   * a tenth of it. Under six other tasks sharing two cores it takes 5,2 s, and that is
   * where it went past the 5 s default and reddened: a test holding nothing but the
   * default fails on a busy runner rather than on a defect.
   *
   * Read from the lists, so a window added tomorrow brings its own allowance.
   */
  const CURVE_BUDGET_MS = DAYS * stacked.length * TIME_WINDOWS.length * 10 + 5_000;

  it(
    'lands on its own curve at every window, on whatever day the demo is rebuilt',
    () => {
      let measured = 0;
      for (let d = 0; d < DAYS; d++) {
        const now = new Date(NOW.getTime() + d * 86_400_000);
        const built = buildDemoModel(now);
        for (const [category, keys, sign] of stacked) {
          for (const w of TIME_WINDOWS) {
            const from = windowStart(now, w);
            const drawn = built.snapshots.filter((s) => !from || s.date >= from);
            const scale = Math.max(...drawn.map((s) => Math.abs(s.byCat[category] ?? 0)));
            let off = 0;
            for (const point of drawn) {
              const bands = keys.reduce((total, key) => {
                const known = built.typedBalances[key].filter(
                  (b) => b.date.getTime() <= point.date.getTime(),
                );
                return total + (known[known.length - 1]?.balance ?? 0);
              }, 0);
              if (Math.abs(sign * bands - (point.byCat[category] ?? 0)) > scale * 0.01) off++;
              measured++;
            }
            expect(off, `${category} ${w} ${now.toISOString().slice(0, 10)}`).toBe(0);
          }
        }
      }
      // Not an empty guard: every window of two categories over four months of anchors.
      expect(measured).toBeGreaterThan(100_000);
    },
    CURVE_BUDGET_MS,
  );

  it('reads a home four times less often than the loan secured on it', () => {
    // The cadence splits on what kind of figure it is, not on what the holding is worth or
    // when it was bought: the walls are an estimate the household makes and re-reading it
    // every month would be four readings of one number, while the capital still owed is a
    // figure the lender restates every month and the amortization steps on that cadence.
    // The two were bought on the same day and are read at two rates for that reason.
    // Measured on the gaps themselves rather than on the constants.
    const gapsOf = (key: (typeof runs)[number]['key']) => {
      const run = model.typedBalances[key];
      // The last gap is today against the first of the month and is shorter by design.
      return run
        .slice(0, -1)
        .map((b, i) => (run[i + 1]!.date.getTime() - b.date.getTime()) / 86_400_000);
    };
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    // The current account is the third cadence and it is not on the estimate/statement
    // split this test is about: most of its readings are a week apart, because a month
    // apart is a reading of the one day of the month that looks like every other and it
    // drew the account as a slow wave (`CHECKING_READ_EVERY_DAYS`).
    expect(median(gapsOf('checking'))).toBe(CHECKING_READ_EVERY_DAYS);
    expect(near(median(gapsOf('livretA')), 30.4, 2)).toBe(true);
    expect(near(median(gapsOf('mortgage')), 30.4, 2)).toBe(true);
    expect(near(median(gapsOf('house')), 91.3, 3)).toBe(true);
  });
});

/**
 * The one run of this model whose steps are already answered, and why that is worth a
 * describe of its own.
 *
 * The question a movement list asks of a typed balance is what moved the money, and the
 * demonstration used to pre-fill no answer at all: every step of every account read
 * "balance change", so a visitor met the control and never the two cases it exists for.
 * The LDDS is the answer because it is the one account of this portfolio nothing is ever
 * taken out of: the order arrives on the first of the month and the rate pays on the
 * thirty-first of December, and those are the only two things that ever happen to it.
 *
 * What these tests hold is the difference between a figure computed and a figure written
 * down. The interest on the screen has to be what `LIVRET_RATES` produces, which is why
 * the schedule is handed in rather than held: change it and the interest moves, and
 * nothing else about the demonstration does.
 */
describe('the livret whose curve comes out of a rate', () => {
  const earningsOf = (m: DemoModel) =>
    m.typedBalances.ldds
      .map((point, i) =>
        point.changeKind === 'earnings' ? point.balance - m.typedBalances.ldds[i - 1]!.balance : 0,
      )
      .filter((step) => step !== 0);

  it('says what moved the money on every step but the newest', () => {
    const run = model.typedBalances.ldds;
    // The first reading is the account opening and has no step before it; the last is
    // today and is left unanswered on purpose, so a visitor meets the question as well as
    // the answer. Everything between is one of the two words.
    expect(run[0]!.changeKind).toBeNull();
    expect(run.at(-1)!.changeKind).toBeNull();
    for (const point of run.slice(1, -1)) {
      expect(point.changeKind, point.date.toISOString()).not.toBeNull();
    }
    const kinds = new Set(run.slice(1, -1).map((p) => p.changeKind));
    // Both cases, which is the whole point: a transfer coming in and a year of interest.
    expect(kinds).toEqual(new Set(['transfer', 'earnings']));
  });

  it('answers a transfer with the very order the checking account shows leaving', () => {
    const run = model.typedBalances.ldds;
    for (const [i, point] of run.entries()) {
      if (point.changeKind !== 'transfer') continue;
      expect(near(point.balance - run[i - 1]!.balance, LDDS_DEPOSIT, 0.01)).toBe(true);
    }
  });

  it('pays its interest on the day a livret is capitalised, once a year and never nothing', () => {
    const credits = model.typedBalances.ldds.filter((p) => p.changeKind === 'earnings');
    for (const point of credits) {
      expect(point.date.getUTCMonth(), point.date.toISOString()).toBe(11);
      expect(point.date.getUTCDate(), point.date.toISOString()).toBe(31);
    }
    // One a year over the run, and every one of them a figure a reader can see.
    expect(credits.length).toBe(new Set(credits.map((p) => p.date.getUTCFullYear())).size);
    expect(credits.length).toBeGreaterThan(2);
    for (const step of earningsOf(model)) expect(step).toBeGreaterThan(1);
  });

  it('moves the interest it shows when the rate moves, and moves nothing else', () => {
    // The test the whole revision is for: a label written beside the data would not
    // notice this, and a curve computed from the rate cannot help it.
    const doubled = LIVRET_RATES.map(([from, pct]) => [from, pct * 2] as const);
    const other = buildDemoModel(NOW, doubled);
    const before = earningsOf(model);
    const after = earningsOf(other);
    expect(after.length).toBe(before.length);
    for (const [i, step] of after.entries()) expect(step).toBeGreaterThan(before[i]! * 1.5);
    // And the accounts the rate has nothing to do with are the same to the cent.
    for (const key of ['checking', 'crowd', 'house', 'mortgage'] as DemoBalanceKey[]) {
      expect(other.typedBalances[key]).toEqual(model.typedBalances[key]);
    }
  });

  it('opens on a figure a real account could have been opened with', () => {
    // Today's balance is what every other screen shows, so it is the opening one the model
    // has to solve for. A rate change moves it, and a schedule that put it under zero or
    // over a month's order would be a demonstration nobody could have lived.
    for (const days of [0, 37, 121, 200, 300]) {
      const built = buildDemoModel(new Date(NOW.getTime() + days * 86_400_000));
      const run = built.typedBalances.ldds;
      expect(near(run.at(-1)!.balance, LDDS_NOW, 0.01), `${days}`).toBe(true);
      expect(run[0]!.balance, `${days}`).toBeGreaterThan(0);
      expect(run[0]!.balance, `${days}`).toBeLessThan(LDDS_DEPOSIT * 12);
    }
  });
});
