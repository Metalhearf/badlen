import { DEFAULT_TAX_RATES, defaultTaxRates, loanInstalment, taxRateOnGains } from '@badlen/shared';

/**
 * The worked example of each lesson: a few sliders and what they produce. The formulas
 * live here once; `course.json` only words them, under `examples.<kind>.<key>`, and a
 * lesson names its kind. Every default reproduces the figure the lesson's text quotes.
 */
export type Unit = 'eur' | 'pct' | 'signedPct' | 'years' | 'times' | 'number';

interface Input {
  key: string;
  unit: Unit;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
}
type Values = Record<string, number>;
interface Output {
  key: string;
  unit: Unit;
  of: (v: Values) => number;
  decimals?: number;
}
interface ExampleDef {
  inputs: Input[];
  outputs: Output[];
}

/** The flat tax on investment income, from the rates the simulators use. */
export const FLAT_TAX_PCT = taxRateOnGains(DEFAULT_TAX_RATES, false);

const grow = (ratePct: number, years: number) => (1 + ratePct / 100) ** years;
const rate = (value: number, max = 12): Input => ({
  key: 'rate',
  unit: 'pct',
  value,
  min: 0,
  max,
  step: 0.5,
});
const years = (value: number, max = 50): Input => ({
  key: 'years',
  unit: 'years',
  value,
  min: 1,
  max,
  step: 1,
});
const pct = (key: string, value: number, min: number, max: number, step = 0.5): Input => ({
  key,
  unit: 'pct',
  value,
  min,
  max,
  step,
});
const net = 1 - FLAT_TAX_PCT / 100;
const input =
  (unit: Unit) =>
  (key: string, value: number, min: number, max: number, step = 1, decimals?: number): Input => ({
    key,
    unit,
    value,
    min,
    max,
    step,
    decimals,
  });
const eur = input('eur');
const num = input('number');
const spct = input('signedPct');
const swing = (ratePct: number, fxPct: number) =>
  ((1 + ratePct / 100) * (1 + fxPct / 100) - 1) * 100;

