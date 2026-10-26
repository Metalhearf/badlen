import { loanInstalment, round2, type BalanceChangeKind } from '@badlen/shared';

/**
 * The numbers behind the demonstration account, anchored to a date passed in so the same
 * model can be rebuilt later. Today's holdings, their history and the loans all derive
 * from one schedule.
 *
 * Deliberately modest: a home, a small rental studio, ten years of PEA standing orders, a
 * life-insurance contract and a token amount of crypto. Neither half a million euros nor
 * a few thousand, where every percentage rounds to a coin.
 */

/** Months of history to synthesize (16 years). */
export const MONTHS = 192;
/**
 * The recent window gets one point per day instead of one per month. A year, because a
 * performance chart spaces its points evenly whatever their date: at 120 days the default
 * "1 an" window gave its eight oldest months 6 % of its width. "Tout" still compresses
 * its older years. No weekly tier: every stated balance must fall on a day the stored
 * history has a point for (`statedBalances`).
 */
export const DAILY_DAYS = 365;

// Timeline anchors, in months before the anchor date.
export const HOUSE_AGE = 132; // main residence bought ~11 years ago
export const SCPI_AGE = 48;
export const PEA_AGE = 120;
export const AV_AGE = 84;
export const CTO_AGE = 96;
export const CRYPTO_AGE = 108;
export const CROWD_AGE = 48;
// Bill is 38 years and 4 months old on the anchor day.
export const BIRTH_AGE = 460;
export const STUDIO_AGE = 60;

// Main residence and its mortgage. The loan covers nearly the whole price because the
// down payment comes out of the savings modelled below.
export const HOUSE_PURCHASE = 200_000;
export const HOUSE_VALUE_NOW = 240_000;
export const LOAN_PRINCIPAL = 195_000;
export const LOAN_RATE = 2.4;
export const LOAN_TERM = 300; // 25 years, so the instalment stays affordable
export const HOUSE_DOWN_PAYMENT = HOUSE_PURCHASE - LOAN_PRINCIPAL;

// A small rental studio, financed by its own loan. With the mortgage, under
// HCSF_MAX_DEBT_RATIO_PCT of net income (`packages/shared/src/external-rules.ts`).
export const STUDIO_PURCHASE = 42_000;
export const STUDIO_VALUE_NOW = 44_000;
export const STUDIO_PRINCIPAL = 40_000;
export const STUDIO_RATE = 1.9;
export const STUDIO_TERM = 240;
export const STUDIO_DOWN_PAYMENT = STUDIO_PURCHASE - STUDIO_PRINCIPAL;

// Cash and cash-like balances today.
export const CHECKING_NOW = 2_500;
export const LIVRET_A_NOW = 12_000;
export const LDDS_NOW = 6_000;
const CROWD_NOW = 5_300;
/**
 * What waits on the PEA's compte espèces, and since when: a transfer not yet placed, a few
 * days old.
 */
export const PEA_CASH_NOW = 312.4;
export const PEA_CASH_DAYS = 11;
export const SCPI_NOW = 1_000;
export const SCPI_COST = 950;

/**
 * How far back the checking account and the crowdlending wallet are read: each is alone in
 * its category, so no band decomposes it. Every other hand-valued account is read back to
 * its beginning, since a band starting late claims the reader owned nothing.
 */
export const BALANCE_YEARS = 3;
/**
 * The day of the month the standing order lands on the two livrets, as the checking
 * account shows it leaving. The livrets carry their own monthly reading on the first
 * (`STATED_EVERY_MONTHS`).
 */
export const BALANCE_DAY = 24;
/**
 * How often, in days, the current account's balance is written down inside the recent
 * window, on top of the monthly reading. Monthly readings of an account filled on the
 * first and drawn down daily drew a slow wave unlike the category page's staircase. Seven,
 * not one: the dated balances are listed under the chart, and a daily run is 391 rows.
 * Measured: 14,9 % around trend against 6,5 % monthly, 85 rows against 38.
 */
export const CHECKING_READ_EVERY_DAYS = 7;
/** What that standing order takes off the checking account for each livret every month. */
export const LIVRET_A_DEPOSIT = 200;
export const LDDS_DEPOSIT = 100;

/**
 * How long the LDDS has been fed, in months before the anchor date: a hundred euros a
 * month for sixty months is the six thousand it holds, so a deeper run would open
 * negative; fifty-four leaves room for the interest (`demo-model.test.ts`). Fed and left
 * alone, unlike the Livret A, so every step of it is the order or a year of interest.
 */
export const LDDS_AGE = 54;

