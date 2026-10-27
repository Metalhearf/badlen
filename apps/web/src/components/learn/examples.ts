import { DEFAULT_TAX_RATES, taxRateOnGains } from '@badlen/shared';

/**
 * The worked example of each lesson: a few sliders and what they produce. The formulas
 * live here once; `course.json` only words them, under `examples.<kind>.<key>`, and a
 * lesson names its kind. Every default reproduces the figure the lesson's text quotes.
 */
export type Unit = 'eur' | 'pct' | 'signedPct' | 'years' | 'times';

interface Input {
  key: string;
  unit: Unit;
  value: number;
  min: number;
  max: number;
  step: number;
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
};

/** Monthly savings at the equivalent monthly rate, the convention the simulators use. */
function saved(v: Values): number {
  const i = (1 + v.rate! / 100) ** (1 / 12) - 1;
  const months = v.years! * 12;
  return i === 0 ? v.monthly! * months : (v.monthly! * ((1 + i) ** months - 1)) / i;
}

const twoYears = (v: Values) => (1 + v.up! / 100) * (1 - v.down! / 100);
