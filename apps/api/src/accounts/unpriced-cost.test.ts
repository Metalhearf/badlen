// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FakePrisma } from '../common/fake-prisma';
import { ValuationService } from './valuation.service';
import { AnalyticsService } from '../analytics/analytics.service';

/**
 * The two screens that subtract a cost from a value, asked about a line nothing quotes.
 *
 * A hand-typed fund whose ticker no source knows is the ordinary case, not an outage:
 * nothing in the product refuses such a line, and a reader who owns one owns it for
 * years. `/patrimoine` has always answered it right, because `counted-cost.ts` holds the
 * rule it applies -- a line that does not weigh its real value does not bring its cost
 * either, or the zero it contributes reads as a total loss on it. `/performance` did not
 * ask that rule, and on the audit's sequence of 2026-09-07 the two screens answered the
 * same two rows ten thousand euros and one sign apart:
 *
 *     /patrimoine, PEA row      valeur 11 000,00 EUR   gain +2 000,00 EUR (+22,22 %)
 *     /performance              Versements 19 000, Valeur investie 11 000,
 *                               Plus-value latente -8 000,00 EUR (-42,11 %)
 *
 * A reader up 2 000 read that they were down 8 000, in the large negative ink, with only
 * `SeriesGapNote` under it -- and that sentence is about the freshness of the curve's
 * points, not about the sign of a plus-value.
 *
 * So this file pins the agreement rather than either figure: whatever the two screens
 * answer, they answer the same thing, and neither invents a loss. The last case is the
 * one that keeps the fix from being a mute button: with every line quoted, the figure is
 * still rendered.
 */

const USER = 'user-1';
const CREATED = new Date('2026-01-10T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const account = {
  id: 'acc-pea',
  userId: USER,
  name: 'PEA',
  type: 'pea',
  currency: 'EUR',
  institution: null,
  costBasis: null,
  archivedAt: null,
  openedAt: null,
  realEstateKind: null,
  areaSqm: null,
  address: null,
  builtYear: null,
  details: null,
  createdAt: CREATED,
};

const asset = (id: string, name: string) => ({
  id,
  userId: USER,
  name,
  kind: 'etf',
  isin: null,
  ticker: id.toUpperCase(),
  currency: 'EUR',
  ter: null,
});

const holding = (id: string, assetId: string, quantity: string, costBasis: string) => ({
  id,
  accountId: account.id,
  assetId,
  quantity,
  costBasis,
  feesTotal: null,
  worthlessAt: null,
  entryDate: null,
  createdAt: CREATED,
});

const buy = (id: string, assetId: string, quantity: string, unitPrice: string, amount: string) => ({
  id,
  userId: USER,
  accountId: account.id,
  assetId,
  date: day('2026-01-15'),
  side: 'buy',
  quantity,
  unitPrice,
  amount,
  fee: null,
});

/**
 * The audit's PEA: 100 shares of a quoted ETF bought for 9 000 and worth 11 000, plus 200
 * shares of a hand-typed fund bought for 10 000 that nothing quotes. Both lines carry a
 * dated lot, so no want of lots can be mistaken for the absence being tested.
 */
function twoEtfs() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [account]);
  db.seed('asset', [asset('priced', 'ETF World'), asset('unpriced', 'Fonds Emergents')]);
  db.seed('holding', [
    holding('h-priced', 'priced', '100', '9000.00'),
    holding('h-unpriced', 'unpriced', '200', '10000.00'),
  ]);
  db.seed('trade', [
    buy('t-priced', 'priced', '100', '90', '9000.00'),
    buy('t-unpriced', 'unpriced', '200', '50', '10000.00'),
  ]);
  return db;
}

/** The one quote on file: 110 a share for the ETF, and nothing for the fund. */
function quotePriced(db: FakePrisma) {
  db.seed('priceHistory', [
    { id: 'px-1', assetId: 'priced', date: day('2026-09-01'), price: '110', currency: 'EUR' },
  ]);
}

/**
 * Both screens, over the same book.
 *
 * The stored point `/performance` reads its invested value out of is written from the
 * valuation `/patrimoine` shows, which is what `SnapshotsService.runForUser` does every
 * night: deriving it here rather than typing a figure is what makes the comparison one
 * book seen twice instead of two fixtures that happen to agree.
 */
async function bothScreens(db: FakePrisma) {
  const valuation = await new ValuationService(db.client()).computeForUser(USER);
  const pea = valuation.accounts.find((a) => a.id === account.id)!;
  await db.client().netWorthSnapshot.deleteMany({});
  db.seed('netWorthSnapshot', [
    {
      id: 'snap-1',
      userId: USER,
      date: day('2026-09-01'),
      net: pea.valueEur,
      gross: pea.valueEur,
      liabilities: '0.00',
      breakdown: { byCat: { investissement: pea.valueEur } },
    },
  ]);
  const perf = await new AnalyticsService(db.client()).performance(USER);
  return { pea, summary: perf.summary, coverage: perf.lotCoverage };
}

