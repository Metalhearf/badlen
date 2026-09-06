import { loanInstalment, type BalanceChangeKind } from '@badlen/shared';

/**
 * The numbers behind the demonstration account.
 *
 * Kept apart from the persistence code for two reasons. It is a model, so it is
 * worth testing on its own (the portfolio has to stay coherent: today's holdings,
 * the history that leads to them and the loans against the properties all derive
 * from the same schedule). And it is anchored to a date passed in, so the same
 * model can be rebuilt later to keep the demo current without editing anything.
 *
 * The portfolio is deliberately modest: a household with a home, a small rental
 * studio, ten years of standing orders on a share-savings plan, a life-insurance
 * contract fed beside it and a token amount of crypto. A demo that shows half a
 * million euros teaches nothing to the person reading it -- and a demo whose
 * invested lines are worth a few thousand euros teaches nothing either, because
 * every percentage taken on them rounds to a coin. What is invested here is what a
 * saver of this age really holds after ten years of putting money aside.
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
/** @contract A parameter of the demo model, stated for the reader as much as for the code. */
export const CROWD_AGE = 48;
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
/** @contract A parameter of the demo model, stated for the reader as much as for the code. */
export const CROWD_NOW = 5_300;
/**
 * What waits on the PEA's compte espèces, and since when.
 *
 * A PEA is two accounts, and showing only one of them leaves five lines of securities
 * and not a euro of the cash every one of those lines was bought with, so a visitor sees
 * the screen where cash is stated without ever seeing what it is for. This is an
 * ordinary, modest amount -- a transfer made and not yet placed, which
 * is exactly the state the pocket exists to hold -- dated a few days back rather than
 * today, so its age reads as a real statement made on a real day.
 */
export const PEA_CASH_NOW = 312.4;
export const PEA_CASH_DAYS = 11;
export const SCPI_NOW = 1_000;
export const SCPI_COST = 950;

// The days a livret's balance was written down on, and what the money did between two of
// them. A single figure is no movement at all, so an account read once is an account the
// movement list has nothing to say about; these are what give it something.
/** Years of typed balances the two livrets carry. */
export const BALANCE_YEARS = 3;
/**
 * How often the run meets the savings curve again, in months.
 *
 * The one figure here with a cost on both sides, so it is stated rather than buried. A
 * livret filled by a standing order stands above the curve until the household spends out
 * of it, and this is how far it is allowed to drift: three months of the order, and no
 * more. Twelve was tried first and it put the Livret A 2 100 euros above its own balance in
 * July -- read on the account's Performance tab, which values the typed balances, against
 * the category's, which reads the stored history, and the two disagreed by a sixth of the
 * holding. One month would end the drift outright and cost the list its shape: a withdrawal
 * between every two deposits, twenty-five rows a year, and no month that is only a deposit.
 */
export const BALANCE_ANCHOR_MONTHS = 3;
/**
 * The day of the month the standing order lands on. The very day the checking account
 * shows `Virement Livret A` leaving it, so the two screens corroborate one transfer
 * instead of each telling its own story about it.
 */
export const BALANCE_DAY = 24;
/** What that standing order puts on each livret every month. */
export const LIVRET_A_DEPOSIT = 200;
export const LDDS_DEPOSIT = 100;
/**
 * The rate January's interest is credited at. Illustrative like every other figure here:
 * the demonstration is not a rate tracker, and a livret that pays nothing at all would show
 * nothing of what the movement list does with interest.
 */
export const LIVRET_RATE = 0.03;
/**
 * The day of the month the year's spending leaves the livret. Any day of its own, so that
 * one withdrawal never lands on the day the standing order does: two figures typed for the
 * same account on the same day are one row in the database, and the second would be lost.
 *
 * @contract A parameter of the demo model, stated for the reader as much as for the code.
 */
export const WITHDRAWAL_DAY = 5;

/**
 * How often a reader writes down the balance of an account nobody prices for them, in
 * months, and how far back they have been doing it.
 *
 * Two cadences, because "what is it worth today" is not a question asked at the same rate
 * of every holding. A current account and a crowdlending wallet are looked at every month,
 * and they carry `BALANCE_YEARS` of readings for the same reason the two livrets do: that
 * is a movement list a reader can still read. A flat, a studio, an SCPI and the capital
 * still owed on a loan move on a quarter's timescale -- an estimate re-read every month
 * would be four readings of one number, and the movement list would carry three steps of
 * nothing between each pair that says something -- so those go back to the day the account
 * opened, which a quarterly cadence keeps in the same range of rows: forty-five readings
 * for a home owned eleven years, against thirty-seven for three years of a livret.
 *
 * Neither is a sampling rate of a curve, and that is what makes them safe. Each reading is
 * that account's own category on that day, the very figure the stored history holds, so the
 * account's Performance tab and the category above it are one curve read at two grains and
 * cannot drift apart. The livrets are the exception and pay for it: their run is a running
 * total, which is why it needs `BALANCE_ANCHOR_MONTHS` to bound the drift.
 */