export const EXAMPLES: Record<string, ExampleDef> = {
  compound: {
    inputs: [
      { key: 'capital', unit: 'eur', value: 1000, min: 100, max: 50000, step: 100 },
      rate(7),
      years(30),
    ],
    outputs: [
      { key: 'final', unit: 'eur', of: (v) => v.capital! * grow(v.rate!, v.years!) },
      { key: 'multiple', unit: 'times', of: (v) => grow(v.rate!, v.years!) },
    ],
  },
  doubling: {
    inputs: [pct('rate', 6, 1, 15)],
    outputs: [
      { key: 'rule', unit: 'years', of: (v) => 72 / v.rate! },
      { key: 'exact', unit: 'years', of: (v) => Math.log(2) / Math.log(1 + v.rate! / 100) },
    ],
  },
  monthly: {
    inputs: [
      { key: 'monthly', unit: 'eur', value: 500, min: 50, max: 3000, step: 50 },
      rate(7),
      years(40),
    ],
    outputs: [
      { key: 'paid', unit: 'eur', of: (v) => v.monthly! * 12 * v.years! },
      { key: 'final', unit: 'eur', of: (v) => saved(v) },
      { key: 'gains', unit: 'pct', of: (v) => (1 - (v.monthly! * 12 * v.years!) / saved(v)) * 100 },
    ],
  },
  real: {
    inputs: [pct('nominal', 7, -2, 15), pct('inflation', 2, -1, 12)],
    outputs: [
      {
        key: 'real',
        unit: 'signedPct',
        decimals: 2,
        of: (v) => ((1 + v.nominal! / 100) / (1 + v.inflation! / 100) - 1) * 100,
      },
      { key: 'naive', unit: 'signedPct', decimals: 2, of: (v) => v.nominal! - v.inflation! },
    ],
  },
  erosion: {
    inputs: [pct('rate', 1.5, 0, 6, 0.25), pct('inflation', 2.5, 0, 8, 0.25), years(10, 40)],
    outputs: [
      {
        key: 'power',
        unit: 'signedPct',
        of: (v) => (grow(v.rate!, v.years!) / grow(v.inflation!, v.years!) - 1) * 100,
      },
    ],
  },
  opportunity: {
    inputs: [
      { key: 'amount', unit: 'eur', value: 20000, min: 1000, max: 100000, step: 1000 },
      pct('low', 2, 0, 10),
      pct('high', 6, 0, 12),
      years(20, 40),
    ],
    outputs: [
      { key: 'atLow', unit: 'eur', of: (v) => v.amount! * grow(v.low!, v.years!) },
      { key: 'atHigh', unit: 'eur', of: (v) => v.amount! * grow(v.high!, v.years!) },
      {
        key: 'gap',
        unit: 'eur',
        of: (v) => v.amount! * (grow(v.high!, v.years!) - grow(v.low!, v.years!)),
      },
    ],
  },
  fees: {
    inputs: [pct('rate', 7, 1, 12), pct('fee', 1, 0, 3, 0.1), years(30)],
    outputs: [
      {
        key: 'lost',
        unit: 'pct',
        of: (v) => (1 - ((1 + (v.rate! - v.fee!) / 100) / (1 + v.rate! / 100)) ** v.years!) * 100,
      },
    ],
  },
  flatTax: {
    inputs: [pct('gross', 3, 0, 10, 0.1)],
    outputs: [{ key: 'net', unit: 'pct', decimals: 2, of: (v) => v.gross! * net }],
  },
  deferral: {
    inputs: [rate(7), years(20, 40)],
    outputs: [
      { key: 'once', unit: 'times', of: (v) => 1 + (grow(v.rate!, v.years!) - 1) * net },
      { key: 'yearly', unit: 'times', of: (v) => grow(v.rate! * net, v.years!) },
    ],
  },
  realGrowth: {
    inputs: [pct('equities', 5, 0, 10), pct('bonds', 2, 0, 10), years(30)],
    outputs: [
      { key: 'equityMultiple', unit: 'times', of: (v) => grow(v.equities!, v.years!) },
      { key: 'bondMultiple', unit: 'times', of: (v) => grow(v.bonds!, v.years!) },
    ],
  },
  valuation: {
    inputs: [
      { key: 'income', unit: 'eur', value: 40, min: 0, max: 200, step: 5 },
      pct('yield', 4, 1, 10),
    ],
    outputs: [{ key: 'value', unit: 'eur', of: (v) => v.income! / (v.yield! / 100) }],
  },
  dividend: {
    inputs: [pct('yield', 5, 0, 10)],
    outputs: [
      { key: 'price', unit: 'eur', decimals: 2, of: (v) => 100 - v.yield! },
      { key: 'cash', unit: 'eur', decimals: 2, of: (v) => v.yield! * net },
      { key: 'total', unit: 'eur', decimals: 2, of: (v) => 100 - v.yield! * (1 - net) },
    ],
  },
  leverage: {
    inputs: [
      pct('deposit', 20, 5, 100, 5),
      { key: 'move', unit: 'signedPct', value: 10, min: -40, max: 40, step: 5 },
    ],
    outputs: [
      { key: 'multiplier', unit: 'times', of: (v) => 100 / v.deposit! },
      { key: 'equity', unit: 'signedPct', of: (v) => (v.move! * 100) / v.deposit! },
    ],
  },
  sequence: {
    inputs: [pct('up', 50, 0, 100, 5), pct('down', 50, 0, 90, 5)],
    outputs: [
      { key: 'average', unit: 'signedPct', of: (v) => (v.up! - v.down!) / 2 },
      { key: 'result', unit: 'signedPct', of: (v) => (twoYears(v) - 1) * 100 },
      { key: 'annual', unit: 'signedPct', of: (v) => (Math.sqrt(twoYears(v)) - 1) * 100 },
    ],
  },
  multiple: {
    inputs: [{ key: 'multiple', unit: 'times', value: 2, min: 1, max: 5, step: 0.1 }, years(4, 15)],
    outputs: [{ key: 'annual', unit: 'pct', of: (v) => (v.multiple! ** (1 / v.years!) - 1) * 100 }],
  },
  premium: {
    inputs: [pct('riskFree', 3, 0, 6), pct('premium', 4, 0, 8), years(20, 40)],
    outputs: [
      { key: 'safe', unit: 'times', of: (v) => grow(v.riskFree!, v.years!) },
      { key: 'risky', unit: 'times', of: (v) => grow(v.riskFree! + v.premium!, v.years!) },
    ],
  },
  recovery: {
    inputs: [pct('drop', 50, 5, 80, 5), pct('rate', 7, 1, 12)],
    outputs: [
      { key: 'needed', unit: 'pct', of: (v) => (100 / (100 - v.drop!) - 1) * 100 },
      {
        key: 'years',
        unit: 'years',
        of: (v) => Math.log(100 / (100 - v.drop!)) / Math.log(1 + v.rate! / 100),
      },
    ],
  },
  volatility: {
    inputs: [pct('vol', 18, 0, 80, 1), pct('mean', 5, -2, 15)],
    outputs: [
      { key: 'low', unit: 'signedPct', of: (v) => v.mean! - v.vol! },
      { key: 'high', unit: 'signedPct', of: (v) => v.mean! + v.vol! },
      // The tenth percentile of a normal law: an approximation, said as such in the text.
      { key: 'tail', unit: 'signedPct', of: (v) => v.mean! - 1.2816 * v.vol! },
    ],
  },
  lineLoss: {
    inputs: [num('lines', 20, 1, 100)],
    outputs: [{ key: 'loss', unit: 'pct', of: (v) => 100 / v.lines! }],
  },
  smoothing: {
    inputs: [pct('drop', 20, 5, 50, 5), num('quarters', 4, 1, 8)],
    outputs: [
      { key: 'listed', unit: 'signedPct', of: (v) => -v.drop! },
      { key: 'appraised', unit: 'signedPct', of: (v) => -v.drop! / v.quarters! },
    ],
  },
  allocation: {
    inputs: [pct('equities', 20, 0, 100, 10), years(30)],
    outputs: [
      { key: 'expected', unit: 'pct', of: (v) => blend(v.equities!) },
      { key: 'multiple', unit: 'times', of: (v) => grow(blend(v.equities!), v.years!) },
    ],
  },
  specific: {
    inputs: [num('lines', 1, 1, 100)],
    // A market at 16 % and a company risk of 30 %, the usual orders of magnitude.
    outputs: [{ key: 'vol', unit: 'pct', of: (v) => Math.sqrt(16 ** 2 + 30 ** 2 / v.lines!) }],
  },
  correlation: {
    inputs: [num('rho', 0.95, -1, 1, 0.05, 2)],
    outputs: [{ key: 'vol', unit: 'pct', of: (v) => 16 * Math.sqrt((1 + v.rho!) / 2) }],
  },
  currency: {
    inputs: [spct('rate', 7, -20, 20), spct('fx', -5, -20, 20)],
    outputs: [{ key: 'euro', unit: 'signedPct', decimals: 2, of: (v) => swing(v.rate!, v.fx!) }],
  },
  mix6040: {
    inputs: [
      spct('equities', -18, -50, 30),
      spct('bonds', -15, -20, 15),
      pct('share', 60, 0, 100, 10),
    ],
    outputs: [
      {
        key: 'portfolio',
        unit: 'signedPct',
        of: (v) => (v.share! * v.equities! + (100 - v.share!) * v.bonds!) / 100,
      },
    ],
  },
  worstCase: {
    inputs: [
      eur('amount', 100000, 10000, 1000000, 10000),
      pct('share', 60, 0, 100, 10),
      pct('drop', 50, 10, 80, 5),
    ],
    outputs: [
      { key: 'loss', unit: 'eur', of: (v) => (v.amount! * v.share! * v.drop!) / 1e4 },
      { key: 'left', unit: 'eur', of: (v) => v.amount! * (1 - (v.share! * v.drop!) / 1e4) },
    ],
  },
  horizon: {
    inputs: [years(10, 30), pct('vol', 18, 5, 40, 1)],
    // Seven per cent a year on average; the spread of the yearly average narrows with √n.
    outputs: [
      { key: 'low', unit: 'signedPct', of: (v) => 7 - v.vol! / Math.sqrt(v.years!) },
      { key: 'high', unit: 'signedPct', of: (v) => 7 + v.vol! / Math.sqrt(v.years!) },
    ],
  },
  lossInMonths: {
    inputs: [
      eur('amount', 60000, 5000, 500000, 5000),
      pct('drop', 40, 10, 60, 5),
      eur('spending', 2000, 500, 10000, 100),
    ],
    outputs: [
      { key: 'loss', unit: 'eur', of: (v) => (v.amount! * v.drop!) / 100 },
      {
        key: 'months',
        unit: 'number',
        decimals: 1,
        of: (v) => (v.amount! * v.drop!) / 100 / v.spending!,
      },
    ],
  },
  sequenceRisk: {
    inputs: [pct('drop', 25, 5, 50, 5), eur('withdrawal', 5000, 0, 20000, 500)],
    // From 100 000 €: one bad year and one good year of the same size, in both orders.
    outputs: [
      {
        key: 'badFirst',
        unit: 'eur',
        of: (v) =>
          ((1e5 - v.withdrawal!) * (1 - v.drop! / 100) - v.withdrawal!) * (1 + v.drop! / 100),
      },
      {
        key: 'badLast',
        unit: 'eur',
        of: (v) =>
          ((1e5 - v.withdrawal!) * (1 + v.drop! / 100) - v.withdrawal!) * (1 - v.drop! / 100),
      },
    ],
  },
  cap: {
    inputs: [
      eur('wealth', 100000, 10000, 1000000, 10000),
      pct('cap', 5, 1, 20, 1),
      eur('ticket', 10000, 1000, 100000, 1000),
    ],
    outputs: [
      { key: 'max', unit: 'eur', of: (v) => (v.wealth! * v.cap!) / 100 },
      { key: 'minWealth', unit: 'eur', of: (v) => (v.ticket! * 100) / v.cap! },
    ],
  },
  drift: {
    inputs: [
      pct('share', 5, 1, 30, 1),
      num('multiple', 3, 1, 10, 0.5, 1),
      spct('rest', 0, -30, 30, 5),
    ],
    outputs: [
      {
        key: 'weight',
        unit: 'pct',
        of: (v) => {
          const pocket = v.share! * v.multiple!;
          return (pocket / (pocket + (100 - v.share!) * (1 + v.rest! / 100))) * 100;
        },
      },
    ],
  },
  provision: {
    inputs: [eur('gain', 10000, 1000, 100000, 1000)],
    outputs: [
      { key: 'tax', unit: 'eur', of: (v) => v.gain! * (1 - net) },
      { key: 'kept', unit: 'eur', of: (v) => v.gain! * net },
    ],
  },
  target: {
    inputs: [eur('spending', 30000, 10000, 120000, 1000), pct('rate', 4, 2, 6, 0.25)],
    outputs: [
      { key: 'capital', unit: 'eur', of: (v) => (v.spending! * 100) / v.rate! },
      { key: 'multiple', unit: 'times', of: (v) => 100 / v.rate! },
    ],
  },
  gainShare: {
    inputs: [eur('amount', 1000, 100, 10000, 100), pct('share', 40, 0, 100, 5)],
    outputs: [
      { key: 'tax', unit: 'eur', of: (v) => (v.amount! * v.share! * (1 - net)) / 100 },
      { key: 'net', unit: 'eur', of: (v) => v.amount! - (v.amount! * v.share! * (1 - net)) / 100 },
    ],
  },
  spread: {
    inputs: [eur('last', 50, 1, 500, 1), pct('spread', 1, 0.1, 5, 0.1)],
    outputs: [
      { key: 'ask', unit: 'eur', decimals: 2, of: (v) => v.last! * (1 + v.spread! / 200) },
      { key: 'bid', unit: 'eur', decimals: 2, of: (v) => v.last! * (1 - v.spread! / 200) },
    ],
  },
  bookWalk: {
    inputs: [num('levels', 4, 1, 10), pct('step', 0.5, 0.1, 2, 0.1)],
    outputs: [
      {
        key: 'average',
        unit: 'signedPct',
        decimals: 2,
        of: (v) => (v.step! * (v.levels! - 1)) / 2,
      },
    ],
  },
  roundTrips: {
    inputs: [
      eur('amount', 10000, 1000, 100000, 1000),
      pct('spread', 0.2, 0.05, 2, 0.05),
      num('trips', 4, 1, 24),
    ],
    outputs: [{ key: 'yearly', unit: 'eur', of: (v) => (v.amount! * v.spread! * v.trips!) / 100 }],
  },
  liquidation: {
    inputs: [num('assets', 100, 0, 300, 10), num('debts', 80, 0, 300, 10)],
    outputs: [
      { key: 'shareholders', unit: 'number', of: (v) => Math.max(0, v.assets! - v.debts!) },
    ],
  },
  marketCap: {
    inputs: [eur('price', 50, 1, 1000), num('shares', 200, 10, 5000, 10)],
    outputs: [
      { key: 'cap', unit: 'number', decimals: 1, of: (v) => (v.price! * v.shares!) / 1000 },
    ],
  },
  exDate: {
    inputs: [eur('price', 84, 10, 200), eur('dividend', 2.4, 0, 10, 0.1, 2)],
    outputs: [{ key: 'open', unit: 'eur', decimals: 2, of: (v) => v.price! - v.dividend! }],
  },
  priceIndex: {
    inputs: [pct('yield', 2, 0, 6), years(10, 30)],
    outputs: [{ key: 'gap', unit: 'pct', of: (v) => (grow(v.yield!, v.years!) - 1) * 100 }],
  },
  capWeight: {
    inputs: [
      num('big', 3000, 100, 6000, 100),
      num('total', 60000, 10000, 120000, 1000),
      num('count', 1000, 10, 3000, 10),
    ],
    outputs: [
      { key: 'capW', unit: 'pct', of: (v) => (v.big! / v.total!) * 100 },
      { key: 'equalW', unit: 'pct', decimals: 2, of: (v) => 100 / v.count! },
    ],
  },
  decline: {
    inputs: [pct('weight', 2, 0.5, 10), pct('fall', 60, 0, 95, 5)],
    outputs: [
      {
        key: 'after',
        unit: 'pct',
        decimals: 2,
        of: (v) => {
          const left = v.weight! * (1 - v.fall! / 100);
          return (left / (left + 100 - v.weight!)) * 100;
        },
      },
    ],
  },
  bondYield: {
    inputs: [pct('coupon', 3, 0, 10, 0.25), pct('price', 95, 70, 130, 1), years(5, 30)],
    outputs: [
      { key: 'current', unit: 'pct', decimals: 2, of: (v) => (v.coupon! / v.price!) * 100 },
      {
        key: 'maturity',
        unit: 'pct',
        decimals: 2,
        of: (v) => yieldToMaturity(v.coupon!, v.price!, v.years!),
      },
    ],
  },
  duration: {
    inputs: [spct('rise', 1, -3, 3, 0.25, 2), years(7, 20)],
    outputs: [{ key: 'change', unit: 'signedPct', of: (v) => -v.rise! * v.years! }],
  },
  feesOnYield: {
    inputs: [pct('yield', 3, 0.5, 8, 0.25), pct('fees', 0.5, 0, 2, 0.05)],
    outputs: [
      { key: 'share', unit: 'pct', decimals: 0, of: (v) => (v.fees! / v.yield!) * 100 },
      { key: 'net', unit: 'pct', decimals: 2, of: (v) => v.yield! - v.fees! },
    ],
  },
  spreadDefault: {
    inputs: [
      pct('yield', 7, 0, 20, 0.25),
      pct('riskFree', 3, 0, 6, 0.25),
      pct('recovery', 40, 0, 90, 5),
    ],
    outputs: [
      {
        key: 'default',
        unit: 'pct',
        of: (v) => Math.max(0, v.yield! - v.riskFree!) / (1 - v.recovery! / 100),
      },
    ],
  },
  loanPayment: {
    inputs: [
      eur('principal', 200000, 50000, 800000, 10000),
      pct('rate', 3.5, 0, 8, 0.1),
      years(20, 30),
    ],
    outputs: [
      { key: 'monthly', unit: 'eur', of: (v) => payment(v) },
      { key: 'interest', unit: 'eur', of: (v) => payment(v) * 12 * v.years! - v.principal! },
    ],
  },
  curve: {
    inputs: [pct('short', 3, 0, 6, 0.1), pct('long', 2.5, 0, 6, 0.1), years(3, 10)],
    outputs: [
      {
        key: 'gap',
        unit: 'eur',
        of: (v) => 1e4 * (grow(v.long!, v.years!) - grow(v.short!, v.years!)),
      },
    ],
  },
  fortnight: {
    inputs: [num('day', 1, 1, 31), eur('amount', 5000, 100, 22950, 50), pct('rate', 2, 0, 5, 0.1)],
    outputs: [
      { key: 'days', unit: 'number', of: (v) => idleDays(v.day!) },
      {
        key: 'lost',
        unit: 'eur',
        decimals: 2,
        of: (v) => (v.amount! * v.rate! * idleDays(v.day!)) / 36000,
      },
    ],
  },
  fxCash: {
    inputs: [pct('rate', 4.5, 0, 8, 0.25), spct('fx', -5, -20, 20)],
    outputs: [{ key: 'euro', unit: 'signedPct', decimals: 2, of: (v) => swing(v.rate!, v.fx!) }],
  },
  euroFund: {
    inputs: [pct('rate', 2.5, 0, 6, 0.05)],
    outputs: [
      { key: 'net', unit: 'pct', decimals: 2, of: (v) => v.rate! * (1 - LIFE_SOCIAL_PCT / 100) },
    ],
  },
  guarantee: {
    inputs: [eur('deposits', 150000, 0, 500000, 5000), num('banks', 1, 1, 5)],
    outputs: [
      { key: 'covered', unit: 'eur', of: (v) => Math.min(v.deposits!, 1e5 * v.banks!) },
      { key: 'exposed', unit: 'eur', of: (v) => Math.max(0, v.deposits! - 1e5 * v.banks!) },
    ],
  },
};