/**
 * What the two regulated passbooks have paid: the month a rate took effect and the rate,
 * in percent a year. The rates really set by the State over the period, the same for the
 * Livret A and the LDDS. The last entry runs until another is added.
 */
export type LivretRates = readonly (readonly [string, number])[];

export const LIVRET_RATES: LivretRates = [
  ['2009-08', 1.25],
  ['2010-08', 1.75],
  ['2011-02', 2.0],
  ['2011-08', 2.25],
  ['2013-02', 1.75],
  ['2013-08', 1.25],
  ['2015-08', 0.75],
  ['2020-02', 0.5],
  ['2022-02', 1.0],
  ['2022-08', 2.0],
  ['2023-02', 3.0],
  ['2025-02', 2.4],
  ['2025-08', 1.7],
];

/** The rate in force on the month `date` falls in, read oldest first so the last one wins. */
function livretRateAt(date: Date, rates: LivretRates): number {
  const month = date.getUTCFullYear() * 12 + date.getUTCMonth();
  let pct = rates[0]![1];
  for (const [from, value] of rates) {
    const [year, first] = from.split('-').map(Number);
    if (month >= year! * 12 + (first! - 1)) pct = value;
  }
  return pct;
}

/**
 * How often, in months, a reader writes down the balance of an account nobody prices:
 * monthly for what is restated by whoever holds it (current account, wallet, livret, loan
 * capital), quarterly for an estimate (a flat, a studio, an SCPI). Each reading is the
 * account's value that day, the figure the stored history holds, so its Performance tab
 * and its category draw one curve.
 *
 * The Livret A carries no running total of its order: it is the buffer every lump sum is
 * funded from, and a run adding orders without the withdrawals would miss its curve
 * (`mismatchOf`). See `LDDS_AGE` for the other half.
 */
export const STATED_EVERY_MONTHS = 1;
export const REVALUED_EVERY_MONTHS = 3;

// Invested contributions. The lump sums come out of the savings modelled below, so they
// stay small; instalments and occasional buys come out of income.
const PEA_LUMP = 5_000;
/** What the PEA standing order moves today: the figure the checking account shows on the 6th. */
export const PEA_MONTHLY = 250;
/** PEA_AGE under the name of what it counts here: one instalment per month since opening. */
const PEA_MONTHLY_COUNT = PEA_AGE; // a standing order since the PEA opened
/**
 * The amounts that standing order has been set to, oldest step first: from what age in
 * months it applied, and what it moved. The smallest step is under the broker's minimum
 * ticket and the others over it, so both billing cases show.
 */
export const PEA_ORDER_STEPS: [number, number][] = [
  [PEA_AGE, 150],
  [84, 350],
  [36, PEA_MONTHLY],
];
/**
 * What the household placed on top of the standing order: months before the anchor, and
 * the amount. Out of income, and older than the checking ledger, so nothing has to
 * answer for them.
 */
export const PEA_EXTRA_BUYS: [number, number][] = [
  [110, 400],
  [98, 900],
  [74, 1_200],
  [62, 600],
  [50, 1_500],
  [26, 800],
];
export const AV_DEPOSIT = 5_800;
/**
 * The versements after the life insurance's opening deposit (read like `PEA_EXTRA_BUYS`),
 * so the contract becomes the line that costs most without being the largest.
 */
export const AV_TOP_UPS: [number, number][] = [
  [76, 1_200],
  [63, 1_800],
  [52, 1_000],
  [39, 2_200],
  [27, 1_500],
  [19, 2_000],
];
const CTO_DEPOSIT = 5_800;
/** The two buys that followed on the securities account (read like `PEA_EXTRA_BUYS`). */
export const CTO_TOP_UPS: [number, number][] = [
  [54, 900],
  [30, 2_100],
];

/**
 * The ongoing charges the two fund lines declare, percent per year. Shares and coins
 * declare none rather than a zero, which would drag the average down. The ETF's is what a
 * large world tracker really charges; the multi-support one is illustrative.
 */
export const ETF_TER = 0.2;
export const FUND_TER = 1.6;

/**
 * The brokerage each dated order pays: a share of what it moves with a minimum ticket,
 * the shape French brokers bill in; both figures illustrative. Stated per order: a line
 * with dated orders ignores its typed total.
 */
export const ORDER_FEE_PCT = 0.5;
export const ORDER_FEE_MIN = 1;

// Crypto is expressed as a value today ("a few hundred euros of bitcoin"); the quantity
// follows.
export const BTC_VALUE_NOW = 600;
export const ETH_VALUE_NOW = 400;

