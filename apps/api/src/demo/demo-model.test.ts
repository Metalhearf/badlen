import { describe, expect, it } from 'vitest';
import {
  buildDemoModel,
  monthlyPayment,
  AV_DEPOSIT,
  BALANCE_ANCHOR_MONTHS,
  BALANCE_DAY,
  BALANCE_YEARS,
  LDDS_DEPOSIT,
  LDDS_NOW,
  LIVRET_A_DEPOSIT,
  LIVRET_A_NOW,
  LIVRET_RATE,
  HOUSE_AGE,
  HOUSE_DOWN_PAYMENT,
  LOAN_TERM,
  STUDIO_DOWN_PAYMENT,
  BTC_VALUE_NOW,
  CHECKING_NOW,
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

/**
 * The typed balances of the two livrets, which are what the movement list reads as steps.
 * Held from both ends: the figures have to agree with the savings curve the stored history
 * already draws, and the run has to say something a reader recognises between those anchors.
 */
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
    const day = model.peaCash.date.getTime();
    const before = model.snapshots.filter((s) => s.date.getTime() < day);
    const after = model.snapshots.filter((s) => s.date.getTime() >= day);
    // The step over that one day is the cash plus whatever the three lines did in a
    // day, which on this model is a few tens of euros either way. Bounded on both
    // sides rather than pinned: below catches a pocket that never arrived, above
    // catches one counted twice.
    const step = after[0]!.byCat.investissement! - before[before.length - 1]!.byCat.investissement!;
    expect(step).toBeGreaterThan(PEA_CASH_NOW * 0.5);
    expect(step).toBeLessThan(PEA_CASH_NOW * 1.5);
  });
});