/** Monthly savings at the equivalent monthly rate, the convention the simulators use. */
function saved(v: Values): number {
  const i = (1 + v.rate! / 100) ** (1 / 12) - 1;
  const months = v.years! * 12;
  return i === 0 ? v.monthly! * months : (v.monthly! * ((1 + i) ** months - 1)) / i;
}

const twoYears = (v: Values) => (1 + v.up! / 100) * (1 - v.down! / 100);

/** Shares at 7 % and bonds at 3 %, blended by the share in shares. */
const blend = (equitiesPct: number) => (equitiesPct * 7 + (100 - equitiesPct) * 3) / 100;

/** The social levies life insurance keeps on its interest. */
export const LIFE_SOCIAL_PCT = defaultTaxRates('av').socialPct;

const payment = (v: Values) =>
  loanInstalment({ principal: v.principal!, ratePct: v.rate!, termMonths: v.years! * 12 }).payment;

/** A deposit earns from the next 1st or 16th of the month. */
const idleDays = (day: number) => (day <= 15 ? 16 - day : 32 - day);

/** The rate that prices the bond at what was paid, found by bisection. */
function yieldToMaturity(couponPct: number, pricePct: number, years: number): number {
  const priceAt = (y: number) => {
    let p = 100 / (1 + y) ** years;
    for (let t = 1; t <= years; t += 1) p += couponPct / (1 + y) ** t;
    return p;
  };
  let lo = -0.5;
  let hi = 1;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (priceAt(mid) > pricePct) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 100;
}
