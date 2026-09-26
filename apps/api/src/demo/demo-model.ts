import { loanInstalment, type BalanceChangeKind } from '@badlen/shared';
import { round2 } from '../common/num';

/**
 * The numbers behind the demonstration account.
 *
 * Kept apart from the persistence code because it is a model worth testing on its own
 * (today's holdings, the history leading to them and the loans against the properties all
 * derive from one schedule), and because it is anchored to a date passed in, so the same
 * model can be rebuilt later to keep the demo current.
 *
 * The portfolio is deliberately modest: a household with a home, a small rental studio,
 * ten years of standing orders on a share-savings plan, a life-insurance contract fed
 * beside it and a token amount of crypto. A demo showing half a million euros teaches
 * nothing, and one whose invested lines are worth a few thousand teaches nothing either,
 * because every percentage taken on them rounds to a coin.
 */

/** Months of history to synthesize (16 years). */
export const MONTHS = 192;
/**
 * The recent window gets one point per day instead of one per month. Without it,
 * picking "1 month" on a chart drew a single point.
 */
export const DAILY_DAYS = 120;

// Timeline anchors, in months before the anchor date.
export const HOUSE_AGE = 132; // main residence bought ~11 years ago
export const SCPI_AGE = 48;
export const PEA_AGE = 120;
export const AV_AGE = 84;
export const CTO_AGE = 96;
export const CRYPTO_AGE = 108;
const CROWD_AGE = 48;
export const STUDIO_AGE = 60;

// Main residence and its mortgage. The loan covers nearly the whole price,
// because the down payment has to come out of the savings modelled below: a
// household holding eighteen thousand euros today never put fifty thousand down
// eleven years ago, and pretending otherwise made net worth jump by the missing
// amount on the month of the purchase.
export const HOUSE_PURCHASE = 200_000;
export const HOUSE_VALUE_NOW = 240_000;
export const LOAN_PRINCIPAL = 195_000;
export const LOAN_RATE = 2.4;
export const LOAN_TERM = 300; // 25 years, so the instalment stays affordable
export const HOUSE_DOWN_PAYMENT = HOUSE_PURCHASE - LOAN_PRINCIPAL;

// A small rental studio, financed by its own loan. Sized, with the mortgage, so
// the two monthly payments stay under HCSF_MAX_DEBT_RATIO_PCT of net income --
// the ceiling itself is in `packages/shared/src/external-rules.ts`, with the
// decision that set it.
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
 * What waits on the PEA's compte espèces, and since when.
 *
 * A PEA is two accounts, and showing only one leaves the securities without a euro of the
 * cash they were bought with. An ordinary amount, a transfer made and not yet placed,
 * dated a few days back so its age reads as a statement made on a real day.
 */
export const PEA_CASH_NOW = 312.4;
export const PEA_CASH_DAYS = 11;
export const SCPI_NOW = 1_000;
export const SCPI_COST = 950;

/**
 * How far back the two accounts nobody prices and nobody decomposes are read.
 *
 * The checking account and the crowdlending wallet. Each is the only account of its
 * category, so no screen takes their category apart into bands and the depth of their run
 * answers one question: is it a movement list a reader can still read.
 *
 * Every other account valued by hand is read back to its own beginning, because its
 * category is drawn as a stack of its accounts and a band starting late claims the reader
 * owned nothing. See `STATED_EVERY_MONTHS`.
 */
export const BALANCE_YEARS = 3;
/**
 * The day of the month the standing order lands on the two livrets, as the checking
 * account shows it leaving.
 *
 * The checking account's day and not the livret's: the livrets carry a monthly reading of
 * what they were worth, on the first of the month, for the reason `STATED_EVERY_MONTHS`
 * gives. The two screens neither corroborate nor contradict one transfer, because a livret
 * used as a buffer takes money back out and nobody wrote down what the household did with
 * the difference.
 */
export const BALANCE_DAY = 24;
/** What that standing order takes off the checking account for each livret every month. */
export const LIVRET_A_DEPOSIT = 200;
export const LDDS_DEPOSIT = 100;

