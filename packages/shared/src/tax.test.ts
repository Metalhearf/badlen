import { describe, it, expect } from 'vitest';
import {
  DEFAULT_TAX_RATES,
  defaultTaxRates,
  taxMaturityYears,
  taxRateOnGains,
  taxRatesFor,
} from './tax.js';
import { ACCOUNT_TYPES } from './domain.js';

/**
 * The barème, now that there is one of it.
 *
 * These figures lived in thirteen places on 5 September 2026 -- eight of them executable --
 * and two of them already contradicted each other about a mature assurance-vie. What is
 * pinned here is not the law: it is that one table answers for every reader of it, that an
 * account nobody has touched is estimated exactly as it was before this table existed, and
 * that the one figure which does move is the one that was wrong.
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
    // The correction this table carries. The account screen applied 17,2 % alone and said
    // in as many words that "seuls les prélèvements sociaux restent", while the course
    // shipped in the same product taught 7,5 % above the annual allowance. Seven and a
    // half, not zero: on 10 000 EUR of latent gain the estimate moves from 1 720,00 EUR to
    // 2 470,00 EUR, and that is the only figure in the product this table moves.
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
    // never fall through to a matured rate of zero -- which would hand a compte-titres a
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
   * field with this figure -- a field that would then show "31,4 %" over a projection run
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
 * them, one at a time, because the facts that decide which case a reader is in -- the day
 * each premium was paid, their household, the total paid across every contract they hold
 * anywhere -- are facts this application does not have and is not going to model.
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
 * The proof that centralising the barème changed exactly one figure in the product.
 *
 * `before` below is the arithmetic the account screen ran until 6 September 2026, copied
 * from `FiscalEstimate.tsx` at commit 127c1d5a with its own constants -- 12.8 % of income
 * tax, 17.2 % of social levies on an assurance-vie and 18.6 % everywhere else, five and
 * eight years of threshold. `after` is what the shared table now produces for an account
 * nobody has touched. Every type is walked, in every state its threshold allows, and the
 * two are compared to the cent on a latent gain of 10 000 EUR, which is what the card
 * rounds to.
 *
 * One difference is expected and it is named: **a mature assurance-vie**. The old code
 * kept the social levies alone past eight years and said so in as many words, where the
 * law -- and the course shipped in this same product -- puts income tax at 7.5 % above the
 * annual allowance rather than at nothing. 17,2 % becomes 24,7 %, so on 10 000 EUR of
 * latent gain the estimate moves from 1 720,00 EUR to 2 470,00 EUR: **750,00 EUR more**,
 * on both the "si vente aujourd'hui" figure of a contract past its threshold and the "à
 * maturité" figure of one still short of it. Nothing else in the table moves at all.
 */
describe('the defaults against the figures the product showed before them', () => {
  const GAIN = 10_000;
  const cents = (n: number) => Math.round(n * 100) / 100;

  /** The card's arithmetic as it stood at 127c1d5a, constants and all. */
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