/**
 * The standard deviation of one day's move on each priced line, in percent: near what each
 * kind really shows (a world tracker about 12 % a year, a share twice that, a coin several
 * times more). The prudent fund is quiet on purpose.
 */
export const DAILY_MOVE_PCT: Record<PriceKey, number> = {
  etf: 0.8,
  fund: 0.25,
  stock: 1.3,
  btc: 2.9,
  eth: 3.6,
};

/**
 * How fast a line is pulled back towards its trend, per day, so sixteen years of walk do
 * not bury the crises: a departure halves in about six weeks.
 */
const TREND_PULL_PER_DAY = 1 / 60;

/**
 * The checking account's month, as shares of an ordinary balance: filled on the first,
 * the standing orders out on `BALANCE_DAY`, an ordinary amount out each day between. The
 * carry-over spreads from month to month, or the monthly readings draw no relief.
 */
const CHECKING_CARRY_OVER = 0.26;
const CHECKING_CARRY_SPREAD = 0.17;
const CHECKING_DAILY_SPEND = 0.012;
const CHECKING_ORDERS_SHARE = 0.12;

const MS_PER_DAY = 86_400_000;
const DAYS_PER_MONTH = 365.25 / 12;

/**
 * The age, in months, of the last price of the share whose quote stopped arriving: its
 * ticker lacks the place suffix, so Yahoo refuses it. The administration's "Prices and
 * sources" shows it three weeks late, and the model holds it flat so every screen agrees.
 */
export const STOCK_STUCK_AGE = 21 / DAYS_PER_MONTH;

interface Lot {
  asset: 'etf' | 'fund' | 'stock' | 'btc' | 'eth';
  /** Months before the anchor date. */
  age: number;
  quantity: number;
  unitPrice: number;
  amount: number;
  /** Brokerage paid on this order. Its own figure, never folded into `amount`. */
  fee: number;
}

interface SnapshotPoint {
  date: Date;
  /** Months before the anchor date, fractional for daily points. */
  age: number;
  byCat: Record<string, number>;
  /** Sum of the positive categories: what the allocation percentages divide by. */
  gross: number;
  /** Outstanding loans, as a positive number. */
  liabilities: number;
  net: number;
}

export type PriceKey = 'etf' | 'fund' | 'stock' | 'btc' | 'eth';

/**
 * One day somebody typed a livret's balance on, and what the step ending there was. The
 * newest step is left unanswered on purpose, for the movement list to show.
 */
interface TypedBalance {
  date: Date;
  balance: number;
  changeKind: BalanceChangeKind | null;
}

/**
 * The accounts of the demonstration whose value is a balance somebody typed. Every
 * unpriced account the seeding creates must be here, or it has one reading and no history
 * (`demo-seed.test.ts`).
 */
export type DemoBalanceKey =
  | 'livretA'
  | 'ldds'
  | 'checking'
  | 'crowd'
  | 'scpi'
  | 'house'
  | 'studio'
  | 'mortgage'
  | 'studioLoan';

/**
 * One value in [0, 1) from an integer, and the whole source of chance in this model:
 * seeded by days back and by line, never a clock, so the same anchor rebuilds the same
 * portfolio and ledger.
 */
export const spread = (seed: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
};

const WALK_DAYS = Math.ceil((MONTHS + 1) * DAYS_PER_MONTH);

/**
 * The factor one line's day-to-day movement puts on its trend, by age in months. Walked
 * from the oldest day forward, then divided by its value on the anchor date, so it is
 * exactly 1 today and every variation lives in the past. Keyed on age, so one table serves
 * every anchor.
 */
const walkOf = (key: PriceKey, salt: number) => {
  // A flat, centred step rather than a bell: bounded, so the walk stays near its trend.
  const step = (DAILY_MOVE_PCT[key] / 100) * 1.73;
  const table = new Float64Array(WALK_DAYS + 1);
  let level = 0;
  for (let d = WALK_DAYS; d >= 0; d--) {
    level = level * (1 - TREND_PULL_PER_DAY) + step * (spread(salt + d) * 2 - 1);
    table[d] = level;
  }
  const anchored = table[0]!;
  for (let d = 0; d <= WALK_DAYS; d++) table[d] = Math.exp(table[d]! - anchored);
  return (age: number) =>
    table[Math.round(Math.min(WALK_DAYS, Math.max(0, age * DAYS_PER_MONTH)))]!;
};

const PRICE_KEYS: PriceKey[] = ['etf', 'fund', 'stock', 'btc', 'eth'];

