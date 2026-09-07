import type { AccountType } from './domain.js';

/**
 * The one place the French tax treatment of a gain is written down.
 *
 * It was written in thirteen: two components and a service computed with their own
 * copies of the rates, a simulator seeded its fields with a third set, and five blocks of
 * prose in two languages spelled them out beside all of that. Two of the thirteen already
 * disagreed about the same contract -- the account screen taxed a mature assurance-vie at
 * the social levies alone while the course shipped in the same product taught that income
 * tax falls to a reduced rate rather than to nothing -- and a finance law is voted every
 * December, so the drift was going to widen once a year forever.
 *
 * What is here is a **default**, not a rule. Every number below is the ordinary case as
 * it stands for the year named by `TAX_RATES_YEAR`, and every one of them is overridable
 * per account (`taxRatesFor`), because the ordinary case is not everybody's case and this
 * application has no way to tell whose it is.
 *
 * What is deliberately NOT modelled, and must not creep in here:
 *
 * - **the date of each payment.** The 2017 reform turns on 27 September 2017 and on the
 *   day each premium was paid, not on the day the contract was opened, so the gains of
 *   one contract can fall under two regimes at once;
 * - **the annual allowance** on a mature assurance-vie (4 600 EUR alone, 9 200 EUR for a
 *   couple): it depends on the reader's household, which is a fact about a person and a
 *   year, and nothing in this build carries it;
 * - **the 150 000 EUR of total premiums** that moves the reduced rate from 7.5 % to
 *   12.8 %: it is counted across every contract the reader holds anywhere, and this
 *   database knows only the ones typed into it.
 *
 * Each of those would need a whole subsystem to be right and would be wrong in a more
 * elaborate way if guessed. A reader whose situation is one of them corrects the rate
 * instead, on the account it applies to, and the card says which rates it applied.
 *
 * The ceiling on payments into an envelope is not here: it is not a rate and it belongs
 * to the envelope rather than to the gain. See `CONTRIBUTION_CAP_EUR` in `domain.ts`.
 *
 * One place in the product still spells these figures out instead of reading them, and it
 * does so on purpose: the teaching material, `course.json` and `learn.json` in the web
 * locales. Those chapters explain what a rate *is* and how it came to be what it is --
 * "porté à 31,4 % depuis 2026" is a sentence about history, not a calculation -- and a
 * paragraph stitched out of interpolated numbers would stop being prose. Anything that
 * computes, or that a reader might act on, reads the table above.
 *
 * That residue is not the whole of it, and the line runs inside those files rather than
 * around them: a paragraph that teaches is left alone, a bare restatement of the figures
 * is held. The two glossary entries that recite these four numbers with no history around
 * them -- "PFU / flat tax" and "Prélèvements sociaux", in both languages -- are pinned
 * against this table by `apps/web/src/i18n/taxRates.test.ts`, so moving a rate here
 * without moving them reddens a test. The chapter bodies stay an accepted residue.
 */
export interface TaxRates {
  /**
   * Social levies on the gain, in percent. Due on the whole gain whatever the age of the
   * envelope, which is why there is one of them and not two: passing a threshold moves
   * the income-tax share and never this one.
   */
  socialPct: number;
  /** Income tax on the gain, in percent, while the envelope is under its threshold. */
  incomePct: number;
  /**
   * Income tax on the gain, in percent, once that threshold is behind.
   *
   * Zero on a PEA, whose gains stop bearing income tax altogether at five years. Not zero
   * on an assurance-vie, and that is the correction this table carries: past eight years
   * the rate falls to 7.5 % above the annual allowance rather than to nothing. Equal to
   * `incomePct` on an envelope with no threshold at all, where "matured" never happens
   * and the two figures have to be the same number.
   */
  maturedIncomePct: number;
}

/**
 * The year the rates below are those of, so a reader and a maintainer can both tell how
 * old the default is. A finance law voted in December for January is the ordinary event
 * that moves it, and moving it is one edit in this file.
 */
export const TAX_RATES_YEAR = 2026;

/**
 * The envelopes whose treatment differs from the ordinary one, and how.
 *
 * Two entries, because two types have a regime of their own. Everything else -- a
 * compte-titres, a crypto wallet -- is taxed the day it is opened exactly as it is ten
 * years later, at the flat rate `DEFAULT_TAX_RATES` carries.
 */