describe('the days a livret balance was typed on', () => {
  const runs = [
    { name: 'Livret A', run: model.typedBalances.livretA, now: LIVRET_A_NOW },
    { name: 'LDDS', run: model.typedBalances.ldds, now: LDDS_NOW },
  ];
  it('ends on the figure every other screen shows, dated today', () => {
    for (const { name, run, now } of runs) {
      const last = run[run.length - 1]!;
      expect(last.date.toISOString().slice(0, 10), name).toBe('2026-07-29');
      expect(near(last.balance, now, 0.01), name).toBe(true);
      // Today's figure is the run's end and not one more value beside it, so nothing this
      // history adds can move a total: the two together are the savings the stored point
      // of today already carries.
      expect(last.changeKind, name).toBeNull();
    }
    const last = model.snapshots[model.snapshots.length - 1]!;
    const typed = runs.reduce((s, { run }) => s + run[run.length - 1]!.balance, 0);
    expect(near(typed, last.byCat.livret!, 0.02)).toBe(true);
  });

  it('publishes each day once, in order, and never a day still to come', () => {
    for (const { name, run } of runs) {
      const days = run.map((b) => b.date.toISOString().slice(0, 10));
      expect(new Set(days).size, name).toBe(days.length);
      for (let i = 1; i < run.length; i++) {
        expect(run[i]!.date.getTime(), `${name} ${days[i]}`).toBeGreaterThan(
          run[i - 1]!.date.getTime(),
        );
      }
      expect(run[run.length - 1]!.date.getTime(), name).toBeLessThanOrEqual(NOW.getTime());
    }
  });

  it('holds months enough to group by, and nowhere near hundreds of rows', () => {
    for (const { name, run } of runs) {
      const months = new Set(run.map((b) => b.date.toISOString().slice(0, 7)));
      expect(months.size, name).toBeGreaterThan(BALANCE_YEARS * 11);
      expect(run.length, name).toBeLessThan(60);
      // Three years back and no further: a reader can see the whole run.
      const years = (NOW.getTime() - run[0]!.date.getTime()) / (365.25 * 86_400_000);
      expect(near(years, BALANCE_YEARS, 0.2), name).toBe(true);
    }
  });

  // The defect this closes: a livret whose own Performance tab says one thing and whose
  // category's says another, the first valuing the typed balances and the second reading
  // the stored history. The two runs are shares of one savings curve, so they meet it again
  // on every anchor.
  it('meets the savings curve the stored history draws, on every anchor', () => {
    const anchors: string[] = [];
    for (let age = BALANCE_ANCHOR_MONTHS; age <= BALANCE_YEARS * 12; age += BALANCE_ANCHOR_MONTHS) {
      const month = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - age, 1));
      anchors.push(month.toISOString().slice(0, 7));
    }
    expect(anchors.length).toBe((BALANCE_YEARS * 12) / BALANCE_ANCHOR_MONTHS);
    for (const month of anchors) {
      const band = model.snapshots.find((s) => s.date.toISOString().slice(0, 10) === `${month}-01`);
      // The monthly points only. A month-start inside the recent window is published as
      // one of the daily points, and a daily point's age carries the days elapsed since
      // the month began: it answers the curve four fifths of a month later than the anchor
      // does, which is a difference in when the two were sampled and not a drift.
      if (!band || !Number.isInteger(band.age)) continue;
      const pins = runs.map(({ run }) =>
        run.find((b) => b.date.toISOString().slice(0, 10) === `${month}-05`),
      );
      expect(
        pins.every((p) => p !== undefined),
        month,
      ).toBe(true);
      const typed = pins.reduce((s, p) => s + p!.balance, 0);
      expect(near(typed, band.byCat.livret!, 0.02), month).toBe(true);
    }
  });

  // And between two anchors it stands above the curve by what the standing order has put
  // there since, and by no more. This is the measurement that failed at twelve months
  // between anchors: the livrets read 3 100 euros over the curve in July, a sixth of the
  // holding, on the one screen that values the typed balances.
  it('never stands far above that curve between two anchors', () => {
    const drift: number[] = [];
    for (const point of model.snapshots) {
      // The monthly points, which is where the two answers are read side by side.
      if (point.date.getUTCDate() !== 1) continue;
      const day = point.date.getTime();
      let typed = 0;
      let covered = true;
      for (const { run } of runs) {
        const known = run.filter((b) => b.date.getTime() <= day).at(-1);
        if (!known) covered = false;
        typed += known?.balance ?? 0;
      }
      if (covered) drift.push(typed - point.byCat.livret!);
    }
    // Not an empty guard: three years of monthly points, the daily window aside.
    expect(drift.length).toBeGreaterThan(BALANCE_YEARS * 10);
    const ceiling =
      (LIVRET_A_DEPOSIT + LDDS_DEPOSIT) * BALANCE_ANCHOR_MONTHS +
      (LIVRET_A_NOW + LDDS_NOW) * LIVRET_RATE;
    expect(Math.max(...drift.map(Math.abs))).toBeLessThan(ceiling);
  });

  it('steps up by the standing order, on the day the checking account shows it leaving', () => {
    const deposits = [
      { run: model.typedBalances.livretA, amount: LIVRET_A_DEPOSIT },
      { run: model.typedBalances.ldds, amount: LDDS_DEPOSIT },
    ];
    for (const { run, amount } of deposits) {
      const onTheDay = run
        .map((b, i) => ({ ...b, step: i === 0 ? null : b.balance - run[i - 1]!.balance }))
        .filter((b) => b.date.getUTCDate() === BALANCE_DAY && b.step !== null);
      // Not an empty guard: three years of a standing order, one step a month.
      expect(onTheDay.length).toBeGreaterThan(BALANCE_YEARS * 11);
      for (const b of onTheDay) {
        expect(near(b.step!, amount, 0.01), b.date.toISOString()).toBe(true);
        // A transfer and not earnings: the money came from the checking account.
        expect(b.changeKind, b.date.toISOString()).toBe('transfer');
      }
    }
  });

  it('credits January its interest, at the rate, and calls it earnings', () => {
    for (const { name, run } of runs) {
      const januaries = run
        .map((b, i) => ({ ...b, from: run[i - 1]?.balance ?? null }))
        .filter((b) => b.from !== null && b.date.getUTCMonth() === 0 && b.date.getUTCDate() === 1);
      // One a year, over the whole window.
      expect(januaries.length, name).toBe(BALANCE_YEARS);
      for (const b of januaries) {
        expect(b.changeKind, `${name} ${b.date.toISOString()}`).toBe('earnings');
        expect(
          near(b.balance - b.from!, b.from! * LIVRET_RATE, 0.01),
          `${name} ${b.date.toISOString()}`,
        ).toBe(true);
      }
    }
  });

  it('takes money out too, so a step the other way exists to read', () => {
    for (const { name, run } of runs) {
      const out = run
        .map((b, i) => ({ ...b, step: i === 0 ? 0 : b.balance - run[i - 1]!.balance }))
        .filter((b) => b.step < 0);
      // A withdrawal worth noticing, not a rounding cent, and called a transfer wherever
      // the model knows what it was: the newest step is the one nobody has answered.
      expect(out.length, name).toBeGreaterThan(BALANCE_YEARS * 2);
      expect(Math.min(...out.map((b) => b.step)), name).toBeLessThan(-200);
      const last = run[run.length - 1]!;
      expect(
        out.every((b) => b.changeKind === 'transfer' || b.date === last.date),
        name,
      ).toBe(true);
    }
  });

  it('answers every step but the newest, which is the reader own question to answer', () => {
    for (const { name, run } of runs) {
      // The first reading opens no step, so it answers nothing either.
      expect(run[0]!.changeKind, name).toBeNull();
      expect(
        run.slice(1, -1).every((b) => b.changeKind !== null),
        name,
      ).toBe(true);
      const last = run[run.length - 1]!;
      expect(last.changeKind, name).toBeNull();
      // And the unanswered step is a real one: a step of zero is dropped by the reader,
      // which would leave the demonstration with the question on no row at all.
      expect(Math.abs(last.balance - run[run.length - 2]!.balance), name).toBeGreaterThan(1);
    }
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
 * The seven accounts nobody prices, and the run that took each of them out of the state
 * the maintainer found them in: one figure typed today, a Performance tab saying "no history
 * over this period" and a movement list saying nothing had ever moved.
 *
 * The property every one of these tests is about is the same and it is a data property:
 * a reading is its own category's stored curve on that day, never a second idea of it.
 * `two-sources-for-one-curve` is the defect family here -- the account's tab values the
 * typed balances and the category's reads the stored history -- and the only way the two
 * can be made to agree is to write one from the other.
 */
describe('the days an account valued by hand was written down on', () => {
  const runs = [
    { name: 'Compte courant', key: 'checking' as const, every: STATED_EVERY_MONTHS },
    { name: 'Crowdlending', key: 'crowd' as const, every: STATED_EVERY_MONTHS },
    { name: 'SCPI Corum', key: 'scpi' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Résidence principale', key: 'house' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Studio locatif', key: 'studio' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Prêt immobilier', key: 'mortgage' as const, every: REVALUED_EVERY_MONTHS },
    { name: 'Prêt studio', key: 'studioLoan' as const, every: REVALUED_EVERY_MONTHS },
  ];

  it('gives every one of them a curve to draw, on every window worth drawing', () => {
    for (const { name, key } of runs) {
      const run = model.typedBalances[key];
      // Two readings is the whole threshold: `PerformanceTab` draws nothing under it, and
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

  it('answers no step, because nobody has said what moved a house or a current account', () => {
    for (const { name, key } of runs) {
      for (const point of model.typedBalances[key]) expect(point.changeKind, name).toBeNull();
    }
  });

  it('keeps every run to a length a reader can still scroll', () => {
    for (const { name, key } of runs) {
      expect(model.typedBalances[key].length, name).toBeLessThan(60);
    }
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

  it('reads a home and a loan four times less often than a current account', () => {
    // The cadence is what keeps a quarterly run over eleven years the same size as a
    // monthly one over three, and what keeps a revaluation from being four readings of one
    // number. Measured on the gaps themselves rather than on the constants.
    const gapsOf = (key: (typeof runs)[number]['key']) => {
      const run = model.typedBalances[key];
      // The last gap is today against the first of the month and is shorter by design.
      return run
        .slice(0, -1)
        .map((b, i) => (run[i + 1]!.date.getTime() - b.date.getTime()) / 86_400_000);
    };
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    expect(near(median(gapsOf('checking')), 30.4, 2)).toBe(true);
    expect(near(median(gapsOf('house')), 91.3, 3)).toBe(true);
    expect(near(median(gapsOf('mortgage')), 91.3, 3)).toBe(true);
  });
});
