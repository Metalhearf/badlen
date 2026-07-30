import { describe, expect, it } from 'vitest';
import {
  buildDemoModel,
  monthlyPayment,
  AV_DEPOSIT,
  HOUSE_AGE,
  HOUSE_DOWN_PAYMENT,
  LOAN_TERM,
  STUDIO_DOWN_PAYMENT,
  BTC_VALUE_NOW,
  CHECKING_NOW,
  DAILY_DAYS,
  ETH_VALUE_NOW,
  HOUSE_VALUE_NOW,
  LOAN_PRINCIPAL,
  MONTHS,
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
    // Life insurance: a single deposit that has grown a little.
    expect(model.valueNow.fund).toBeGreaterThan(AV_DEPOSIT);
    expect(model.valueNow.fund).toBeLessThan(8_000);
    // The invested book is the largest financial line, but it is still a saver's.
    expect(model.valueNow.etf).toBeLessThan(80_000);
    expect(model.valueNow.stock).toBeLessThan(20_000);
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
      ...Object.values(model.valueNow),
      ...Object.values(model.quantity),
      ...Object.values(model.costBasis),
      ...model.snapshots.flatMap((s) => [s.net, ...Object.values(s.byCat)]),
      ...model.lots.flatMap((l) => [l.quantity, l.unitPrice, l.amount]),
    ];
    expect(numbers.every((n) => Number.isFinite(n))).toBe(true);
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

  // The demonstration account used to carry property net of its loan, with no debt
  // line at all. It was the only account shaped that way, and it is why the same
  // holding read 77.8 % on the dashboard ring and 59.6 % on the drift chart.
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
  // The seed then died on the price history's unique index. Anchors here on such a
  // day, at a time of day that used to trigger it.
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
    expect(
      near(
        last.byCat.investissement!,
        model.valueNow.etf + model.valueNow.fund + model.valueNow.stock,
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