const walk = Object.fromEntries(
  PRICE_KEYS.map((k, i) => [k, walkOf(k, (i + 1) * 1_000_003)]),
) as Record<PriceKey, (age: number) => number>;

export interface DemoModel {
  monthDate: (age: number) => Date;
  price: Record<PriceKey, (age: number) => number>;
  /** Dated buys. Holdings and cost basis are the sum of these, never set apart. */
  lots: Lot[];
  quantity: Record<PriceKey, number>;
  costBasis: Record<PriceKey, number>;
  /** Value today of each invested and crypto line. */
  valueNow: Record<PriceKey, number>;
  house: { value: (age: number) => number; remaining: (age: number) => number; payment: number };
  studio: { value: (age: number) => number; remaining: (age: number) => number; payment: number };
  /** Dates prices are published for: monthly, then daily over the recent window. */
  priceDates: { date: Date; age: number }[];
  snapshots: SnapshotPoint[];
  /**
   * The days each hand-valued account had its balance typed on, oldest first, each run
   * ending on today's figure. One reading is not a history, so every such account is here
   * (`statedBalances`, `STATED_EVERY_MONTHS`).
   */
  typedBalances: Record<DemoBalanceKey, TypedBalance[]>;
  /** The PEA's cash: one reading, what a transfer left there. */
  peaCash: { date: Date; amount: number };
}

/**
 * What the PEA's standing order moved `age` months before the anchor date; a month older
 * than the first step keeps the first amount.
 */
export function peaOrderAt(age: number): number {
  let amount = PEA_ORDER_STEPS[0]![1];
  for (const [from, value] of PEA_ORDER_STEPS) if (age <= from) amount = value;
  return amount;
}

/**
 * Monthly payment of a fixed-rate amortizing loan, from the same function the real
 * schedule uses, so the demonstration cannot quote a figure the product would not.
 */
export function monthlyPayment(principal: number, ratePct: number, term: number): number {
  return loanInstalment({ principal, ratePct, termMonths: term }).payment;
}

/** Outstanding balance after `paid` monthly instalments (fractional months floor). */
function amortization(principal: number, ratePct: number, term: number) {
  const r = ratePct / 100 / 12;
  const payment = monthlyPayment(principal, ratePct, term);
  const balances: number[] = [principal];
  for (let m = 1, b = principal; m <= term; m++) {
    b = Math.max(0, b - (payment - b * r));
    balances.push(b);
  }
  return (paid: number) => balances[Math.min(Math.max(0, Math.floor(paid)), term)]!;
}

/**
 * `rates` is a parameter so a test can hand another schedule and tell a computed interest
 * from a written one.
 */
