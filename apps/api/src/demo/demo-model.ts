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
 *
 * A year and not four months, and the reason is the shape of the axis rather than the
 * size of the window. A performance chart plots its points as categories, evenly spaced
 * whatever date they carry, so where the grain changes the width of the drawing changes
 * with it: at 120 days, the default window ("1 an") gave its eight oldest months 8 of its
 * 129 points, which is 6 % of the chart for 67 % of the period, and the axis labelled the
 * year as starting in June. A reader looking at a year was looking at four months with a
 * compressed sliver in front of them.
 *
 * At 365 the default window is one grain from end to end and that distortion is gone from
 * it. It is reduced and not removed on the windows above: "Tout" still draws six percent
 * of its period on two thirds of its width. The way to remove it there would be a daily
 * point over sixteen years, 5 844 of them, and that is not what a demonstration is worth.
 * See `statedBalances` for the invariant that stops the middle answer, a weekly tier:
 * every balance somebody states has to fall on a day the stored history has a point for.
 */
export const DAILY_DAYS = 365;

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
/**
 * How often the current account's balance is written down inside the recent window, in
 * days, on top of the monthly reading every account valued by hand gets.
 *
 * A current account is the one holding whose value a monthly reading cannot describe: it
 * is filled on the first and drawn down every day (`checkingAt`), so twelve readings a
 * year are twelve readings of the one day of the month that looks like every other, and
 * the spline between them drew a slow wave with a yearly period. The same account read
 * off the stored history one click away, on the category page, drew the staircase of a
 * real statement: one holding, one window, two curves.
 *
 * Seven and not one. One would be the prettiest curve and the worst page: the dated
 * balances are listed in full under the chart, and a daily run over three years is 391
 * rows, a Détails tab 19 584 px tall. A week is the cadence somebody really looks their
 * current account up at, it keeps the weekday, and it draws the pay arriving and the
 * month being spent down -- measured, the account's own curve moves 14,9 % around its
 * trend against 6,5 % read monthly, on a list of 85 rows against 38.
 */
export const CHECKING_READ_EVERY_DAYS = 7;
/** What that standing order takes off the checking account for each livret every month. */
export const LIVRET_A_DEPOSIT = 200;
export const LDDS_DEPOSIT = 100;

/**
 * How long the LDDS has been fed, in months before the anchor date.
 *
 * Not a taste: a hundred euros a month for sixty months is the six thousand the account
 * holds today, so a run any deeper would have to open on a negative balance. Fifty-four is
 * that ceiling less what the rate below paid over the period, and `demo-model.test.ts`
 * holds the opening balance it implies to a plausible figure rather than to this number.
 *
 * The Livret A goes back to the first month the model draws and the LDDS does not, which
 * is what makes the pair say two different things: one is the buffer every lump sum comes
 * out of and nobody can say what a step of it was, the other is fed and left alone, so
 * every step of it is either the order arriving or a year of interest.
 */
export const LDDS_AGE = 54;

/**
 * What the two regulated passbooks have paid, and since when: the month a rate took effect
 * and the rate itself, in percent a year.
 *
 * One schedule for both, because the State sets the Livret A's rate and gives the LDDS the
 * same one. These are the rates really set over the period the demonstration draws, and
 * they are here rather than rounded off because a visitor who knows the product reads the
 * figure before anything else on the screen. The last entry runs until another is added,
 * so a demonstration re-anchored years from now keeps paying it.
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
 * The Livret A follows that rule and carries no running total of its standing order: it is
 * the household's buffer, every lump sum in this portfolio is funded out of it, and a run
 * that added an order month after month without taking those back out would miss the curve
 * it decomposes, a stack whose bands are more than one percent off says so in words
 * (`mismatchOf`, in the dashboard service). The LDDS is the other half of the answer: see
 * `LDDS_AGE`.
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

/**
 * The standard deviation of one day's move on each priced line, in percent of itself.
 *
 * A line drawn from a trend and its dated crises alone is a straight segment between two
 * of them, running the same way for weeks, which is the one shape a statement never has.
 * These are near what each kind of holding really shows over a year: a world tracker
 * around twelve percent, one company's share twice that, a coin several times more again.
 * The prudent fund is the quiet one on purpose, since moving less than the plan is what
 * the two products are sold on.
 */
