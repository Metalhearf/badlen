// @vitest-environment node
// Arithmetic only: nothing here renders, so nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { PositionsService } from '../positions/positions.service';
import { ValuationService } from '../accounts/valuation.service';
import { RecommendationsService } from '../recommendations/recommendations.service';
import { fmt } from '../recommendations/messages';
import { FeesService } from './fees.service';

/**
 * "Vous avez payé … de frais" is written on two screens, and for weeks they wrote two
 * different amounts: 345,13 € on /frais, 338,75 € on /conseils, one click apart on the
 * demonstration account. The 6,38 € between them was the crypto wallet, which the fees
 * page put above a base its coins were absent from.
 *
 * Nothing held the two together, so the figures were free to part. This does: one
 * portfolio, both services, and the two sentences compared as the reader meets them, as
 * formatted strings rather than as two numbers rounded here on the way to the assertion.
 */

const USER = 'user-1';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const account = (id: string, name: string, type: string) => ({
  id,
  userId: USER,
  name,
  type,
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
  createdAt: day('2026-01-10'),
});

const asset = (id: string, name: string, kind: string) => ({
  id,
  userId: USER,
  name,
  kind,
  isin: null,
  ticker: null,
  currency: 'EUR',
  ter: null,
});

const holding = (id: string, accountId: string, assetId: string, feesTotal: string) => ({
  id,
  accountId,
  assetId,
  quantity: '100',
  costBasis: null,
  feesTotal,
  worthlessAt: null,
  entryDate: null,
  createdAt: day('2026-01-10'),
});

const operation = (id: string, accountId: string, fee: string | null, tax: string | null) => ({
  id,
  accountId,
  date: day('2026-03-01'),
  amount: '-100.00',
  label: 'Relevé',
  searchText: 'relevé',
  dedupHash: id,
  categoryId: null,
  fee,
  tax,
});

/**
 * Four accounts, each carrying fees of its own, so no total can come out right by
 * accident: a PEA and a securities account, which are the invested book, beside a wallet
 * and a current account, which are not.
 *
 * Invested: 100 × 400 + 100 × 100 = 50 000 €.
 * Paid on it: 90 + 12 on the lines, 5 + 2 on the PEA's operation = 109 €.
 * Paid elsewhere: 3 on the coin line, 4 on the wallet's operation, 3 of tax on the
 * current account. Ten euros that are on neither screen.
 */
async function portfolio() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    { id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x', role: 'user' },
  ]);
  await seed('Account', [
    account('acc-pea', 'PEA', 'pea'),
    account('acc-cto', 'Compte-titres', 'cto'),
    account('acc-wallet', 'Grimoire', 'crypto_wallet'),
    account('acc-courant', 'Courant', 'checking'),
  ]);
  await seed('Asset', [
    asset('asset-etf', 'MSCI World', 'etf'),
    asset('asset-stock', 'Air Liquide', 'stock'),
    asset('asset-coin', 'Bitcoin', 'crypto'),
  ]);
  await seed('Holding', [
    holding('h-pea', 'acc-pea', 'asset-etf', '90.00'),
    holding('h-cto', 'acc-cto', 'asset-stock', '12.00'),
    holding('h-wallet', 'acc-wallet', 'asset-coin', '3.00'),
  ]);
  await seed('PriceHistory', [
    { id: 'px-1', assetId: 'asset-etf', date: day('2026-05-31'), price: '400', currency: 'EUR' },
    { id: 'px-2', assetId: 'asset-stock', date: day('2026-05-31'), price: '100', currency: 'EUR' },
    { id: 'px-3', assetId: 'asset-coin', date: day('2026-05-31'), price: '50', currency: 'EUR' },
  ]);
  await seed('Transaction', [
    operation('tx-pea', 'acc-pea', '5.00', '2.00'),
    operation('tx-wallet', 'acc-wallet', '4.00', null),
    operation('tx-courant', 'acc-courant', null, '3.00'),
  ]);
  return db;
}

/** The two screens that state what this portfolio has paid, built over the same rows. */
async function bothScreens() {
  const db = await portfolio();
  const page = await new FeesService(
    db,
    new PositionsService(db, {} as never),
    new ValuationService(db),
  ).build(USER);
  const advice = await new RecommendationsService(
    db,
    new ValuationService(db),
    new PositionsService(db, {} as never),
  ).build(USER);
  return { page, card: advice.recommendations.find((r) => r.id === 'fees') };
}

describe('One figure for the fees paid, on every screen that states it', () => {
  it('writes the same amount on the fees page and in the advice card', async () => {
    const { page, card } = await bothScreens();
    const f = fmt('fr');
    expect(page.totalPaid).toBe(109); // 90 + 12 + (5 + 2)
    expect(card?.metric).toBe(f.eur(page.totalPaid.toFixed(2)));
  });

  it('states the same share of the invested portfolio in both', async () => {
    const { page, card } = await bothScreens();
    expect(page.investedValue).toBe(50000);
    // 109 / 50 000 = 0,218 %, which the card rounds to the tenth it prints.
    expect(page.pctOfInvested).toBe(0.22);
    expect(card?.detail).toContain(fmt('fr').pct1(page.pctOfInvested!));
  });

  it('counts the wallet and the current account on neither', async () => {
    const { page } = await bothScreens();
    expect(page.byAccount.map((a) => a.name)).toEqual(['PEA', 'Compte-titres']);
    // The two halves of the total, each stripped of its share of the ten euros outside:
    // the coin's 3 above, the wallet's 4 and the current account's 3 below.
    expect(page.holdingsFees).toBe(102);
    expect(page.transactionFees).toBe(7);
    expect(page.byAccount.reduce((s, a) => s + a.fees, 0)).toBe(page.totalPaid);
  });
});