/**
 * How often a reader writes down the balance of an account nobody prices for them, in
 * months.
 *
 * Two cadences, split between a figure somebody publishes and an estimate somebody makes.
 * A current account, a crowdlending wallet, a livret and the capital still owed on a loan
 * are restated every month by whoever holds them. A flat, a studio and an SCPI are an
 * estimate, and one re-read every month would be several readings of one number with
 * steps of nothing between the pairs that say something.
 *
 * Neither is a sampling rate of a curve, which is what makes them safe: each reading is
 * that account's own value on that day, the very figure the stored history holds, so the
 * account's Performance tab and the category above it are one curve read at two grains.
 *
 * The livrets follow the same rule rather than carrying a running total of their standing
 * order. Such a run buys the movement list a shape a reader recognises and costs the
 * category page its decomposition: a stack whose bands miss the curve they decompose by
 * more than one percent says so in words (`mismatchOf`, in the dashboard service), and an
 * order large enough for a household to set is larger than that, because every lump sum
 * elsewhere in this portfolio is funded out of those same savings.
 *
 * What that costs is that the demonstration pre-fills no `BALANCE_CHANGE_KINDS` answer at
 * all, so no screen of it shows a step a reader has qualified.
 */
export const STATED_EVERY_MONTHS = 1;
export const REVALUED_EVERY_MONTHS = 3;

// Invested contributions, which is what a saver actually decides. The lump sums are
// small because each is taken out of the savings modelled below, and an opening deposit
// larger than the savings of the time would make invested capital appear from nowhere.
// The monthly instalments and the occasional buys come out of income rather than out of
// the savings stock, so they need no such counterpart.
const PEA_LUMP = 5_000;
/**
 * What the standing order on the PEA moves today. The very figure the checking account
 * shows leaving on the 6th, so the two screens describe one transfer.
 */
export const PEA_MONTHLY = 250;
/** A deliberate second name for PEA_AGE: the instalment count and the account's age in
 * months are the same number for a different reason, and the name says which. */
const PEA_MONTHLY_COUNT = PEA_AGE; // a standing order since the PEA opened
/**
 * The amounts that standing order has been set to, oldest step first: from what age in
 * months it applied, and what it moved from then on.
 *
 * A saver does not put the same amount aside for ten years, and a demonstration that says
 * they do draws every bar the same height on a page that reads by year, which is the one
 * shape a real portfolio never has. The smallest step is under the broker's minimum ticket
 * and the others are over it, so one visitor meets both billing cases.
 */
export const PEA_ORDER_STEPS: [number, number][] = [
  [PEA_AGE, 150],
  [84, 350],
  [36, PEA_MONTHLY],
];
/**
 * What the household placed on top of the standing order, and when: a month before the
 * anchor date, and the amount bought that month.
 *
 * A bonus, a tax refund, a fuller year. This is what makes one year differ from the next
 * rather than the standing order, which by definition does not, and each amount pays its
 * own brokerage above the minimum ticket.
 *
 * It comes out of income, so it needs no counterpart in the savings curve. All of them
 * are older than the operations the checking account carries, so no month of that ledger
 * has to answer for one.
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
 * The versements that followed the life insurance's opening deposit, on the same reading
 * as `PEA_EXTRA_BUYS`.
 *
 * The contract is the expensive line of this portfolio, at `FUND_TER` a year against the
 * index fund's `ETF_TER`, and one holding a single old deposit is too small for that rate
 * to say anything. Fed as a French saver really feeds an assurance-vie, it becomes the
 * line that costs the most while being far from the largest, which is what the fees page
 * has to be able to show.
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
/**
 * The two buys that followed on the securities account, on the same reading as
 * `PEA_EXTRA_BUYS`.
 *
 * A share carries no ongoing charge, so this line says nothing on the funds table and
 * everything on the two others: two orders more than twice apart in size, both well over
 * the minimum ticket, on an account whose only other order is three years older.
 */
export const CTO_TOP_UPS: [number, number][] = [
  [54, 900],
  [30, 2_100],
];

/**
 * The ongoing charges the two fund lines declare, as a percentage per year.
 *
 * Only the funds carry one. A share and a coin have no ongoing charge at all, so they
 * declare none rather than a zero, which is what the fees rule expects: a zero would drag
 * the portfolio's average charge under what it really pays.
 *
 * The index fund's is what a large world-tracking ETF really charges; the multi-support
 * one is illustrative, an order of magnitude for the prudent unit-linked fund of a French
 * contract. The pair is what makes the fees screen worth opening: the life insurance is
 * worth well under half the index fund and costs more than twice as much every year.
 */
