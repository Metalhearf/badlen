import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { lotAccumulator, lotBooks, lotKey, lotSeries, type LotRow } from './lot-quantity';

/**
 * A line's quantity, by the two walks that compute it, over lots that do not add up.
 *
 * Two functions answer one question. `lotBooks` walks the lots once and stops at the end,
 * which is what the valuation reads, so the net worth, an account's value and the
 * positions page. `lotAccumulator` walks the same lots as the days advance and answers on
 * each date, which is what the rebuilt history and a line's own curve read. On a healthy
 * purchase history the two give one figure.
 *
 * On a history that does not add up they can part: `lotBooks` caps a sale at what is
 * held, and an accumulator keeping the exact signed sum and flooring only its answer
 * leaves a line worth units on one screen and nothing on its own curve, the same day, for
 * the same lots.
 *
 * Such a history is no invention: a restore does not check that a file's lots add up, and
 * one order entered twice is enough. The cases below are the three shapes that break,
 * each computed by hand beside the equality of the two walks, so the test also says which
 * figure is right and not only that the two agree.
 */

const ACCOUNT = 'compte-1';
const ASSET = 'titre-1';

/** One lot, dated on the given day, in the order it is handed in. */
function lot(iso: string, side: 'buy' | 'sell', quantity: string, amount: string): LotRow {
  return {
    accountId: ACCOUNT,
    assetId: ASSET,
    date: new Date(`${iso}T00:00:00.000Z`),
    side,
    quantity,
    amount,
  };
}

/** What the day-by-day walk answers once every lot has been passed. */
function heldAtTheEnd(lots: LotRow[]): Decimal {
  const series = lotSeries(lots).get(lotKey(ACCOUNT, ASSET)) ?? [];
  return lotAccumulator(series)(Number.MAX_SAFE_INTEGER);
}

/** What the valuation's walk answers on the same lots. */
function heldByTheBook(lots: LotRow[]): Decimal {
  return lotBooks(lots).get(lotKey(ACCOUNT, ASSET))?.quantity ?? new Decimal(0);
}

describe('The two walks of a quantity answer the same', () => {
  it('on a history that adds up, buys and sales mixed', () => {
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-03-05', 'buy', '6', '720'),
      lot('2024-07-01', 'sell', '4', '520'),
      lot('2025-02-14', 'buy', '3', '390'),
    ];
    expect(heldAtTheEnd(lots).toString()).toBe('15');
    expect(heldByTheBook(lots).toString()).toBe('15');
  });

  it('when a sale exceeds what is held, and a buy follows', () => {
    // Ten units held, fifteen sold: ten are sold and the line is empty. The five too many
    // never existed, so the buy of five that follows leaves five.
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-06-01', 'sell', '15', '1650'),
      lot('2024-09-01', 'buy', '5', '600'),
    ];
    expect(heldByTheBook(lots).toString()).toBe('5');
    expect(heldAtTheEnd(lots).toString()).toBe('5');
  });

  it('when a sale arrives before the first buy', () => {
    // Nothing to sell: the sale counts for nothing, and the buy that follows counts whole.
    const lots = [lot('2024-02-01', 'sell', '5', '550'), lot('2024-05-01', 'buy', '10', '1000')];
    expect(heldByTheBook(lots).toString()).toBe('10');
    expect(heldAtTheEnd(lots).toString()).toBe('10');
  });

  it('when the line is emptied twice in a row', () => {
    const lots = [
      lot('2024-01-10', 'buy', '8', '800'),
      lot('2024-02-10', 'sell', '20', '2000'),
      lot('2024-03-10', 'sell', '3', '300'),
      lot('2024-04-10', 'buy', '2', '260'),
    ];
    expect(heldByTheBook(lots).toString()).toBe('2');
    expect(heldAtTheEnd(lots).toString()).toBe('2');
  });

  it('and a line really sold out stays at zero on both sides', () => {
    const lots = [lot('2024-01-10', 'buy', '7', '700'), lot('2024-08-10', 'sell', '7', '840')];
    expect(heldByTheBook(lots).toString()).toBe('0');
    expect(heldAtTheEnd(lots).toString()).toBe('0');
  });

  it('day by day, the curve never goes under zero nor above the book', () => {
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-06-01', 'sell', '15', '1650'),
      lot('2024-09-01', 'buy', '5', '600'),
    ];
    const series = lotSeries(lots).get(lotKey(ACCOUNT, ASSET))!;
    const at = lotAccumulator(series);
    const day = (iso: string) => at(new Date(`${iso}T00:00:00.000Z`).getTime()).toString();
    expect(day('2024-01-09')).toBe('0');
    expect(day('2024-01-10')).toBe('10');
    expect(day('2024-05-31')).toBe('10');
    expect(day('2024-06-01')).toBe('0');
    expect(day('2024-08-31')).toBe('0');
    expect(day('2024-09-01')).toBe('5');
  });
});
