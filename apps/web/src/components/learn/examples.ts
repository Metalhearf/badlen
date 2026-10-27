import {
  DEFAULT_TAX_RATES,
  defaultTaxRates,
  loanFromInstalment,
  loanInstalment,
  taxRateOnGains,
} from '@badlen/shared';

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
  survivorship: {
    inputs: [pct('beaten', 80, 0, 100, 5), pct('closed', 30, 0, 60, 5)],
    // The funds that closed are taken among the beaten ones, as they usually are.
    outputs: [
      {
        key: 'survivors',
        unit: 'pct',
        of: (v) => (Math.max(0, v.beaten! - v.closed!) / (100 - v.closed!)) * 100,
      },
      { key: 'all', unit: 'pct', of: (v) => v.beaten! },
    ],
  },
  cashDrag: {
    inputs: [spct('market', -20, -40, 40, 5), pct('cash', 10, 0, 30, 1), pct('rate', 3, 0, 5)],
    outputs: [
      { key: 'fund', unit: 'signedPct', of: (v) => cashMix(v) },
      { key: 'gap', unit: 'signedPct', of: (v) => cashMix(v) - v.market! },
    ],
  },
  indexFall: {
    inputs: [spct('market', -30, -50, 30, 5), pct('fees', 0.2, 0, 2, 0.05)],
    outputs: [{ key: 'fund', unit: 'signedPct', decimals: 2, of: (v) => v.market! - v.fees! }],
  },
  minFee: {
    inputs: [
      eur('amount', 100, 50, 2000, 50),
      eur('minimum', 2, 0, 10, 0.5, 2),
      pct('rate', 0.1, 0, 1, 0.05),
    ],
    outputs: [
      {
        key: 'cost',
        unit: 'pct',
        decimals: 2,
        of: (v) => (Math.max(v.minimum!, (v.amount! * v.rate!) / 100) / v.amount!) * 100,
      },
    ],
  },
  kidCost: {
    inputs: [
      pct('ongoing', 0.2, 0, 3, 0.05),
      pct('trading', 0.1, 0, 1, 0.05),
      pct('performance', 0, 0, 2, 0.05),
    ],
    outputs: [
      {
        key: 'total',
        unit: 'pct',
        decimals: 2,
        of: (v) => v.ongoing! + v.trading! + v.performance!,
      },
    ],
  },
  swapReturn: {
    inputs: [spct('basket', 3, -20, 20), spct('index', 10, -20, 30), pct('cost', 0.15, 0, 1, 0.05)],
    outputs: [{ key: 'fund', unit: 'signedPct', decimals: 2, of: (v) => v.index! - v.cost! }],
  },
  trackingDiff: {
    inputs: [
      spct('index', 8, -20, 30),
      pct('fees', 0.2, 0, 1, 0.05),
      pct('costs', 0.05, 0, 0.5, 0.05),
      pct('lending', 0.05, 0, 0.5, 0.05),
    ],
    outputs: [
      { key: 'fund', unit: 'signedPct', decimals: 2, of: (v) => v.index! + tracking(v) },
      { key: 'gap', unit: 'signedPct', decimals: 2, of: (v) => tracking(v) },
    ],
  },
  distTax: {
    inputs: [pct('dividend', 2, 0, 6), years(20, 40)],
    // Seven per cent in all, the dividend share of it taxed every year when paid out.
    outputs: [
      { key: 'acc', unit: 'times', of: (v) => grow(7, v.years!) },
      { key: 'dist', unit: 'times', of: (v) => grow(7 - v.dividend! * (1 - net), v.years!) },
    ],
  },
  twoFees: {
    inputs: [pct('low', 0.7, 0, 3, 0.1), pct('high', 2.7, 0, 4, 0.1), years(20, 40)],
    outputs: [
      { key: 'lowFinal', unit: 'times', of: (v) => grow(7 - v.low!, v.years!) },
      { key: 'highFinal', unit: 'times', of: (v) => grow(7 - v.high!, v.years!) },
      {
        key: 'lost',
        unit: 'pct',
        of: (v) => (1 - grow(7 - v.high!, v.years!) / grow(7 - v.low!, v.years!)) * 100,
      },
    ],
  },
  retrocession: {
    inputs: [
      eur('assets', 100000, 10000, 500000, 10000),
      pct('fees', 2, 0, 3, 0.1),
      pct('share', 50, 0, 80, 5),
    ],
    outputs: [
      { key: 'paid', unit: 'eur', of: (v) => (v.assets! * v.fees!) / 100 },
      { key: 'distributor', unit: 'eur', of: (v) => (v.assets! * v.fees! * v.share!) / 1e4 },
    ],
  },
  barrier: {
    inputs: [spct('index', -45, -80, 30, 5), pct('barrier', 40, 10, 60, 5)],
    outputs: [
      {
        key: 'returned',
        unit: 'pct',
        of: (v) => (v.index! >= -v.barrier! ? 100 : 100 + v.index!),
      },
    ],
  },
  feeVsTax: {
    inputs: [pct('gap', 2, 0, 3, 0.1), years(20, 40)],
    // A lean fund at 0.2 % in a securities account against a dearer one in a PEA past five
    // years, seven per cent before fees, exit tax paid on the gain.
    outputs: [
      { key: 'sober', unit: 'times', of: (v) => 1 + (grow(6.8, v.years!) - 1) * net },
      {
        key: 'loaded',
        unit: 'times',
        of: (v) => 1 + (grow(6.8 - v.gap!, v.years!) - 1) * (1 - PEA_MATURED_PCT / 100),
      },
    ],
  },
  ctoTax: {
    inputs: [eur('sale', 10000, 1000, 100000, 1000), eur('basis', 7000, 0, 100000, 1000)],
    outputs: [
      { key: 'gain', unit: 'eur', of: (v) => Math.max(0, v.sale! - v.basis!) },
      { key: 'tax', unit: 'eur', of: (v) => Math.max(0, v.sale! - v.basis!) * (1 - net) },
    ],
  },
  peaExit: {
    inputs: [eur('gain', 20000, 1000, 100000, 1000), years(6, 15)],
    outputs: [
      { key: 'rate', unit: 'pct', of: (v) => peaRate(v.years!) },
      { key: 'tax', unit: 'eur', of: (v) => (v.gain! * peaRate(v.years!)) / 100 },
    ],
  },
  avWithdrawal: {
    inputs: [
      eur('amount', 20000, 1000, 100000, 1000),
      pct('gainShare', 30, 0, 100, 5),
      eur('allowance', 4600, 0, 9200, 4600),
    ],
    outputs: [
      { key: 'gain', unit: 'eur', of: (v) => (v.amount! * v.gainShare!) / 100 },
      {
        key: 'income',
        unit: 'eur',
        of: (v) =>
          (Math.max(0, (v.amount! * v.gainShare!) / 100 - v.allowance!) * LIFE.maturedIncomePct) /
          100,
      },
      { key: 'social', unit: 'eur', of: (v) => (v.amount! * v.gainShare! * LIFE.socialPct) / 1e4 },
    ],
  },
  perGain: {
    inputs: [
      eur('deposit', 5000, 500, 30000, 500),
      pct('now', 30, 0, 45, 1),
      pct('later', 11, 0, 45, 1),
    ],
    outputs: [
      { key: 'saved', unit: 'eur', of: (v) => (v.deposit! * v.now!) / 100 },
      { key: 'paid', unit: 'eur', of: (v) => (v.deposit! * v.later!) / 100 },
      { key: 'net', unit: 'eur', of: (v) => (v.deposit! * (v.now! - v.later!)) / 100 },
    ],
  },
  matching: {
    inputs: [
      eur('payment', 1000, 0, 5000, 100),
      pct('rate', 300, 0, 300, 50),
      eur('cap', 3800, 1000, 5000, 100),
    ],
    outputs: [
      { key: 'matching', unit: 'eur', of: (v) => Math.min((v.payment! * v.rate!) / 100, v.cap!) },
    ],
  },
  clock: {
    inputs: [
      { key: 'until', unit: 'years', value: 5, min: 0, max: 15, step: 1 },
      { key: 'threshold', unit: 'years', value: 5, min: 5, max: 8, step: 3 },
    ],
    outputs: [
      { key: 'now', unit: 'years', of: (v) => Math.max(0, v.threshold! - v.until!) },
      { key: 'later', unit: 'years', of: (v) => v.threshold! },
    ],
  },
  oldContract: {
    inputs: [eur('assets', 50000, 5000, 500000, 5000), pct('gap', 1, 0, 3, 0.1), years(10, 30)],
    // Four per cent a year after the lower fees.
    outputs: [
      {
        key: 'cost',
        unit: 'eur',
        of: (v) => v.assets! * (grow(4, v.years!) - grow(4 - v.gap!, v.years!)),
      },
    ],
  },
  downPayment: {
    inputs: [
      eur('amount', 30000, 5000, 100000, 1000),
      pct('share', 100, 0, 100, 10),
      pct('drop', 20, 5, 50, 5),
    ],
    outputs: [
      { key: 'loss', unit: 'eur', of: (v) => (v.amount! * v.share! * v.drop!) / 1e4 },
      { key: 'left', unit: 'eur', of: (v) => v.amount! * (1 - (v.share! * v.drop!) / 1e4) },
    ],
  },
  ownerCosts: {
    inputs: [
      eur('price', 300000, 50000, 1000000, 10000),
      eur('tax', 1500, 0, 5000, 100),
      eur('charges', 1200, 0, 6000, 100),
      pct('upkeep', 1, 0, 3, 0.25),
    ],
    outputs: [
      { key: 'yearly', unit: 'eur', of: (v) => ownership(v) },
      { key: 'share', unit: 'pct', of: (v) => (ownership(v) / v.price!) * 100 },
    ],
  },
  entryCosts: {
    inputs: [
      eur('price', 250000, 50000, 1000000, 10000),
      pct('notary', 8, 2, 9),
      pct('agency', 4, 0, 8),
    ],
    outputs: [
      { key: 'costs', unit: 'eur', of: (v) => (v.price! * (v.notary! + v.agency!)) / 100 },
      { key: 'total', unit: 'eur', of: (v) => v.price! * (1 + (v.notary! + v.agency!) / 100) },
    ],
  },
  rentVsBuy: {
    inputs: [
      eur('rent', 1000, 300, 3000, 50),
      eur('payment', 1100, 300, 4000, 50),
      eur('extra', 250, 0, 1000, 10),
    ],
    outputs: [
      { key: 'loaded', unit: 'eur', of: (v) => v.payment! + v.extra! },
      { key: 'gap', unit: 'eur', of: (v) => v.payment! + v.extra! - v.rent! },
    ],
  },
  borrowCapacity: {
    inputs: [eur('income', 4000, 1000, 15000, 100), pct('rate', 3.5, 0, 7, 0.1), years(25, 25)],
    // The 35 % ceiling, insurance left out of this example.
    outputs: [
      { key: 'payment', unit: 'eur', of: (v) => v.income! * 0.35 },
      {
        key: 'capital',
        unit: 'eur',
        of: (v) => loanFromInstalment(v.income! * 0.35, v.rate!, v.years! * 12),
      },
    ],
  },
  prepayPenalty: {
    inputs: [eur('remaining', 150000, 10000, 500000, 10000), pct('rate', 3.5, 0, 7, 0.1)],
    outputs: [
      { key: 'threePct', unit: 'eur', of: (v) => v.remaining! * 0.03 },
      { key: 'sixMonths', unit: 'eur', of: (v) => (v.remaining! * v.rate!) / 200 },
      {
        key: 'penalty',
        unit: 'eur',
        of: (v) => Math.min(v.remaining! * 0.03, (v.remaining! * v.rate!) / 200),
      },
    ],
  },
  marginCall: {
    inputs: [
      eur('portfolio', 100000, 10000, 500000, 10000),
      eur('loan', 50000, 0, 300000, 5000),
      pct('ratio', 70, 30, 90, 5),
      pct('fall', 30, 0, 60, 5),
    ],
    outputs: [
      { key: 'used', unit: 'pct', of: (v) => (v.loan! / pledged(v)) * 100 },
      { key: 'call', unit: 'eur', of: (v) => Math.max(0, v.loan! - (pledged(v) * v.ratio!) / 100) },
    ],
  },
  rentalYield: {
    inputs: [
      eur('price', 150000, 30000, 600000, 5000),
      eur('costs', 20000, 0, 60000, 1000),
      eur('rent', 750, 200, 3000, 10),
      eur('charges', 1500, 0, 6000, 100),
    ],
    outputs: [
      { key: 'onPrice', unit: 'pct', of: (v) => (v.rent! * 1200) / v.price! },
      { key: 'onCost', unit: 'pct', of: (v) => (v.rent! * 1200) / (v.price! + v.costs!) },
      {
        key: 'net',
        unit: 'pct',
        of: (v) => ((v.rent! * 12 - v.charges!) * 100) / (v.price! + v.costs!),
      },
    ],
  },
  cashflow: {
    inputs: [
      eur('rent', 750, 200, 3000, 10),
      num('vacancy', 1, 0, 3, 0.5, 1),
      eur('payment', 650, 0, 3000, 10),
      eur('charges', 125, 0, 600, 5),
    ],
    outputs: [
      {
        key: 'monthly',
        unit: 'eur',
        of: (v) => (v.rent! * (12 - v.vacancy!)) / 12 - v.payment! - v.charges!,
      },
    ],
  },
  vacancy: {
    inputs: [num('months', 1, 0, 6, 0.5, 1), eur('rent', 750, 200, 3000, 10)],
    outputs: [
      { key: 'share', unit: 'pct', of: (v) => (v.months! / 12) * 100 },
      { key: 'lost', unit: 'eur', of: (v) => v.rent! * v.months! },
    ],
  },
  escrow: {
    inputs: [eur('price', 250000, 50000, 1000000, 10000), pct('share', 5, 5, 10, 1)],
    outputs: [{ key: 'amount', unit: 'eur', of: (v) => (v.price! * v.share!) / 100 }],
  },
  depositCap: {
    inputs: [eur('rent', 800, 200, 3000, 10)],
    outputs: [
      { key: 'bare', unit: 'eur', of: (v) => v.rent! },
      { key: 'furnished', unit: 'eur', of: (v) => v.rent! * 2 },
    ],
  },
  effortRate: {
    inputs: [eur('income', 2400, 1000, 8000, 100), eur('rent', 800, 200, 3000, 10)],
    outputs: [{ key: 'ratio', unit: 'pct', of: (v) => (v.rent! / v.income!) * 100 }],
  },
  rentControl: {
    inputs: [eur('reference', 25, 10, 40, 0.5, 1), num('surface', 30, 10, 120)],
    outputs: [
      { key: 'floor', unit: 'eur', of: (v) => v.reference! * v.surface! * 0.7 },
      { key: 'base', unit: 'eur', of: (v) => v.reference! * v.surface! },
      { key: 'ceiling', unit: 'eur', of: (v) => v.reference! * v.surface! * 1.2 },
    ],
  },
  microRegimes: {
    inputs: [eur('rents', 12000, 1000, 15000, 500), pct('marginal', 30, 0, 45, 1)],
    outputs: [
      {
        key: 'furnished',
        unit: 'eur',
        of: (v) => (v.rents! * 0.5 * (v.marginal! + DEFAULT_TAX_RATES.socialPct)) / 100,
      },
      {
        key: 'unfurnished',
        unit: 'eur',
        of: (v) => (v.rents! * 0.7 * (v.marginal! + LAND_SOCIAL_PCT)) / 100,
      },
    ],
  },
  depreciation: {
    inputs: [eur('price', 200000, 50000, 1000000, 10000), pct('land', 15, 0, 40, 1), years(30, 50)],
    outputs: [
      { key: 'yearly', unit: 'eur', of: (v) => (v.price! * (1 - v.land! / 100)) / v.years! },
    ],
  },
  lmpTest: {
    inputs: [eur('receipts', 25000, 0, 80000, 1000), eur('other', 30000, 0, 100000, 1000)],
    outputs: [
      { key: 'aboveThreshold', unit: 'eur', of: (v) => v.receipts! - 23000 },
      { key: 'aboveOther', unit: 'eur', of: (v) => v.receipts! - v.other! },
    ],
  },
  sciIs: {
    inputs: [eur('profit', 60000, 0, 200000, 1000)],
    outputs: [
      { key: 'tax', unit: 'eur', of: (v) => corporateTax(v.profit!) },
      {
        key: 'rate',
        unit: 'pct',
        of: (v) => (v.profit! ? (corporateTax(v.profit!) / v.profit!) * 100 : 0),
      },
    ],
  },
  scpiEntry: {
    inputs: [eur('price', 250, 100, 1000, 5), pct('fee', 10, 0, 12), pct('yield', 4.5, 2, 7, 0.1)],
    outputs: [
      { key: 'withdrawal', unit: 'eur', of: (v) => v.price! * (1 - v.fee! / 100) },
      { key: 'years', unit: 'years', of: (v) => v.fee! / v.yield! },
    ],
  },
  queue: {
    inputs: [pct('waiting', 3, 0, 10), pct('subscriptions', 0.25, 0.05, 2, 0.05)],
    outputs: [
      { key: 'months', unit: 'number', decimals: 1, of: (v) => v.waiting! / v.subscriptions! },
    ],
  },
  bareOwnership: {
    inputs: [pct('discount', 30, 5, 45, 1), years(10, 20)],
    outputs: [
      { key: 'paid', unit: 'eur', of: (v) => 1e5 * (1 - v.discount! / 100) },
      {
        key: 'yearly',
        unit: 'pct',
        of: (v) => ((1 / (1 - v.discount! / 100)) ** (1 / v.years!) - 1) * 100,
      },
    ],
  },
  insurerShare: {
    inputs: [pct('yield', 4.5, 2, 7, 0.1), pct('share', 85, 50, 100, 1)],
    outputs: [
      { key: 'received', unit: 'pct', decimals: 2, of: (v) => (v.yield! * v.share!) / 100 },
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

const cashMix = (v: Values) => ((100 - v.cash!) * v.market! + v.cash! * v.rate!) / 100;
const tracking = (v: Values) => v.lending! - v.fees! - v.costs!;

/** Life insurance past eight years: its social levies and its 7.5 % income tax share. */
const LIFE = defaultTaxRates('av');
/** What a PEA past five years pays on its gains, and before five years. */
const PEA_MATURED_PCT = taxRateOnGains(defaultTaxRates('pea'), true);
const peaRate = (heldYears: number) => taxRateOnGains(defaultTaxRates('pea'), heldYears >= 5);
/** Social levies on property income, kept at 17.2 % in 2026 when investment income rose. */
const LAND_SOCIAL_PCT = 17.2;

const ownership = (v: Values) => v.tax! + v.charges! + (v.price! * v.upkeep!) / 100;
const pledged = (v: Values) => v.portfolio! * (1 - v.fall! / 100);
/** 15 % up to 42 500 €, 25 % beyond, the reduced rate's conditions assumed met. */
const corporateTax = (profit: number) =>
  0.15 * Math.min(profit, 42500) + 0.25 * Math.max(0, profit - 42500);