export const DAILY_MOVE_PCT: Record<PriceKey, number> = {
  etf: 0.8,
  fund: 0.25,
  stock: 1.3,
  btc: 2.9,
  eth: 3.6,
};

/**
 * How fast a line is pulled back towards the trend the events above draw, per day.
 *
 * Without it a sixteen-year walk wanders wherever its steps take it and the crises stop
 * being visible under the noise. A departure is halved in about six weeks, and the walk
 * settles within about three daily steps of its trend.
 */
const TREND_PULL_PER_DAY = 1 / 60;

/**
 * The checking account's month, as shares of an ordinary balance.
 *
 * A current account is not a curve: it is filled once and drawn down every day. The pay
 * lands on the first, the two standing orders leave on `BALANCE_DAY`, and the days between
 * each take an ordinary amount out. The carry-over differs from month to month because
 * some months cost more, and without that spread every first of the month sits on one
 * curve and the monthly readings of the account draw no relief at all.
 */
const CHECKING_CARRY_OVER = 0.26;
const CHECKING_CARRY_SPREAD = 0.17;
const CHECKING_DAILY_SPEND = 0.012;
const CHECKING_ORDERS_SHARE = 0.12;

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

/**
 * One value in [0, 1) from an integer, and the whole source of chance in this model.
 *
 * Seeded by how many days back a point is and by which line is asked, never by a clock or
 * a counter: the same anchor date rebuilds the same portfolio, which is what lets a test
 * assert a figure and a rebuild leave yesterday where it was.
 *
 * Exported for the ledger, which needs the same property for the same reason: the amount
 * on a row of the movement list has to be the same amount tomorrow (`seedTransactions`).
 */
export const spread = (seed: number) => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
};

const WALK_DAYS = Math.ceil((MONTHS + 1) * DAYS_PER_MONTH);

/**
 * The factor one line's day-to-day movement puts on its trend, by age in months.
 *
 * Walked once from the oldest day forward, because every day depends on the one before: a
 * step is taken, then what has accumulated is pulled back towards the trend. The table is
 * divided through by its value on the anchor date, so the factor is exactly 1 today and no
 * figure any screen shows now moves: the whole variation lives in the past, which is the
 * only place it can live when today's holdings are what the model was given.
 *
 * It depends on the age of a day and not on the day itself, so one table serves every
 * anchor the demonstration is ever rebuilt on.
 */