export const ETF_TER = 0.2;
export const FUND_TER = 1.6;

/**
 * The brokerage each dated order pays: a share of what it moves, never under a floor.
 *
 * A percentage with a minimum ticket is the shape every French broker, contract and
 * exchange really bills in, and the floor is what the demonstration would otherwise miss,
 * since the coin buys move a few dozen euros each and a rate alone would bill them in
 * cents. Both figures are illustrative.
 *
 * Stated per order and not as a total typed on the line: a line carrying dated orders is
 * read off those orders and the typed column is ignored, so a total typed there would be
 * shown on no screen at all.
 */
export const ORDER_FEE_PCT = 0.5;
export const ORDER_FEE_MIN = 1;

// Crypto is expressed as a value today, because that is how someone thinks about
// a token position ("a few hundred euros of bitcoin"), and the quantity follows.
export const BTC_VALUE_NOW = 600;
export const ETH_VALUE_NOW = 400;

const MS_PER_DAY = 86_400_000;
const DAYS_PER_MONTH = 365.25 / 12;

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
 * One day somebody typed a livret's balance on, and what the step ending there was.
 *
 * `changeKind` is the reader's own answer about that step and nothing derives it, so the
 * demonstration carries it given wherever the schedule below knows what the money did.
 * The newest step is left unanswered on purpose: that state is what the two words of the
 * movement list are for.
 */
interface TypedBalance {
  date: Date;
  balance: number;
  changeKind: BalanceChangeKind | null;
}

/**
 * The accounts of the demonstration whose value is a balance somebody typed.
 *
 * Named here rather than counted in the seeding, because the list is the guarantee: every
 * account the seeding creates that holds no priced line has to appear in it, or it lands
 * on the screen with one reading and no history. `demo-seed.test.ts` holds that to it.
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
   * The days each account valued by hand had its balance typed on, oldest first, every run
   * ending on today's figure, so nothing moves on the other screens.
   *
   * Every account whose value is a figure somebody states is in here, because one reading
   * is a value and not a history: an account carrying today's alone has a Performance tab
   * with nothing to draw and a movement list with nothing to list. Each is its own
   * category's curve read at the cadence and depth that holding is really read at
   * (`statedBalances`, `STATED_EVERY_MONTHS`).
   */
  typedBalances: Record<DemoBalanceKey, TypedBalance[]>;
  /**
   * The day the PEA's cash was last stated, and the figure stated on it. One reading and
   * not a run: the plan's espèces are what a transfer left there, and nothing about them
   * moves until the visitor moves it.
   */
  peaCash: { date: Date; amount: number };
}