export const STATED_EVERY_MONTHS = 1;
export const REVALUED_EVERY_MONTHS = 3;

// Invested contributions, which is what a saver actually decides. The lump sums
// are small because each one is taken out of the savings modelled below: an
// opening deposit larger than the savings of the time would make invested capital
// appear from nowhere on that month. The monthly instalments come out of income,
// not out of the savings stock, so they need no such counterpart, and neither do
// the occasional buys listed beside them, which are the same income saved up over
// a year rather than a draw on the stock.
/** @contract A parameter of the demo model, stated for the reader as much as for the code. */
export const PEA_LUMP = 5_000;
/**
 * What the standing order on the PEA moves today. The very figure the checking account
 * shows leaving on the 6th, so the two screens describe one transfer.
 */
export const PEA_MONTHLY = 250;
/** @contract A deliberate second name for PEA_AGE: the instalment count and the account's age
 * in months are the same number for a different reason, and the name says which. */
export const PEA_MONTHLY_COUNT = PEA_AGE; // a standing order since the PEA opened
/**
 * The three amounts that standing order has been set to, oldest step first: from what age
 * in months it applied, and what it moved from then on.
 *
 * A saver does not put the same amount aside for ten years, and a demonstration that says
 * they do has nothing to show on a page that reads by year: every bar came out the same
 * height, which is the one shape a real portfolio never has. This is the household's:
 * a small order to begin with, raised once the pay rise landed, brought back down when the
 * second child arrived. The figures are illustrative like every other one here, and the
 * order they are in is what the fees page reads: 150 euros is under the broker's minimum
 * ticket and the two others are over it, so one visitor meets both billing cases without
 * having to look at the coins.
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
 * A bonus, a tax refund, a current account that ended the year fuller than usual. This is
 * what makes one year differ from the next rather than the standing order, which by
 * definition does not, and each amount pays its own brokerage above the minimum ticket.
 *
 * It comes out of income, like the instalments and unlike the opening lump sums, so it
 * needs no counterpart in the savings curve below. All of them are older than the
 * operations the checking account carries, so no month of that ledger has to answer for
 * one.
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
 * index fund's `ETF_TER`, and a contract holding one deposit made seven years ago is too
 * small for that rate to say anything: the whole argument of the fees page is that a
 * point of ongoing charge on a real balance is a number nobody expects, and a balance of
 * six thousand euros makes it a coin. Fed as a French saver really feeds an
 * assurance-vie, it becomes the line that costs the most while being far from the
 * largest, which is the one thing that page has to be able to show.
 */
export const AV_TOP_UPS: [number, number][] = [
  [76, 1_200],
  [63, 1_800],
  [52, 1_000],
  [39, 2_200],
  [27, 1_500],
  [19, 2_000],
];
/** @contract A parameter of the demo model, stated for the reader as much as for the code. */
export const CTO_DEPOSIT = 5_800;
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
 * Only two of the five lines carry one, and that is the reading. A share and a coin have
 * no ongoing charge at all -- nobody takes an annual percentage for holding Air Liquide
 * or a bitcoin -- so they declare none rather than a zero, which is also what the fees
 * rule expects: a zero would drag the portfolio's average charge under what it really
 * pays. Without these two rates the fees screen had nothing to weigh, fell back to its
 * own default and told the visitor that no ongoing charge was entered, on the very page
 * that exists to show what a portfolio costs to hold.
 *
 * The index fund's is the real ongoing charge of the fund it is named after, iShares
 * Core MSCI World UCITS ETF (IE00B4L5Y983). The multi-support one is illustrative like
 * every other figure in this model: an order of magnitude for the prudent unit-linked
 * fund of a French life-insurance contract. The pair is what makes the screen worth
 * opening, and the demonstration's own figures say it better than any copy could: the
 * life insurance is worth well under half of the index fund and costs more than twice as
 * much every year, which is why `AV_TOP_UPS` exists -- a contract too small for its own
 * rate makes that reading a coin instead of a lesson.
 */
export const ETF_TER = 0.2;
export const FUND_TER = 1.6;