const walkOf = (key: PriceKey, salt: number) => {
  // A step drawn flat and centred rather than from a bell: what a reader recognises is the
  // grain, and a bounded step keeps the sixteen-year walk inside its trend.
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

/**
 * `rates` is the one thing besides the anchor date this model takes rather than holds: the
 * interest the demonstration shows has to be the result of a schedule, and a test that can
 * hand it another schedule is what tells a computed figure from a written one.
 */
export function buildDemoModel(now: Date, rates: LivretRates = LIVRET_RATES): DemoModel {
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
    etf: (age) => lerp(40, 95, progress(age)) * mkt(age) * walk.etf(age),
    // A prudent multi-asset fund: dampened exposure to the same market.
    fund: (age) => lerp(110, 152, progress(age)) * (0.4 + 0.6 * mkt(age)) * walk.fund(age),
    stock: (age) => lerp(90, 175, progress(age)) * mkt(age) * walk.stock(age),
    btc: (age) => lerp(2500, 58000, progress(age)) * cyc(age) * walk.btc(age),
    eth: (age) => lerp(120, 2900, progress(age)) * cyc(age) * walk.eth(age),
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
  /**
   * What is left of the month's pay on a given day, as a share of an ordinary balance.
   *
   * Read off the calendar rather than off an age, because that is what a current account
   * answers to: the same `BALANCE_DAY` the two livrets are fed on, and a month running
   * from a first to a first. A day's spending is its own amount, so the slope between the
   * pay and the orders is a staircase and not a ramp. A smooth wave over the same months
   * has the balance rising for six weeks and falling for six more, which no reader has
   * ever seen their account do.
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
  // Anchored on the day the model is built, for the reason `walkOf` gives: today's balance
  // is a figure the rest of the demonstration shows, so it is the past that has to give.
  const checkingAnchor = checkingShape(now);
  const checkingAt = (age: number, date: Date) =>
    Math.max(300, lerp(900, CHECKING_NOW, progress(age)) * (checkingShape(date) / checkingAnchor));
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

  // --- the LDDS, whose curve comes out of the rate --------------------------
  /**
   * Every euro that ever landed on the LDDS, dated, and what put it there.
   *
   * The account is fed and never drawn on, so its balance is not a share of anything: it
   * is an opening figure, the standing order arriving on the first of each month and, on
   * every 31 December, the year's interest at the rate in force month by month. Change
   * `LIVRET_RATES` and the interest this returns changes with it, which is the whole point
   * of computing it rather than writing it down: nothing here can agree with a figure the
   * model does not produce.
   *
   * By the month rather than by the quinzaine, which is the one simplification: a deposit
   * really earns from the sixteenth of the month it lands in, and a demonstration that
   * modelled that would differ from this one by a few cents a year.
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
   * What the account was opened with, solved rather than chosen.
   *
   * Today's figure is the one every screen of the demonstration shows, so it is the past
   * that has to give: the balance the run ends on is affine in its opening one, two runs
   * pin that line, and the opening balance is where it crosses `LDDS_NOW`. A rate change
   * moves it, and `demo-model.test.ts` fails if it lands anywhere a real account could not.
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
   * What the Livret A held on a given month: the household's buffer, scaled to what the
   * account holds today.
   *
   * Every lump sum in this portfolio comes out of this one account, which is why no step
   * of it is qualified: nobody wrote down what the household did with the difference. The
   * savings of the category are this curve plus the LDDS's own, so the two bands add up to
   * the curve they decompose to the cent whatever the rate does to the other one.
   */
  const livretAAt = (age: number) => (LIVRET_A_NOW / (LIVRET_A_NOW + LDDS_NOW)) * savingsAt(age);

  /**
   * What put the money on the LDDS between two of its readings, or nothing when the two
   * disagree. The schedule is the only thing that knows, so a step it cannot name in one
   * word is left for the reader, which is the state every other run of this model is in.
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
   *
   * A run whose interest is capitalised is read on one day more, 31 December, because that
   * is the day a livret's interest lands: without it the step from one first of the month
   * to the next would be the standing order and the year's interest in one figure, and
   * neither of the two words a reader is offered would be true of it. The extra reading
   * costs the category nothing, because a band is the last reading on or before the day
   * and a stored point falls on a first of the month or on a day of the recent window,
   * where this run is read off the day like every other.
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
      // The extra reading carries the age of the month it closes, which is the age every
      // other reading of that month is taken at. It is read off the day and not off that
      // age by the only run that asks for it, so the two never disagree.
      if (capitalised && date.getUTCMonth() === 11)
        at(new Date(Date.UTC(date.getUTCFullYear(), 11, 31)), age);
    }
    // A run that is read every day over the recent window, on the very days the stored
    // history has points for. One account asks for it and the reason is in `checkingAt`:
    // a current account is filled on the first and drawn down every day, so a reading a
    // month apart is a reading of the one day of the month that looks like every other.
    // The month-first reading of such a day is already in the map, and keying on the day
    // is what stops it being written twice.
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
      // An account worth nothing is an account that did not exist yet: the two ramps open
      // at zero on the month they start from, and nobody writes a nought down on the day
      // they open an SCPI. The run starts on the first reading there was something to read.
      if (balance === 0) continue;
      const previous = run[run.length - 1];
      run.push({
        date,
        balance,
        changeKind: previous && kindOf ? kindOf(previous.date, date) : null,
      });
    }
    // Today closes the run on the figure every other screen shows, so no total moves. Its
    // own step stays unanswered whatever the schedule knows: that state is the one the two
    // words of the movement list exist for, and a demonstration that answered every row
    // would show the control and never the question.
    run.push({ date: today, balance: round2(value(0, today)), changeKind: null });
    return run;
  };

  /**
   * The savings of the day: the buffer and the LDDS, added rather than shared out.
   *
   * The category's curve is built from its two accounts and not the other way round, which
   * is what lets one of them be computed from a rate without the stack it belongs to
   * drifting off the curve it decomposes.
   */
  const savingsOn = (age: number, date: Date) => livretAAt(age) + lddsOn(date);

  const snapshots: SnapshotPoint[] = points.map(({ date, age }) => {
    // Property is carried at its gross value, with the outstanding loans on their
    // own `passif` line: exactly the shape a real user's snapshot is written in.
    // Carrying it net of its loan instead made the demonstration account the only
    // one whose category percentages were shares of net worth rather than of gross
    // assets, and that is how the allocation drift came to read 59.6 % of property
    // where the dashboard ring read 77.8 % for the same holding.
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
      // The Livret A goes back to the first month the model draws, and not to
      // `BALANCE_YEARS`: theirs is the one category of the demonstration made of two
      // accounts nobody prices, so it is drawn as a stack of them, and a band starting
      // three years ago drew thirteen years of nothing under a curve that climbed. The
      // LDDS opened later and its band says so, which the curve carries because it is
      // built from the two of them.
      livretA: statedBalances(livretAAt, {
        every: STATED_EVERY_MONTHS,
        oldest: MONTHS - 1,
      }),
      // The LDDS goes back to the month it was opened and no further, and it is read on
      // one day more a year: `LDDS_AGE` and `statedBalances` hold both reasons.
      ldds: statedBalances((_age, date) => lddsOn(date), {
        every: STATED_EVERY_MONTHS,
        oldest: LDDS_AGE,
        capitalised: true,
        kindOf: lddsStep,
      }),
      // The one account read every day over the recent window, and the only one whose
      // own page drew a curve its category did not. Its value is a share of the month
      // that is already known day by day (`checkingShape`), and a reading a month apart
      // sampled the first of the month and nothing else: thirteen points on "1 an",
      // joined by a spline into a slow wave with a yearly period, where the category
      // page above it -- the same account, the same window, read off the stored history
      // -- drew the staircase of a real statement. Measured on the demonstration: the
      // account's own curve moved 6,5 % around its trend and the category's 17,5 %.
      checking: statedBalances(checkingAt, {
        every: STATED_EVERY_MONTHS,
        oldest: BALANCE_YEARS * 12,
        everyDaysRecently: CHECKING_READ_EVERY_DAYS,
      }),
      crowd: statedBalances(crowdAt, { every: STATED_EVERY_MONTHS, oldest: BALANCE_YEARS * 12 }),
      scpi: statedBalances(scpiAt, { every: REVALUED_EVERY_MONTHS, oldest: SCPI_AGE }),
      house: statedBalances(house.value, { every: REVALUED_EVERY_MONTHS, oldest: HOUSE_AGE }),
      studio: statedBalances(studio.value, { every: REVALUED_EVERY_MONTHS, oldest: STUDIO_AGE }),
      // A loan is read monthly and the walls quarterly, though the two were bought on the
      // same day: what is still owed is a figure the lender restates every month, and the
      // amortization this model runs steps on that very cadence. Read quarterly, the two
      // bands of the passif page stood up to 2 294 EUR off their own curve on 23 of the 32
      // points of a month, two instalments of arrears, against a threshold of 1 562.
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