const TAX_RATES_BY_TYPE: Partial<Record<AccountType, TaxRates>> = {
  // The plan's gains leave income tax behind at five years and keep the social levies,
  // which rose to 18.6 % with the rest of the capital income.
  pea: { socialPct: 18.6, incomePct: 12.8, maturedIncomePct: 0 },
  // Life insurance keeps its own social rate of 17.2 %, and past eight years its income
  // tax falls to 7.5 % above the annual allowance -- to 7.5 %, never to zero.
  av: { socialPct: 17.2, incomePct: 12.8, maturedIncomePct: 7.5 },
};

/**
 * The flat rate on a gain nothing else applies to: the prélèvement forfaitaire unique,
 * 12.8 % of income tax over 18.6 % of social levies.
 *
 * `maturedIncomePct` repeats `incomePct` rather than dropping to zero: an envelope in
 * this table has no threshold, so there is no "after" for a lower rate to apply to, and a
 * zero here would quietly hand a compte-titres a tax break it does not have.
 */
export const DEFAULT_TAX_RATES: TaxRates = {
  socialPct: 18.6,
  incomePct: 12.8,
  maturedIncomePct: 12.8,
};

/** The rates this type of envelope is taxed at by default. See the table above. */
export function defaultTaxRates(type: string): TaxRates {
  return TAX_RATES_BY_TYPE[type as AccountType] ?? DEFAULT_TAX_RATES;
}

/**
 * How long an envelope has to be held before its income-tax share changes, by type.
 *
 * A threshold and not a rate, but it belongs beside them: the two are read together
 * everywhere, and a finance law that moved one without the other would still be one edit
 * in one file. Anything absent has no threshold at all, and for it `taxRateOnGains`
 * answers the same figure whichever way it is asked.
 *
 * Not overridable per account, unlike the rates: five and eight years are the law's own
 * count from the opening of the contract, they are the same for every reader, and a
 * screen that let them be edited would be offering to make the date of maturity wrong.
 */
const TAX_MATURITY_YEARS: Partial<Record<AccountType, number>> = { pea: 5, av: 8 };

/** Years to this envelope's threshold, or null where it carries none. */
export function taxMaturityYears(type: string): number | null {
  return TAX_MATURITY_YEARS[type as AccountType] ?? null;
}

/**
 * What a reader stated about one account, against the defaults above.
 *
 * Three independent fields, each null or absent until the reader corrects that one: a
 * household under the annual allowance sets the matured income rate to zero and leaves
 * the other two alone. Decimal strings, which is the one shape they travel in -- the
 * route, the browser row and the export all carry them as strings -- and anything
 * unreadable falls back to the default rather than to a NaN that would reach a screen as
 * an amount.
 *
 * Named for the columns they come out of rather than for the fields of `TaxRates`, so an
 * account row -- the Prisma row, the payload the accounts route sends, the row the browser
 * holds -- IS a `StatedTaxRates` and every caller passes it whole. Two shapes a caller had
 * to map between would be one more place to drop a rate silently.
 */
export interface StatedTaxRates {
  taxSocialPct?: string | null;
  taxIncomePct?: string | null;
  taxMaturedIncomePct?: string | null;
}

/** One stated rate, or the default when nothing usable was stated. */
function stated(value: string | null | undefined, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const rate = Number(value);
  return Number.isFinite(rate) ? rate : fallback;
}

/**
 * The rates that actually apply to one account: this type's defaults, with whatever the
 * reader corrected on this account put over them.
 *
 * The one function both ends call, so the figure a screen shows and the figure a sentence
 * quotes cannot part company.
 */
export function taxRatesFor(type: string, overrides?: StatedTaxRates | null): TaxRates {
  const base = defaultTaxRates(type);
  if (!overrides) return base;
  return {
    socialPct: stated(overrides.taxSocialPct, base.socialPct),
    incomePct: stated(overrides.taxIncomePct, base.incomePct),
    maturedIncomePct: stated(overrides.taxMaturedIncomePct, base.maturedIncomePct),
  };
}

/**
 * The whole rate borne by a gain, in percent: the social levies plus the income-tax share
 * that applies at this stage of the envelope's life.
 *
 * Rounded to the hundredth, and that is not cosmetic: 18.6 + 12.8 is 31.400000000000002
 * in binary floating point, and a simulator seeded with that figure would show `31,4 %`
 * in its field and put a number that is not 31.4 into every projection under it.
 */
export function taxRateOnGains(rates: TaxRates, matured: boolean): number {
  const income = matured ? rates.maturedIncomePct : rates.incomePct;
  return Math.round((rates.socialPct + income) * 100) / 100;
}
