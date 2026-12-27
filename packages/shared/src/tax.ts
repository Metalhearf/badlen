import type { AccountType } from './domain.js';
import { round2 } from './money.js';

/**
 * The one place the French tax treatment of a gain is written down, because a finance law
 * is voted every December and copies of a rate drift once a year forever.
 *
 * Every number below is a default, not a rule: the ordinary case for `TAX_RATES_YEAR`,
 * overridable per account (`taxRatesFor`), because this application has no way to tell
 * whose case it is looking at.
 *
 * Deliberately NOT modelled, and each would need a whole subsystem to be right: the date
 * of each payment, which can put the gains of one contract under two regimes; the annual
 * allowance on a mature assurance-vie, which depends on the reader's household; the
 * 150 000 EUR of total premiums, counted across every contract the reader holds anywhere.
 * A reader in one of those cases corrects the rate on the account instead.
 *
 * The ceiling on payments into an envelope is `CONTRIBUTION_CAP_EUR` in `domain.ts`.
 *
 * The course cites these figures through `apps/web/src/lib/yearFigures.ts`; the two glossary
 * entries that spell them out are pinned against this table by
 * `apps/web/src/i18n/taxRates.test.ts`.
 */
export interface TaxRates {
  /**
   * Social levies on the gain, in percent. One figure and not two: passing a threshold
   * moves the income-tax share and never this one.
   */
  socialPct: number;
  /** Income tax on the gain, in percent, while the envelope is under its threshold. */
  incomePct: number;
  /**
   * Income tax on the gain, in percent, once that threshold is behind. Zero on a PEA;
   * 7.5 % and not zero on an assurance-vie past eight years. Equal to `incomePct` on an
   * envelope with no threshold, where "matured" never happens.
   */
  maturedIncomePct: number;
}

/** The year the rates below are those of, so a reader can tell how old the default is. */
export const TAX_RATES_YEAR = 2026;

/**
 * The envelopes with a regime of their own. Everything else is taxed the day it is opened
 * exactly as it is ten years later, at the flat rate `DEFAULT_TAX_RATES` carries.
 */
const TAX_RATES_BY_TYPE: Partial<Record<AccountType, TaxRates>> = {
  // The plan's gains leave income tax behind at five years and keep the social levies.
  pea: { socialPct: 18.6, incomePct: 12.8, maturedIncomePct: 0 },
  // Life insurance keeps its own social rate, and past eight years its income tax falls
  // to 7.5 % above the annual allowance, never to zero.
  av: { socialPct: 17.2, incomePct: 12.8, maturedIncomePct: 7.5 },
};

/**
 * The flat rate on a gain nothing else applies to: the prélèvement forfaitaire unique.
 *
 * `maturedIncomePct` repeats `incomePct` rather than dropping to zero, because an
 * envelope here has no threshold and a zero would hand a compte-titres a tax break it
 * does not have.
 */
export const DEFAULT_TAX_RATES: TaxRates = {
  socialPct: 18.6,
  incomePct: 12.8,
  maturedIncomePct: 12.8,
};

/** The rates this type of envelope is taxed at by default. See the table above. */
export function defaultTaxRates(type: string): TaxRates {
  return Object.hasOwn(TAX_RATES_BY_TYPE, type)
    ? TAX_RATES_BY_TYPE[type as AccountType]!
    : DEFAULT_TAX_RATES;
}

/**
 * How long an envelope has to be held before its income-tax share changes. Anything
 * absent has no threshold, and `taxRateOnGains` then answers the same figure whichever
 * way it is asked.
 *
 * Not overridable per account, unlike the rates: the law's own count is the same for
 * every reader.
 */
const TAX_MATURITY_YEARS: Partial<Record<AccountType, number>> = { pea: 5, av: 8 };

/** Years to this envelope's threshold, or null where it carries none. */
export function taxMaturityYears(type: string): number | null {
  return Object.hasOwn(TAX_MATURITY_YEARS, type) ? TAX_MATURITY_YEARS[type as AccountType]! : null;
}

/** The day this envelope opened on `openedAt` reaches its threshold, or null where it has none. */
export function taxMaturityDate(type: string, openedAt: Date): Date | null {
  const years = taxMaturityYears(type);
  if (years === null) return null;
  const mature = new Date(openedAt);
  mature.setUTCFullYear(mature.getUTCFullYear() + years);
  return mature;
}

/**
 * What a reader stated about one account, against the defaults above. Three independent
 * fields, each null until the reader corrects that one. Decimal strings, the shape the
 * route, the browser row and the export all carry them in; anything unreadable falls back
 * to the default rather than to a NaN that would reach a screen as an amount.
 *
 * Named for the columns they come out of rather than for the fields of `TaxRates`, so an
 * account row IS a `StatedTaxRates` and every caller passes it whole.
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

/** The rates that actually apply to one account: this type's defaults, with whatever the
 * reader corrected put over them. Both ends call it. */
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
 * Rounded to the hundredth, and not cosmetically: 18.6 + 12.8 is 31.400000000000002 in
 * binary floating point, so a simulator seeded with it shows `31,4 %` and projects with
 * something else.
 */
export function taxRateOnGains(rates: TaxRates, matured: boolean): number {
  const income = matured ? rates.maturedIncomePct : rates.incomePct;
  return round2(rates.socialPct + income);
}