/**
 * What the PEA's standing order moved on the month `age` months before the anchor date.
 * The steps are read oldest first and the last one the month has reached wins, so a month
 * older than the first step keeps the first amount rather than silently buying nothing.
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

export function buildDemoModel(now: Date): DemoModel {
  const monthDate = (age: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.round(age), 1));
  const nowMonths = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const yearFrac = (age: number) => (nowMonths - age) / 12;
  const progress = (age: number) => (MONTHS - 1 - age) / (MONTHS - 1);
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  const clamp01 = (p: number) => Math.max(0, Math.min(1, p));

  // Deterministic factor built from calendar "events": each [center, amp, width]
  // adds a Gaussian bump onto 1 (a negative amplitude is a drawdown). Recent years
  // land near 1, so today's values stay anchored while the past gains real shape.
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
    etf: (age) => lerp(40, 95, progress(age)) * mkt(age),
    // A prudent multi-asset fund: dampened exposure to the same market.
    fund: (age) => lerp(110, 152, progress(age)) * (0.4 + 0.6 * mkt(age)),
    stock: (age) => lerp(90, 175, progress(age)) * mkt(age),
    btc: (age) => lerp(2500, 58000, progress(age)) * cyc(age),
    eth: (age) => lerp(120, 2900, progress(age)) * cyc(age),
  };

  // --- lots -----------------------------------------------------------------
  // Invested lines are contribution-driven: the saver decides an amount, and the
  // quantity follows from the price that month. Crypto is the other way round: the
  // position is described by what it is worth today, and the dated buys are sized
  // to land exactly there, so no line is ever set by hand next to its own history.
  const lots: Lot[] = [];
  // Rounded to the cent as a broker bills it, and never under the minimum ticket. A
  // percentage of an amount is that amount times the rate in cents, so the rounding is
  // the whole conversion and no second division rounds a second time.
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

  const keys: PriceKey[] = ['etf', 'fund', 'stock', 'btc', 'eth'];
  const sum = (fn: (l: Lot) => number, asset: PriceKey, upToAge = 0) =>
    lots.filter((l) => l.asset === asset && l.age >= upToAge).reduce((s, l) => s + fn(l), 0);
  const quantityAt = (asset: PriceKey, age: number) => sum((l) => l.quantity, asset, age);
  const byKey = <T>(fn: (k: PriceKey) => T) =>
    Object.fromEntries(keys.map((k) => [k, fn(k)])) as Record<PriceKey, T>;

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
  // Daily over the recent window, monthly before it. A month-start that falls
  // inside the daily window is dropped, so no date is published twice.
  const dayDate = (daysAgo: number) => {
    const d = new Date(now.getTime() - daysAgo * MS_PER_DAY);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  };
  const points: { date: Date; age: number }[] = [];
  // The daily loop below owns every date from `dailyFrom` onward, so a month-start
  // at or after it is dropped here. Comparing the dates themselves, rather than
  // counting elapsed days against DAILY_DAYS, is what keeps that exact: measured in
  // days, a month-start sitting on the window's edge is 120 days and a few hours
  // old, so it passed the day count and was published a second time by the daily
  // loop. The duplicate broke the seed outright (unique index on the price history)
  // on the one day a month when today minus 120 days lands on a first of month.
  const dailyFrom = dayDate(DAILY_DAYS).getTime();
  for (let age = MONTHS - 1; age >= 0; age--) {
    const date = monthDate(age);
    if (date.getTime() >= dailyFrom) continue;
    points.push({ date, age });
  }
  for (let d = DAILY_DAYS; d >= 0; d--) points.push({ date: dayDate(d), age: d / DAYS_PER_MONTH });

  // --- balances through time ------------------------------------------------
  // The cash on the PEA is part of the investissement category from the day it landed,
  // and of nothing before it: the stored history and the live valuation both add the
  // plan's espèces to its lines, so a curve that left them out would end a few hundred
  // euros under the figure every screen shows today.
  const peaCashAt = (age: number) => (age <= PEA_CASH_DAYS / DAYS_PER_MONTH ? PEA_CASH_NOW : 0);
  const investedAt = (age: number) =>
    quantityAt('etf', age) * price.etf(age) +
    quantityAt('fund', age) * price.fund(age) +
    quantityAt('stock', age) * price.stock(age) +
    peaCashAt(age);
  const cryptoAt = (age: number) =>
    quantityAt('btc', age) * price.btc(age) + quantityAt('eth', age) * price.eth(age);
  // Checking wobbles month to month around a rising baseline.
  const checkingAt = (age: number) =>
    Math.max(
      300,
      lerp(900, CHECKING_NOW, progress(age)) +
        420 * Math.sin(age * 0.9) +
        240 * Math.sin(age * 2.3),
    );
  // Savings climb, and dip when money leaves them. Every lump sum elsewhere in the
  // portfolio has its counterpart here (the two down payments, the three opening
  // deposits), plus a car and some works, so nothing is ever funded from thin air.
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

  /**
   * What one livret held on a given month: its share of the household's savings.
   *
   * The share is taken on today's two figures and never moves, so the two runs always add
   * up to the curve rather than to something near it, and each account's own Performance
   * tab is that curve read at the grain of one account.
   */
  const livretAt = (amountNow: number) => (age: number) =>
    (amountNow / (LIVRET_A_NOW + LDDS_NOW)) * savingsAt(age);

  /**
   * The days one account nobody prices was written down on, and what it was worth on each.
   *
   * Each reading is `value` on that very day, the same function the stored history is
   * written with, so the account's Performance tab and the category above it are one curve
   * read at two grains and the bands of a category page add up to the curve they
   * decompose. Nothing is derived from a step and no step is qualified: `changeKind` is
   * the reader's answer about what moved the money, and answering it for a house or a
   * current account would be inventing it (see `BALANCE_CHANGE_KINDS`).
   *
   * One reading is not a history, which is the state this run exists to leave: an account
   * carrying today's figure alone has a Performance tab saying there is nothing over the
   * period and a movement list saying nothing ever moved. `every` and `oldest` are the
   * cadence and the depth that kind of holding is really read at.
   *
   * Every reading falls on the first of a month, a day the stored history has a point for,
   * and is taken at the very age that point was written with: an integer number of months
   * where the history is monthly, and the fractional age inside the daily window. Both
   * grains of one function on one day, so the two curves agree to the cent.
   */
  const statedBalances = (
    value: (age: number) => number,
    { every, oldest }: { every: number; oldest: number },
  ): TypedBalance[] => {
    const run: TypedBalance[] = [];
    for (let age = Math.floor(oldest / every) * every; age >= 0; age -= every) {
      const date = monthFirst(age);
      if (date.getTime() >= today.getTime()) continue;
      const daysAgo = (today.getTime() - date.getTime()) / MS_PER_DAY;
      const balance = round2(value(date.getTime() >= dailyFrom ? daysAgo / DAYS_PER_MONTH : age));
      // An account worth nothing is an account that did not exist yet: the two ramps open
      // at zero on the month they start from, and nobody writes a nought down on the day
      // they open an SCPI. The run starts on the first reading there was something to read.
      if (balance === 0) continue;
      run.push({ date, balance, changeKind: null });
    }
    // Today closes the run on the figure every other screen shows, so no total moves.
    run.push({ date: today, balance: round2(value(0)), changeKind: null });
    return run;
  };

  const snapshots: SnapshotPoint[] = points.map(({ date, age }) => {
    // Property is carried at its gross value, with the outstanding loans on their
    // own `passif` line: exactly the shape a real user's snapshot is written in.
    // Carrying it net of its loan instead made the demonstration account the only
    // one whose category percentages were shares of net worth rather than of gross
    // assets, and that is how the allocation drift came to read 59.6 % of property
    // where the dashboard ring read 77.8 % for the same holding.
    const liabilities = house.remaining(age) + studio.remaining(age);
    const byCat: Record<string, number> = {
      courant: checkingAt(age),
      livret: savingsAt(age),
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
      // The two livrets go back to the first month the model draws, and not to
      // `BALANCE_YEARS`: theirs is the one category of the demonstration made of two
      // accounts nobody prices, so it is drawn as a stack of them, and a run that started
      // three years ago drew thirteen years of nothing under a curve that climbed.
      livretA: statedBalances(livretAt(LIVRET_A_NOW), {
        every: STATED_EVERY_MONTHS,
        oldest: MONTHS - 1,
      }),
      ldds: statedBalances(livretAt(LDDS_NOW), {
        every: STATED_EVERY_MONTHS,
        oldest: MONTHS - 1,
      }),
      checking: statedBalances(checkingAt, {
        every: STATED_EVERY_MONTHS,
        oldest: BALANCE_YEARS * 12,
      }),
      crowd: statedBalances(crowdAt, { every: STATED_EVERY_MONTHS, oldest: BALANCE_YEARS * 12 }),
      scpi: statedBalances(scpiAt, { every: REVALUED_EVERY_MONTHS, oldest: SCPI_AGE }),
      house: statedBalances(house.value, { every: REVALUED_EVERY_MONTHS, oldest: HOUSE_AGE }),
      studio: statedBalances(studio.value, { every: REVALUED_EVERY_MONTHS, oldest: STUDIO_AGE }),
      // A loan is read monthly and the walls quarterly, though the two were bought on the
      // same day: what is still owed is a figure the lender restates every month, and the
      // amortization this model runs steps on that very cadence. Read quarterly, the two
      // bands of the passif page stood up to 2 294 EUR off their own curve on 23 of the 32
      // points of a month -- two instalments of arrears, against a threshold of 1 562.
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
