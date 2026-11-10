import { Decimal } from 'decimal.js';

/**
 * The one currency every total is computed in. Nothing converts money, so a price in
 * another currency is stored but kept out of every figure. The export does not filter,
 * so a restore puts back every row (`valuation-currency.test.ts`).
 */
export const VALUATION_CURRENCY = 'EUR';

/** Whether a price survives `PriceHistory.price`, eight decimals: below, a 0 read as a quote. */
export function storablePrice(price: Decimal.Value): boolean {
  return new Decimal(price).toDecimalPlaces(8).gt(0);
}

/** Whether a quote in this currency can be read by the valuation at all. */
export function isValuationCurrency(currency: string): boolean {
  return currency === VALUATION_CURRENCY;
}