export function buildDemoModel(now: Date, rates: LivretRates = LIVRET_RATES): DemoModel {
  const monthDate = (age: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.round(age), 1));
  const nowMonths = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const yearFrac = (age: number) => (nowMonths - age) / 12;
  const progress = (age: number) => (MONTHS - 1 - age) / (MONTHS - 1);
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  const clamp01 = (p: number) => Math.max(0, Math.min(1, p));

  // Calendar "events" as Gaussian bumps onto 1 (negative amplitude: a drawdown); recent
  // years land near 1, so today's values stay anchored.
  const bump = (y: number, c: number, w: number) => Math.exp(-((y - c) ** 2) / w);
  const factor = (age: number, events: [number, number, number][], floor: number) =>
    Math.max(floor, 1 + events.reduce((s, [c, a, w]) => s + a * bump(yearFrac(age), c, w), 0));
  const MARKET: [number, number, number][] = [
    [2011.7, -0.15, 0.15],
    [2015.8, -0.1, 0.12],
    [2018.95, -0.13, 0.1],
    [2020.22, -0.32, 0.05],
    [2022.55, -0.22, 0.3],
  ];
  const mkt = (age: number) => factor(age, MARKET, 0.45) * (1 + 0.015 * Math.sin(age * 1.7));
  const CRYPTO: [number, number, number][] = [
    [2017.95, 1.9, 0.05],
    [2018.95, -0.6, 0.25],
    [2021.35, 1.3, 0.05],
    [2021.9, 1.9, 0.04],
    [2022.9, -0.5, 0.5],
    [2024.2, 0.7, 0.1],
  ];
  const cyc = (age: number) => factor(age, CRYPTO, 0.2);

  const price: Record<PriceKey, (age: number) => number> = {
    etf: (age) => lerp(40, 95, progress(age)) * mkt(age) * walk.etf(age),
    // A prudent multi-asset fund: dampened exposure to the same market.
    fund: (age) => lerp(110, 152, progress(age)) * (0.4 + 0.6 * mkt(age)) * walk.fund(age),
    stock: (age) => {
      const at = Math.max(age, STOCK_STUCK_AGE);
      return lerp(90, 175, progress(at)) * mkt(at) * walk.stock(at);
    },
    btc: (age) => lerp(2500, 58000, progress(age)) * cyc(age) * walk.btc(age),
    eth: (age) => lerp(120, 2900, progress(age)) * cyc(age) * walk.eth(age),
  };

  // --- lots -----------------------------------------------------------------
  // Invested lines are contribution-driven: the quantity follows the price that month.
  // Crypto is sized backwards from today's value, so no line is set apart from its history.
  const lots: Lot[] = [];
  // Rounded to the cent as a broker bills it, never under the minimum ticket.
  const orderFee = (amount: number) =>
    Math.max(ORDER_FEE_MIN, Math.round(amount * ORDER_FEE_PCT) / 100);
  const buyAmount = (asset: PriceKey, age: number, amount: number) => {
    const unitPrice = price[asset](age);
    lots.push({
      asset: asset as Lot['asset'],
      age,
      amount,
      unitPrice,
      quantity: amount / unitPrice,
      fee: orderFee(amount),
    });
  };
  const buyQuantity = (asset: PriceKey, age: number, quantity: number) => {
    const unitPrice = price[asset](age);
    const amount = quantity * unitPrice;
    lots.push({
      asset: asset as Lot['asset'],
      age,
      quantity,
      unitPrice,
      amount,
      fee: orderFee(amount),
    });
  };

  buyAmount('etf', PEA_AGE, PEA_LUMP);
  for (let age = PEA_MONTHLY_COUNT - 1; age >= 0; age--) buyAmount('etf', age, peaOrderAt(age));
  for (const [age, amount] of PEA_EXTRA_BUYS) buyAmount('etf', age, amount);
  buyAmount('fund', AV_AGE, AV_DEPOSIT);
  for (const [age, amount] of AV_TOP_UPS) buyAmount('fund', age, amount);
  buyAmount('stock', CTO_AGE, CTO_DEPOSIT);
  for (const [age, amount] of CTO_TOP_UPS) buyAmount('stock', age, amount);

  // Three buys per coin, spread over the cycles, weighted oldest-first.
  const CRYPTO_BUYS: { asset: PriceKey; target: number; plan: [number, number][] }[] = [
    {
      asset: 'btc',
      target: BTC_VALUE_NOW,
      plan: [
        [100, 0.5],
        [60, 0.3],
        [30, 0.2],
      ],
    },
    {
      asset: 'eth',
      target: ETH_VALUE_NOW,
      plan: [
        [95, 0.5],
        [55, 0.3],
        [25, 0.2],
      ],
    },
  ];
  for (const { asset, target, plan } of CRYPTO_BUYS) {
    const totalQuantity = target / price[asset](0);
    for (const [age, weight] of plan) buyQuantity(asset, age, totalQuantity * weight);
  }

  const sum = (fn: (l: Lot) => number, asset: PriceKey, upToAge = 0) =>
    lots.filter((l) => l.asset === asset && l.age >= upToAge).reduce((s, l) => s + fn(l), 0);
  const quantityAt = (asset: PriceKey, age: number) => sum((l) => l.quantity, asset, age);
  const byKey = <T>(fn: (k: PriceKey) => T) =>
    Object.fromEntries(PRICE_KEYS.map((k) => [k, fn(k)])) as Record<PriceKey, T>;

  const quantity = byKey((k) => quantityAt(k, 0));
  const costBasis = byKey((k) => sum((l) => l.amount, k));
  const valueNow = byKey((k) => quantity[k] * price[k](0));

  // --- properties and their loans ------------------------------------------
  const homeAmort = amortization(LOAN_PRINCIPAL, LOAN_RATE, LOAN_TERM);
  const studioAmort = amortization(STUDIO_PRINCIPAL, STUDIO_RATE, STUDIO_TERM);
  const house = {
    value: (age: number) =>
      age > HOUSE_AGE
        ? 0
        : lerp(HOUSE_PURCHASE, HOUSE_VALUE_NOW, clamp01((HOUSE_AGE - age) / HOUSE_AGE)),
    remaining: (age: number) => (age > HOUSE_AGE ? 0 : homeAmort(HOUSE_AGE - age)),
    payment: monthlyPayment(LOAN_PRINCIPAL, LOAN_RATE, LOAN_TERM),
  };
  const studio = {
    value: (age: number) =>
      age > STUDIO_AGE
        ? 0
        : lerp(STUDIO_PURCHASE, STUDIO_VALUE_NOW, clamp01((STUDIO_AGE - age) / STUDIO_AGE)),
    remaining: (age: number) => (age > STUDIO_AGE ? 0 : studioAmort(STUDIO_AGE - age)),
    payment: monthlyPayment(STUDIO_PRINCIPAL, STUDIO_RATE, STUDIO_TERM),
  };

  // --- the points history is sampled at ------------------------------------
  // Daily over the recent window, monthly before it.
  const dayDate = (daysAgo: number) => {
    const d = new Date(now.getTime() - daysAgo * MS_PER_DAY);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  };
  const points: { date: Date; age: number }[] = [];
  // A month-start at or after `dailyFrom` belongs to the daily loop. Compared as dates,
  // not as a day count, which let an edge month-start through twice and broke the unique
  // index on the price history once a month.
  const dailyFrom = dayDate(DAILY_DAYS).getTime();
  for (let age = MONTHS - 1; age >= 0; age--) {
    const date = monthDate(age);
    if (date.getTime() >= dailyFrom) continue;
    points.push({ date, age });
  }
  for (let d = DAILY_DAYS; d >= 0; d--) points.push({ date: dayDate(d), age: d / DAYS_PER_MONTH });

  // --- balances through time ------------------------------------------------
  // The PEA's cash belongs to the investissement category from the day it landed, as in
  // the live valuation.
  const peaCashAt = (age: number) => (age <= PEA_CASH_DAYS / DAYS_PER_MONTH ? PEA_CASH_NOW : 0);
  const investedAt = (age: number) =>
    quantityAt('etf', age) * price.etf(age) +
    quantityAt('fund', age) * price.fund(age) +
    quantityAt('stock', age) * price.stock(age) +
    peaCashAt(age);
  const cryptoAt = (age: number) =>
    quantityAt('btc', age) * price.btc(age) + quantityAt('eth', age) * price.eth(age);
  /**
   * What is left of the month's pay on a given day, as a share of an ordinary balance. Read
   * off the calendar, and each day spends its own amount, so the month draws a staircase
   * rather than a smooth wave no account ever drew.
   */
  const monthShapes = new Map<number, Float64Array>();
  const checkingShape = (date: Date) => {
    const month = date.getUTCFullYear() * 12 + date.getUTCMonth();
    let days = monthShapes.get(month);
    if (!days) {
      days = new Float64Array(32);
      let left = 1 + CHECKING_CARRY_OVER + CHECKING_CARRY_SPREAD * (spread(month * 7 + 11) * 2 - 1);
      for (let day = 1; day <= 31; day++) {
        left -= CHECKING_DAILY_SPEND * (0.3 + 1.4 * spread(month * 64 + day));
        if (day === BALANCE_DAY) left -= CHECKING_ORDERS_SHARE;
        days[day] = left;
      }
      monthShapes.set(month, days);
    }
    return days[date.getUTCDate()]!;
  };
  // Anchored on the build day, like `walkOf`: today's balance is shown elsewhere.
  const checkingAnchor = checkingShape(now);
  const checkingAt = (age: number, date: Date) =>
    Math.max(300, lerp(900, CHECKING_NOW, progress(age)) * (checkingShape(date) / checkingAnchor));
  // Savings climb, and dip when money leaves them: every lump sum elsewhere has its
  // counterpart here, plus a car and some works.
  const OUTFLOWS: [number, number][] = [
    [HOUSE_AGE, HOUSE_DOWN_PAYMENT],
    [STUDIO_AGE, STUDIO_DOWN_PAYMENT],
    [PEA_AGE, PEA_LUMP],
    [AV_AGE, AV_DEPOSIT],
    [CTO_AGE, CTO_DEPOSIT],
  ];
  const withdrawal = (age: number, atAge: number, amount: number) =>
    amount * bump(yearFrac(age), yearFrac(atAge), 0.02);
  const savingsAt = (age: number) =>
    Math.max(
      1200,
      lerp(2200, LIVRET_A_NOW + LDDS_NOW, progress(age)) -
        OUTFLOWS.reduce((s, [atAge, amount]) => s + withdrawal(age, atAge, amount), 0) -
        4000 * bump(yearFrac(age), 2019.5, 0.05) -
        3000 * bump(yearFrac(age), 2023.2, 0.05),
    );
  const rampTo = (target: number, startAge: number) => (age: number) =>
    age > startAge ? 0 : lerp(0, target, clamp01((startAge - age) / startAge));

  const crowdAt = rampTo(CROWD_NOW, CROWD_AGE);
  const scpiAt = rampTo(SCPI_NOW, SCPI_AGE);

  // --- the days an account nobody prices was written down on ----------------
  const today = dayDate(0);
  /** The first of the month `age` months back, which is a day the history has a point for. */
  const monthFirst = (age: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, 1));

  // --- the LDDS, whose curve comes out of the rate --------------------------
  /**
   * Every euro that ever landed on the LDDS, dated: an opening figure, the standing order
   * on the first of each month and, each 31 December, the year's interest at the rate in
   * force month by month. Computed from `LIVRET_RATES`, so nothing can disagree with it.
   * By the month rather than the quinzaine: a few cents a year of difference.
   */
  const lddsEvents = (opening: number) => {
    const events: { date: Date; amount: number; kind: BalanceChangeKind }[] = [];
    let balance = opening;
    let accrued = 0;
    for (let age = LDDS_AGE; age >= 0; age--) {
      const month = monthDate(age);
      if (age < LDDS_AGE) {
        events.push({ date: month, amount: LDDS_DEPOSIT, kind: 'transfer' });
        balance += LDDS_DEPOSIT;
      }
      accrued += (balance * livretRateAt(month, rates)) / 100 / 12;
      if (month.getUTCMonth() === 11) {
        const date = new Date(Date.UTC(month.getUTCFullYear(), 11, 31));
        events.push({ date, amount: accrued, kind: 'earnings' });
        balance += accrued;
        accrued = 0;
      }
    }
    return events;
  };
  const lddsOpenedOn = monthDate(LDDS_AGE);
  const balanceFrom = (opening: number, events: ReturnType<typeof lddsEvents>, on: Date) =>
    on.getTime() < lddsOpenedOn.getTime()
      ? 0
      : events.reduce((b, e) => (e.date.getTime() <= on.getTime() ? b + e.amount : b), opening);
  /**
   * The opening balance, solved: the closing balance is affine in it, so two runs pin the
   * line and this is where it crosses `LDDS_NOW`. `demo-model.test.ts` holds it plausible.
   */
  const LDDS_OPENING = (() => {
    const today0 = dayDate(0);
    const zero = balanceFrom(0, lddsEvents(0), today0);
    const unit = balanceFrom(1000, lddsEvents(1000), today0);
    return ((LDDS_NOW - zero) * 1000) / (unit - zero);
  })();
  const lddsSchedule = lddsEvents(LDDS_OPENING);
  const lddsOn = (date: Date) => balanceFrom(LDDS_OPENING, lddsSchedule, date);

  /**
   * What the Livret A held: the household's buffer, scaled to today's figure. Every lump
   * sum comes out of it, so no step is qualified. The category is this plus the LDDS, so
   * the two bands add up to the cent.
   */
  const livretAAt = (age: number) => (LIVRET_A_NOW / (LIVRET_A_NOW + LDDS_NOW)) * savingsAt(age);

  /**
   * What put the money on the LDDS between two readings, or null when the schedule cannot
   * name it in one word.
   */
  const lddsStep = (from: Date, to: Date): BalanceChangeKind | null => {
    const kinds = new Set(
      lddsSchedule
        .filter((e) => e.date.getTime() > from.getTime() && e.date.getTime() <= to.getTime())
        .map((e) => e.kind),
    );
    return kinds.size === 1 ? [...kinds][0]! : null;
  };

  /**
   * The days one account nobody prices was written down on, and what it was worth on each.
   *
   * Each reading is `value` on that day at the age the stored history used (integer months,
   * or fractional inside the daily window), always on the first of a month, so the
   * account's Performance tab and its category agree to the cent. No step is qualified
   * unless `kindOf` knows it: `changeKind` is the reader's answer.
   *
   * A capitalised run is also read on 31 December, the day interest lands, so a step is
   * never the order and the year's interest in one figure.
   */
  const statedBalances = (
    value: (age: number, date: Date) => number,
    {
      every,
      oldest,
      capitalised = false,
      everyDaysRecently = 0,
      kindOf,
    }: {
      every: number;
      oldest: number;
      capitalised?: boolean;
      everyDaysRecently?: number;
      kindOf?: (from: Date, to: Date) => BalanceChangeKind | null;
    },
  ): TypedBalance[] => {
    const days = new Map<number, { date: Date; age: number }>();
    const at = (date: Date, age: number) => days.set(date.getTime(), { date, age });
    for (let age = Math.floor(oldest / every) * every; age >= 0; age -= every) {
      const date = monthFirst(age);
      at(date, age);
      // The extra reading carries the age of the month it closes.
      if (capitalised && date.getUTCMonth() === 11)
        at(new Date(Date.UTC(date.getUTCFullYear(), 11, 31)), age);
    }
    // Read every few days over the recent window, on days the history has points for
    // (see `checkingAt`); keyed on the day, so a month-first is not written twice.
    if (everyDaysRecently)
      for (let d = DAILY_DAYS; d >= 0; d -= everyDaysRecently) at(dayDate(d), d / DAYS_PER_MONTH);
    const run: TypedBalance[] = [];
    const sorted = [...days.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
    for (const { date, age } of sorted) {
      if (date.getTime() >= today.getTime()) continue;
      const daysAgo = (today.getTime() - date.getTime()) / MS_PER_DAY;
      const balance = round2(
        value(date.getTime() >= dailyFrom ? daysAgo / DAYS_PER_MONTH : age, date),
      );
      // Worth nothing means not opened yet: the run starts at the first real reading.
      if (balance === 0) continue;
      const previous = run[run.length - 1];
      run.push({
        date,
        balance,
        changeKind: previous && kindOf ? kindOf(previous.date, date) : null,
      });
    }
    // Today closes the run on the figure every screen shows, its step left unanswered for
    // the movement list to ask.
    run.push({ date: today, balance: round2(value(0, today)), changeKind: null });
    return run;
  };

  /** The savings of the day: the buffer plus the LDDS, so the stack cannot drift off its curve. */
  const savingsOn = (age: number, date: Date) => livretAAt(age) + lddsOn(date);

  const snapshots: SnapshotPoint[] = points.map(({ date, age }) => {
    // Property at its gross value, the loans on their own `passif` line, as a real
    // snapshot is written, so the drift and the ring divide by the same gross.
    const liabilities = house.remaining(age) + studio.remaining(age);
    const byCat: Record<string, number> = {
      courant: checkingAt(age, date),
      livret: savingsOn(age, date),
      investissement: investedAt(age),
      crypto: cryptoAt(age),
      crowdlending: crowdAt(age),
      immobilier: scpiAt(age) + house.value(age) + studio.value(age),
    };
    const gross = Object.values(byCat).reduce((s, v) => s + v, 0);
    if (liabilities > 0) byCat.passif = -liabilities;
    return { date, age, byCat, gross, liabilities, net: gross - liabilities };
  });

  return {
    monthDate,
    price,
    lots,
    quantity,
    costBasis,
    valueNow,
    house,
    studio,
    priceDates: points,
    snapshots,
    typedBalances: {
      // From the first month drawn: the livret category is a stack of two unpriced
      // accounts, and a band starting late would draw years of nothing under its curve.
      livretA: statedBalances(livretAAt, {
        every: STATED_EVERY_MONTHS,
        oldest: MONTHS - 1,
      }),
      // Back to its opening, and read on 31 December too (`LDDS_AGE`, `statedBalances`).
      ldds: statedBalances((_age, date) => lddsOn(date), {
        every: STATED_EVERY_MONTHS,
        oldest: LDDS_AGE,
        capitalised: true,
        kindOf: lddsStep,
      }),
      // Read weekly over the recent window (`CHECKING_READ_EVERY_DAYS`): monthly readings
      // drew a slow wave where the category page drew a statement's staircase.
      checking: statedBalances(checkingAt, {
        every: STATED_EVERY_MONTHS,
        oldest: BALANCE_YEARS * 12,
        everyDaysRecently: CHECKING_READ_EVERY_DAYS,
      }),
      crowd: statedBalances(crowdAt, { every: STATED_EVERY_MONTHS, oldest: BALANCE_YEARS * 12 }),
      scpi: statedBalances(scpiAt, { every: REVALUED_EVERY_MONTHS, oldest: SCPI_AGE }),
      house: statedBalances(house.value, { every: REVALUED_EVERY_MONTHS, oldest: HOUSE_AGE }),
      studio: statedBalances(studio.value, { every: REVALUED_EVERY_MONTHS, oldest: STUDIO_AGE }),
      // A loan is restated monthly by the lender, and amortizes monthly; read quarterly,
      // the passif bands stood 2 294 EUR off their curve on 23 of 32 points.
      mortgage: statedBalances(house.remaining, {
        every: STATED_EVERY_MONTHS,
        oldest: HOUSE_AGE,
      }),
      studioLoan: statedBalances(studio.remaining, {
        every: STATED_EVERY_MONTHS,
        oldest: STUDIO_AGE,
      }),
    },
    peaCash: { date: dayDate(PEA_CASH_DAYS), amount: PEA_CASH_NOW },
  };
}
