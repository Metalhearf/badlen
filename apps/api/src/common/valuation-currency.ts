/**
 * The one currency every total of this build is computed in. Not the one currency
 * every stored row carries.
 *
 * Nothing in Badlen converts money. There is no exchange-rate source, so a price that
 * arrives in dollars, pence or francs is stored in `PriceHistory` with the currency it
 * came in, and `Asset.currency` is rewritten to match it, because the quote is the only
 * place that truth is known.
 *
 * What such a row is kept out of is every figure, and that is what this constant is for:
 * summing a dollar close into a euro total would be a wrong figure rather than a missing
 * one. Eight statements read the table. Six name this constant in their own `where` (the
 * positions page and the per-line history, the dashboard's newest-price groupBy, the
 * snapshot walk, the quote read-back, GET /v1/prices), and a seventh,
 * `ValuationService.latestPriceMap`, narrows on an `OR` list of triples that the groupBy
 * three lines above it built with the constant, so a foreign row is out before it runs.
 *
 * The eighth does not filter, and it is why "stored and then read by nobody" would be the
 * wrong thing to believe: `DataIoService.exportPrices` takes every row of the assets a
 * reader reaches, whatever its currency, and writes that currency onto each point of the
 * file. A restore puts the points back with the currency they left with, unvalidated. So
 * a GBp row is invisible to every total and still survives a backup roundtrip, which is
 * what a backup owes rather than an oversight. `valuation-currency.test.ts` holds that
 * split statement by statement, and `data-io.service.test.ts` holds the roundtrip.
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
