/**
 * The one currency every stored figure of this build is expressed in.
 *
 * Nothing in Badlen converts money. There is no exchange-rate source, so a price
 * that arrives in dollars, pence or francs is stored with the currency it came in
 * and then read by nobody: every reader of `PriceHistory` filters on this constant,
 * because summing a dollar close into a euro total would be a wrong figure rather
 * than a missing one.
 *
 * The consequence is that a line quoted elsewhere is a line that never gets a value.
 * That is a limitation, not an accident, and the point of naming it here is that the
 * limitation has to be *said* on every surface that shows the hole it leaves.
 */
export const VALUATION_CURRENCY = 'EUR';

/** Whether a quote in this currency can be read by the valuation at all. */
export function isValuationCurrency(currency: string): boolean {
  return currency === VALUATION_CURRENCY;
}