describe('Patrimoine et Performance sur une ligne que rien ne cote', () => {
  it('rend le meme gain sur les deux ecrans, et jamais la perte de 8 000 EUR', async () => {
    const db = twoEtfs();
    quotePriced(db);

    const { pea, summary, coverage } = await bothScreens(db);

    // /patrimoine, unchanged: the quoted line alone weighs, and the cost that answers it
    // is the quoted line's alone.
    expect(pea.valueEur).toBe('11000.00');
    expect(pea.gainAbs).toBe('2000.00');
    expect(pea.gainPct).toBeCloseTo(22.22, 2);
    expect(pea.unpricedHoldings).toBe(1);

    // /performance now describes the same line, so it answers the same gain.
    expect(summary.investedValue).toBe(11000);
    expect(summary.contributionsNet).toBe(9000);
    expect(summary.unrealizedGain).toBe(2000);
    expect(summary.unrealizedGainPct).toBeCloseTo(22.22, 2);
    expect(summary.unrealizedGain).toBe(Number(pea.gainAbs));

    // The three figures the audit measured, named so a regression cannot be mistaken for
    // a rounding: 19 000 of money-in against 11 000 of value is the subtraction that
    // produced -8 000 out of a book that had gained 2 000.
    expect(summary.contributionsNet).not.toBe(19000);
    expect(summary.unrealizedGain).not.toBe(-8000);
    expect(summary.unrealizedGainPct).not.toBeCloseTo(-42.11, 2);

    // And the page is told what the figure covers: one of the two lines is out of it, so
    // a gain over half a book is not read as a gain over all of it.
    expect(coverage).toEqual({
      investedLines: 1,
      linesWithLots: 1,
      linesWithoutLots: 0,
      linesWithoutPrice: 1,
    });
  });

  it('se tait plutot que de compter un cout contre rien, quand aucune ligne n est cotee', async () => {
    const db = twoEtfs();

    const { pea, summary, coverage } = await bothScreens(db);

    // /patrimoine states no gain at all: nothing weighs, so nothing is compared.
    expect(pea.valueEur).toBe('0.00');
    expect(pea.gainAbs).toBeNull();
    expect(pea.unpricedHoldings).toBe(2);

    // /performance says the same in its own words: a dash, and the reason beside it.
    expect(summary.contributionsNet).toBeNull();
    expect(summary.contributionsSource).toBeNull();
    expect(summary.unrealizedGain).toBeNull();
    expect(summary.unrealizedGainPct).toBeNull();
    // The whole 19 000 against a value of zero is the total loss this silence exists to
    // refuse.
    expect(summary.unrealizedGain).not.toBe(-19000);
    expect(coverage).toEqual({
      investedLines: 0,
      linesWithLots: 0,
      linesWithoutLots: 0,
      linesWithoutPrice: 2,
    });
  });

  it('rend le chiffre des que toutes les lignes sont cotees', async () => {
    const db = twoEtfs();
    quotePriced(db);
    // The fund gets a quote of its own: 60 a share against the 50 it was bought at.
    db.seed('priceHistory', [
      { id: 'px-2', assetId: 'unpriced', date: day('2026-09-01'), price: '60', currency: 'EUR' },
    ]);

    const { pea, summary, coverage } = await bothScreens(db);

    // 11 000 + 12 000 of value against 9 000 + 10 000 paid in.
    expect(pea.valueEur).toBe('23000.00');
    expect(pea.gainAbs).toBe('4000.00');
    expect(summary.investedValue).toBe(23000);
    expect(summary.contributionsNet).toBe(19000);
    expect(summary.unrealizedGain).toBe(4000);
    expect(summary.unrealizedGain).toBe(Number(pea.gainAbs));
    // Nothing is withheld and nothing is announced: the figures cover the whole book.
    expect(coverage).toEqual({
      investedLines: 2,
      linesWithLots: 2,
      linesWithoutLots: 0,
      linesWithoutPrice: 0,
    });
  });

  it('compte le cout d une ligne que le lecteur a declaree morte, avec sa valeur', async () => {
    const db = twoEtfs();
    quotePriced(db);
    // The fund is not unquotable, it is dead: the reader said so. A declared-worthless
    // line weighs its real value, zero, so its cost comes along and the whole of it shows
    // as the loss it is -- the one case where a cost is right to stand against a zero.
    await db
      .client()
      .holding.update({ where: { id: 'h-unpriced' }, data: { worthlessAt: day('2026-08-01') } });

    const { pea, summary, coverage } = await bothScreens(db);

    expect(pea.valueEur).toBe('11000.00');
    expect(pea.gainAbs).toBe('-8000.00'); // 11 000 of value against 19 000 paid in
    expect(pea.unpricedHoldings).toBe(0);
    expect(summary.contributionsNet).toBe(19000);
    expect(summary.unrealizedGain).toBe(-8000);
    expect(summary.unrealizedGain).toBe(Number(pea.gainAbs));
    expect(coverage.linesWithoutPrice).toBe(0);
  });
});
