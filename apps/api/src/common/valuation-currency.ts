/**
 * The one currency every total of this build is computed in. Not the one currency every
 * stored row carries.
 *
 * Nothing in Badlen converts money, so a price arriving in another currency is stored in
 * `PriceHistory` with the currency it came in and kept out of every figure: summing a
 * dollar close into a euro total would be a wrong figure rather than a missing one. Every
 * statement that values narrows on this constant, directly or through a groupBy that did.
 *
 * The export does not filter, and that is deliberate: it carries every row with its own
 * currency so a restore puts back what left. `valuation-currency.test.ts` holds that
 * split statement by statement.
 *
 * The consequence is that a line quoted elsewhere never gets a value. That is a
 * limitation, and it has to be said on every surface that shows the hole it leaves.
 */
export const VALUATION_CURRENCY = 'EUR';

/** Whether a quote in this currency can be read by the valuation at all. */
export function isValuationCurrency(currency: string): boolean {
  return currency === VALUATION_CURRENCY;
}
