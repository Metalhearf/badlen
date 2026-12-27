import { describe, it, expect } from 'vitest';
import {
  DEFAULT_TAX_RATES,
  defaultTaxRates,
  taxMaturityDate,
  taxMaturityYears,
  taxRateOnGains,
  taxRatesFor,
} from './tax.js';
import { ACCOUNT_TYPES } from './domain.js';

/**
 * The barème, held to one table.
 *
 * What is pinned here is not the law. It is that every reader of these figures gets the
 * same answer, and that a type nobody wrote into the table falls through to the flat rate
 * rather than to a regime of its own.
 */
describe('the tax treatment of an envelope', () => {
  it('gives a PEA its own social rate and no income tax past the threshold', () => {
    expect(defaultTaxRates('pea')).toEqual({
      socialPct: 18.6,
      incomePct: 12.8,
      maturedIncomePct: 0,
    });
  });

  it('leaves a mature assurance-vie owing income tax, at the reduced rate', () => {
    // Seven and a half above the annual allowance, which is what the course shipped in
    // this same product teaches. A matured rate of zero would say the levies are all that
    // is left, and on a contract past eight years that is wrong by 7,5 % of the gain.
    expect(defaultTaxRates('av')).toEqual({
      socialPct: 17.2,
      incomePct: 12.8,
      maturedIncomePct: 7.5,
    });
    expect(taxRateOnGains(defaultTaxRates('av'), true)).toBe(24.7);
  });

  it('taxes every other declared type at the flat rate, the day it is opened and ten years later', () => {
    // Named against ACCOUNT_TYPES rather than spot-checked: a type added to the list must
    // acquire no regime of its own until somebody writes it into the table, and it must
    // never fall through to a matured rate of zero, which would hand a compte-titres a
    // tax break it does not have.
    for (const type of ACCOUNT_TYPES) {
      if (type === 'pea' || type === 'av') continue;
      expect(defaultTaxRates(type)).toBe(DEFAULT_TAX_RATES);
      expect(taxRateOnGains(defaultTaxRates(type), false)).toBe(
        taxRateOnGains(defaultTaxRates(type), true),
      );
    }
    expect(defaultTaxRates('not_a_type')).toBe(DEFAULT_TAX_RATES);
  });

  it('carries a threshold for exactly two types', () => {
    expect(ACCOUNT_TYPES.filter((it) => taxMaturityYears(it) !== null)).toEqual(['pea', 'av']);
    expect(taxMaturityYears('pea')).toBe(5);
    expect(taxMaturityYears('av')).toBe(8);
    expect(taxMaturityYears('not_a_type')).toBe(null);
  });

  /**
   * The rate a screen multiplies a gain by. Rounded to the hundredth on purpose: 18.6 plus
   * 12.8 is 31.400000000000002 in binary floating point, and the wealth simulator seeds a
   * field with this figure, a field that would then show "31,4 %" over a projection run
   * at a number that is not 31.4.
   */
  it('adds the two shares without leaving a float behind', () => {
    expect(taxRateOnGains(defaultTaxRates('pea'), false)).toBe(31.4);
    expect(taxRateOnGains(defaultTaxRates('pea'), true)).toBe(18.6);
    expect(taxRateOnGains(defaultTaxRates('av'), false)).toBe(30);
    expect(taxRateOnGains(DEFAULT_TAX_RATES, false)).toBe(31.4);
  });
});

/**
 * The defaults are a default and not a rule: three nullable columns on the account replace
 * them, one at a time, because the facts that decide which case a reader is in, the day
 * each premium was paid, their household, the total paid across every contract they hold
 * anywhere, are facts this application does not have and is not going to model.
 */
describe('what a reader corrected on one account', () => {
  it('leaves the defaults exactly where they were when nothing is stated', () => {
    // The claim the whole change rests on: an account nobody has touched is estimated with
    // the shipped table, whether the reader's row predates these columns or not.
    expect(taxRatesFor('pea')).toEqual(defaultTaxRates('pea'));
    expect(taxRatesFor('pea', null)).toEqual(defaultTaxRates('pea'));
    expect(taxRatesFor('pea', {})).toEqual(defaultTaxRates('pea'));
    expect(
      taxRatesFor('av', { taxSocialPct: null, taxIncomePct: null, taxMaturedIncomePct: null }),
    ).toEqual(defaultTaxRates('av'));
  });

  it('replaces one rate without disturbing the other two', () => {
    expect(taxRatesFor('av', { taxMaturedIncomePct: '0' })).toEqual({
      socialPct: 17.2,
      incomePct: 12.8,
      maturedIncomePct: 0,
    });
  });

  it('reads a zero as a zero, never as "not stated"', () => {
    // The reader whose annual allowance covers their whole gain: their answer is zero, and
    // a fallback that treated it as absent would quietly put the default back over it.
    expect(taxRatesFor('av', { taxSocialPct: '0' }).socialPct).toBe(0);
  });

  it('falls back rather than letting an unreadable value reach a screen', () => {
    // The columns are nullable decimals and the route holds them to a percentage, so this
    // is the file's belt-and-braces: an empty string or a word arriving from an edited
    // export becomes the default, never a NaN that would be drawn as an amount.
    expect(taxRatesFor('pea', { taxSocialPct: '' }).socialPct).toBe(18.6);
    expect(taxRatesFor('pea', { taxSocialPct: 'douze' }).socialPct).toBe(18.6);
  });

  it('takes a decimal string the way the API sends one', () => {
    expect(taxRatesFor('cto', { taxSocialPct: '15.5', taxIncomePct: '30' })).toEqual({
      socialPct: 15.5,
      incomePct: 30,
      maturedIncomePct: 12.8,
    });
  });
});

