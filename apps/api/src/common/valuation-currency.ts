/**
 * The one currency every total is computed in. Nothing converts money, so a price in
 * another currency is stored but kept out of every figure. The export does not filter,
 * so a restore puts back every row (`valuation-currency.test.ts`).
 */
export const VALUATION_CURRENCY = 'EUR';

/** Whether a quote in this currency can be read by the valuation at all. */
export function isValuationCurrency(currency: string): boolean {
  return currency === VALUATION_CURRENCY;
}
