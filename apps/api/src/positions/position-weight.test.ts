import { describe, it, expect, vi } from 'vitest';
import { fakePriceReads } from '../common/fake-prices';
import { Decimal } from 'decimal.js';
import { PositionsService } from './positions.service';

/** Only `compositionForAsset` reaches the ETF composition service, and nothing here calls it. */
const unusedComposition = null as never;

/**
 * What a line's share of the book is, and what it is not.
 *
 * Written for the night the seven families of figures were each recomputed by a path
 * that does not call the service that produces them. The concentration on the advice
 * page is this field and nothing else, so the two faults it carried were faults of
 * that page: a share announced a tenth of a point above the truth, and a "well spread"
 * verdict handed to a book that could not be valued at all.
 *
 * Every expectation below is written as its own arithmetic. Nothing here is copied
 * out of the service's answer.
 */
function makeService(holdings: unknown[], prices: unknown[]) {
  const prisma = {
    holding: { findMany: vi.fn().mockResolvedValue(holdings) },
    $queryRaw: fakePriceReads(prices),
    trade: { findMany: vi.fn().mockResolvedValue([]), groupBy: vi.fn().mockResolvedValue([]) },
  };
  return new PositionsService(prisma as never, unusedComposition);
}

/** One line worth `value`, priced at a euro a unit so the quantity is the value. */
function line(id: string, value: string, priced = true) {
  return {
    holding: {
      id,
      assetId: `a-${id}`,
      quantity: new Decimal(value),
      costBasis: null,
      asset: { name: id, ticker: id, isin: null, kind: 'etf' },
      account: { name: 'PEA', type: 'pea' },
    },
    price: priced
      ? { assetId: `a-${id}`, price: new Decimal('1'), date: new Date('2026-08-17') }
      : null,
  };
}

function build(lines: ReturnType<typeof line>[]) {
  return makeService(
    lines.map((l) => l.holding),
    lines.map((l) => l.price).filter((p) => p !== null),
  );
}

describe("a line's share of the book", () => {
  /**
   * 60 349 of a book of 100 000 is 60.349 %, which is 60.3 % on a screen showing one
   * decimal. Rounded to two decimals first it becomes 60.35, and 60.35 rounds up: the
   * advice page announced 60.4 %. One rounding, at the end, is the whole rule. The same
   * shape was measured on a whole portfolio, on its largest line, which is the line that
   * card names.
   *
   * The second assertion is the fault itself, and it is written out rather than
   * described because it does not follow from the decimals alone: 60.35 as a double is a
   * hair above the half and rounds up, while other two-decimal values ending in five
   * land a hair below and round down. Whether rounding twice moves a figure is a
   * question about the number, so the number is here.
   */
  it('is not rounded on the way out, so nobody rounds it twice', async () => {
    const svc = build([line('cible', '60349'), line('reste', '39651')]);
    const rows = (await svc.computeForUser('u1')).positions;
    const top = rows.find((p) => p.id === 'cible')!;

    expect(top.weight).toBeCloseTo(60.349, 9);
    // What a screen at one decimal says of it, against what a pre-rounded share said.
    expect(top.weight!.toFixed(1)).toBe('60.3');
    expect(Number(top.weight!.toFixed(2)).toFixed(1)).toBe('60.4'); // the fault
  });

  it('adds up to a hundred over the whole book', async () => {
    const svc = build([line('a', '4321.07'), line('b', '1234.56'), line('c', '99.99')]);
    const rows = (await svc.computeForUser('u1')).positions;
    const total = rows.reduce((s, p) => s + p.weight!, 0);
    expect(total).toBeCloseTo(100, 9);
    // And each share is its own value over the same denominator: 5655.62 in all.
    expect(rows.find((p) => p.id === 'b')!.weight).toBeCloseTo((1234.56 / 5655.62) * 100, 9);
  });

  it('gives the heaviest line the heaviest share, and puts it first', async () => {
    const svc = build([line('petit', '10'), line('gros', '1000'), line('moyen', '100')]);
    const rows = (await svc.computeForUser('u1')).positions;
    expect(rows.map((p) => p.id)).toEqual(['gros', 'moyen', 'petit']);
    const weights = rows.map((p) => p.weight!);
    expect([...weights].sort((a, b) => b - a)).toEqual(weights);
  });

  /**
   * Not zero: a book worth nothing has no denominator, and a share of it does not
   * exist. Zero read as "this line is a negligible part of a real book", which is the
   * sentence the advice page then wrote about a portfolio it could not value.
   */
  it('has no share to state when no line could be valued', async () => {
    const svc = build([line('sans-prix', '10', false), line('autre', '5', false)]);
    const rows = (await svc.computeForUser('u1')).positions;
    expect(rows).toHaveLength(2);
    expect(rows.map((p) => p.weight)).toEqual([null, null]);
    expect(rows.map((p) => p.value)).toEqual([null, null]);
  });

  /**
   * A line the reader declared dead is worth a real zero, and a book of them is worth
   * a real zero too. Still no denominator: the share is unknown, not a hundred.
   */
  it('has no share to state either when the whole book is worth zero', async () => {
    const svc = build([line('vide', '0'), line('vide2', '0')]);
    const rows = (await svc.computeForUser('u1')).positions;
    expect(rows.map((p) => p.value)).toEqual(['0.00', '0.00']);
    expect(rows.map((p) => p.weight)).toEqual([null, null]);
  });

  /**
   * One line priced among unpriced ones is the whole of what the book is worth, and
   * that is the honest answer: the page says separately how many lines it could not
   * value, so the share is a share of the value there is, not of the value there
   * would be.
   */
  it('divides by the value there is, and says so through the unpriced count', async () => {
    const svc = build([line('prix', '400'), line('sans', '600', false)]);
    const res = await svc.computeForUser('u1');
    expect(res.positions.find((p) => p.id === 'prix')!.weight).toBe(100);
    expect(res.positions.find((p) => p.id === 'sans')!.weight).toBe(0);
    expect(res.pricing.pricedHoldings).toBe(1);
  });
});