/**
 * The brokerage each dated order pays: a share of what it moves, never under a floor.
 *
 * A percentage with a minimum ticket is the shape every French broker, contract and
 * exchange really bills in, and the floor is what the demonstration would otherwise
 * miss: the coin buys move a few dozen euros each, so a rate alone would bill them in
 * cents and the visitor would never meet the case where the minimum is the whole bill.
 * Both figures are illustrative, like every other one in this model.
 *
 * It is stated per order and not as a total typed on the line, and that is the whole
 * point rather than a detail of shape. A line carrying dated orders is read off those
 * orders and the typed column is ignored, so 205 euros typed there would be shown on no
 * screen at all: the fees page opens on "0,00 EUR paid" while the database holds an
 * answer nobody can reach.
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
 * `changeKind` is the reader's own answer about that step and nothing derives it, which is
 * why the demonstration carries it already given wherever the schedule below knows what the
 * money did: a visitor meets a January of interest and a run of deposits rather than forty
 * rows all reading "balance change". The newest step is left unanswered on purpose -- see
 * `typedBalances` -- because that state is what the two words of the movement list are for.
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
   * ending on today's figure -- the one every other screen shows, so nothing moves.
   *
   * Every account whose value is a figure somebody states is in here, and that is the
   * point: one reading is a value and not a history, so an account carrying today's alone
   * had a Performance tab with nothing to draw and a movement list with nothing to list.
   * The two livrets keep a running total (`typedBalances`); the seven others are their own
   * category's curve read at the cadence that holding is really read at
   * (`statedBalances`).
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
 *
 * The steps are read oldest first and the last one the month has reached wins, so a month
 * older than the first step keeps the first amount: the loop that calls this never goes
 * back further than the account's opening, and a step list that did not cover a month
 * would otherwise silently buy nothing on it.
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

  // --- the days a livret's balance was typed on -----------------------------
  const cents = (v: number) => Math.round(v * 100) / 100;
  const today = dayDate(0);
  const monthDay = (age: number, dayOfMonth: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, dayOfMonth));

  /**
   * One livret's own past, as the days its balance was written down on.
   *
   * Derived from `savingsAt` and not beside it. That function is what the stored history
   * says the household's livrets held on any month, so a second idea of the same figures
   * would put two answers about one holding on two screens -- the drift this model already
   * closed once for property. Each livret holds its share of that curve, the run ends on
   * today's figure, which is the one every other screen shows, and it meets the curve again
   * on each anniversary of it.
   *
   * What the run says between those anchors is the schedule a saver actually decides, and
   * each date is a thing that happened rather than a sample of a line:
   *
   *  - the standing order of `BALANCE_DAY`, every month, the transfer the checking account
   *    already shows leaving on that day;
   *  - the year's interest, credited on the first of January, at `LIVRET_RATE` of what the
   *    livret held on the last day of December -- which is how a livret really pays, and
   *    the one figure on this list a reader has to be able to recognise;
   *  - every `BALANCE_ANCHOR_MONTHS`, what the household spent out of the livret. Its
   *    amount is the residual that brings the balance back onto the savings curve, so it is
   *    derived and never typed here: a household that puts aside every month and holds a
   *    little more each year has spent the difference, and this is the day it says so.
   *
   * The newest step keeps no answer. A reader who has just written today's figure down has
   * not yet said what moved it, and a demonstration where every step is already qualified
   * would show the two answers and never the question they answer.
   */
  const typedBalances = (amountNow: number, deposit: number): TypedBalance[] => {
    const share = amountNow / (LIVRET_A_NOW + LDDS_NOW);
    const onCurve = (age: number) => cents(share * savingsAt(age));
    const oldest = BALANCE_YEARS * 12;

    // Ordered by the day itself and never by the kind of event: a balance is a running
    // total, so a January interest and that month's transfer are two dates, and which one
    // comes first decides which figure the other is added to.
    const days: { date: Date; kind: 'interest' | 'deposit' | 'spent'; age: number }[] = [];
    for (let age = oldest; age >= 0; age--) {
      const first = monthDay(age, 1);
      if (first.getUTCMonth() === 0) days.push({ date: first, kind: 'interest', age });
      if (age % BALANCE_ANCHOR_MONTHS === 0 && age > 0) {
        days.push({ date: monthDay(age, WITHDRAWAL_DAY), kind: 'spent', age });
      }
      days.push({ date: monthDay(age, BALANCE_DAY), kind: 'deposit', age });
    }
    // Today closes the run, and a day the reader has not reached yet is not a day they
    // typed a figure on: the current month's transfer joins the list once its day comes.
    const window = days
      .filter((d) => d.date.getTime() < today.getTime())
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    window.push({ date: today, kind: 'spent', age: 0 });

    let balance = onCurve(oldest);
    const run: TypedBalance[] = window.map(({ date, kind, age }, i) => {
      // The oldest reading opens no step: there is nothing before it to have moved, so it
      // is the balance the reader first wrote down and nobody has said anything about it.
      if (i === 0) return { date, balance, changeKind: null };
      if (kind === 'interest') balance = cents(balance * (1 + LIVRET_RATE));
      else if (kind === 'deposit') balance = cents(balance + deposit);
      else balance = onCurve(age);
      const changeKind: BalanceChangeKind = kind === 'interest' ? 'earnings' : 'transfer';
      return { date, balance, changeKind };
    });
    run[run.length - 1]!.changeKind = null;
    return run;
  };

  /**
   * The days one account nobody prices was written down on, and what it was worth on each.
   *
   * The run every account valued by hand carries except the two livrets, which keep the
   * running total above. Here each reading is `value` on that very day -- the same function
   * the stored history is written with, so the account's own Performance tab and the
   * category above it are one curve read at two grains and can never drift apart. That is
   * why nothing is derived from a step here and why no step is qualified: `changeKind` is
   * the reader's answer about what moved the money, and a demonstration that answered it
   * for a house or a current account would be inventing the answer. Absent is the third
   * state and the honest one -- see `BALANCE_CHANGE_KINDS`.
   *
   * One reading is not a history, which is the state this whole run exists to leave: a
   * current account, an SCPI, two flats and two loans each carried today's figure alone, so
   * their Performance tab said "no history over this period" and their movement list said
   * there had never been a movement, on a portfolio sixteen years old. `every` and `oldest`
   * are the cadence and the depth that kind of holding is really read at; see
   * `STATED_EVERY_MONTHS` for which is which and why.
   *
   * Every reading falls on the first of a month, which is a day the stored history has a
   * point for, and is taken at the very age that point was written with -- an integer
   * number of months out where the history is monthly, and the fractional age the daily
   * window is sampled at inside it. Both grains of one function on one day, so the two
   * curves agree to the cent and not merely in shape.
   */
  const statedBalances = (
    value: (age: number) => number,
    { every, oldest }: { every: number; oldest: number },
  ): TypedBalance[] => {
    const run: TypedBalance[] = [];
    for (let age = Math.floor(oldest / every) * every; age >= 0; age -= every) {
      const date = monthDay(age, 1);
      if (date.getTime() >= today.getTime()) continue;
      const daysAgo = (today.getTime() - date.getTime()) / MS_PER_DAY;
      const balance = cents(value(date.getTime() >= dailyFrom ? daysAgo / DAYS_PER_MONTH : age));
      // An account worth nothing is an account that did not exist yet: the two ramps open
      // at zero on the month they start from, and nobody writes a nought down on the day
      // they open an SCPI. The run starts on the first reading there was something to read.
      if (balance === 0) continue;
      run.push({ date, balance, changeKind: null });
    }
    // Today closes the run on the figure every other screen shows, so no total moves.
    run.push({ date: today, balance: cents(value(0)), changeKind: null });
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
      livretA: typedBalances(LIVRET_A_NOW, LIVRET_A_DEPOSIT),
      ldds: typedBalances(LDDS_NOW, LDDS_DEPOSIT),
      checking: statedBalances(checkingAt, {
        every: STATED_EVERY_MONTHS,
        oldest: BALANCE_YEARS * 12,
      }),
      crowd: statedBalances(crowdAt, { every: STATED_EVERY_MONTHS, oldest: BALANCE_YEARS * 12 }),
      scpi: statedBalances(scpiAt, { every: REVALUED_EVERY_MONTHS, oldest: SCPI_AGE }),
      house: statedBalances(house.value, { every: REVALUED_EVERY_MONTHS, oldest: HOUSE_AGE }),
      studio: statedBalances(studio.value, { every: REVALUED_EVERY_MONTHS, oldest: STUDIO_AGE }),
      mortgage: statedBalances(house.remaining, {
        every: REVALUED_EVERY_MONTHS,
        oldest: HOUSE_AGE,
      }),
      studioLoan: statedBalances(studio.remaining, {
        every: REVALUED_EVERY_MONTHS,
        oldest: STUDIO_AGE,
      }),
    },
    peaCash: { date: dayDate(PEA_CASH_DAYS), amount: PEA_CASH_NOW },
  };
}