/**
 * The shared table against an account card running its own constants, which `before`
 * below reproduces: 12.8 % of income tax, 17.2 % of social levies on an assurance-vie and
 * 18.6 % elsewhere, thresholds at five and eight years.
 *
 * Every type is walked in every state its threshold allows, on a latent gain of
 * 10 000 EUR, and the estimates are compared to the cent. One figure is expected to move,
 * the mature assurance-vie: 17,2 % becomes 24,7 %, so the estimate goes from 1 720,00 EUR
 * to 2 470,00 EUR. The test is here to catch any second one.
 */
describe('the defaults against the figures the product showed before them', () => {
  const GAIN = 10_000;
  const cents = (n: number) => Math.round(n * 100) / 100;

  /** The card's own arithmetic, constants and all, before the shared table. */
  function before(type: string, matured: boolean) {
    const IR = 0.128;
    const social = type === 'av' ? 0.172 : 0.186;
    const years = ({ pea: 5, av: 8 } as Record<string, number>)[type] ?? null;
    return {
      taxNow: cents(GAIN * (matured ? social : social + IR)),
      taxMatured: cents(GAIN * (years === null ? social + IR : social)),
    };
  }

  /** The same card today, on an account that has stated no rate of its own. */
  function after(type: string, matured: boolean) {
    const rates = taxRatesFor(type);
    const years = taxMaturityYears(type);
    const beforePct = taxRateOnGains(rates, false);
    const afterPct = years === null ? beforePct : taxRateOnGains(rates, true);
    return {
      taxNow: cents((GAIN * (matured ? afterPct : beforePct)) / 100),
      taxMatured: cents((GAIN * afterPct) / 100),
    };
  }

  it('moves the mature assurance-vie by 750 EUR per 10 000 of gain, and nothing else', () => {
    const moved: string[] = [];
    for (const type of ACCOUNT_TYPES) {
      const states = taxMaturityYears(type) === null ? [false] : [false, true];
      for (const matured of states) {
        const was = before(type, matured);
        const is = after(type, matured);
        for (const figure of ['taxNow', 'taxMatured'] as const) {
          if (was[figure] !== is[figure]) {
            moved.push(
              `${type}/${matured ? 'matured' : 'young'}/${figure}: ${was[figure]} -> ${is[figure]}`,
            );
          }
        }
      }
    }

    expect(moved).toEqual([
      // The card's second figure on a contract still short of eight years: what selling
      // after the threshold would cost.
      'av/young/taxMatured: 1720 -> 2470',
      // And the first figure on a contract already past it, which is the same rate applied
      // to today. Its second figure moves with it, the two being one arithmetic there.
      'av/matured/taxNow: 1720 -> 2470',
      'av/matured/taxMatured: 1720 -> 2470',
    ]);
    expect(2470 - 1720).toBe(750);
  });
});

describe('taxMaturityDate', () => {
  const opened = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('counts whole years from the opening day, in UTC', () => {
    expect(taxMaturityDate('pea', opened('2021-03-15'))).toEqual(opened('2026-03-15'));
    expect(taxMaturityDate('av', opened('2021-03-15'))).toEqual(opened('2029-03-15'));
    expect(taxMaturityDate('cto', opened('2021-03-15'))).toBeNull();
  });

  // The fifth year from 29 February 2024 expires at the end of 28 February 2029.
  it('reaches the threshold of a leap-day opening on 1 March', () => {
    expect(taxMaturityDate('pea', opened('2024-02-29'))).toEqual(opened('2029-03-01'));
    expect(taxMaturityDate('av', opened('2024-02-29'))).toEqual(opened('2032-02-29'));
  });
});

// Security audit of 26 December 2026, low finding: a restored account type named after an
// inherited property (`constructor`) read as a table entry and gave an Invalid Date.
describe('a type that names an inherited property', () => {
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    '%s is an unknown type: flat rates, no threshold',
    (type) => {
      expect(defaultTaxRates(type)).toEqual(DEFAULT_TAX_RATES);
      expect(taxMaturityYears(type)).toBeNull();
      expect(taxMaturityDate(type, new Date('2020-01-01T00:00:00Z'))).toBeNull();
    },
  );
});
