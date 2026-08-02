import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { ValuationService } from './valuation.service';
import { RealEstateService } from '../real-estate/real-estate.service';
import { fakePriceHistory } from '../common/fake-prices';

/**
 * A value nobody quotes still ages, and the payload has to say so.
 *
 * The freshness table beside this one covers the four kinds the product prices,
 * every one of them carrying a quote date. An account valued by a balance the
 * reader typed — a flat, a share of a property fund, a crowdlending position —
 * enters none of it: whatever day it was written, it weighs in today's net worth
 * exactly like an ETF refreshed this morning, and those are often the largest
 * figures on the page.
 *
 * What is held here is the fact travelling with the figure, and nothing more.
 * There is no threshold to assert because there is deliberately none: a flat has
 * no refresh cadence to be late against, so a rule would put a permanent reserve
 * on an account nobody can ever bring back in line.
 */

function valuationService(accounts: unknown[], prices: unknown[]) {
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(accounts) },
    priceHistory: fakePriceHistory(prices),
    // No dated lot anywhere in this file: every line below is held in the quantity that
    // was stated, which is the state the cases here are about.
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return new ValuationService(prisma as never);
}

function account(over: Record<string, unknown>) {
  return {
    id: 'acc',
    name: 'Appartement',
    type: 'real_estate',
    institution: null,
    costBasis: null,
    archivedAt: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    createdAt: new Date('2021-01-01'),
    holdings: [],
    manualBalances: [],
    ...over,
  };
}

const balance = (amount: string, date: string) => ({
  balance: new Decimal(amount),
  date: new Date(`${date}T00:00:00.000Z`),
});

describe('ValuationService: la date du solde saisi voyage avec le montant', () => {
  it('rend le jour du solde qui porte la valeur', async () => {
    const svc = valuationService(
      [account({ manualBalances: [balance('320000', '2021-04-18')] })],
      [],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('320000.00');
    expect(acc.balanceAsOf).toBe('2021-04-18');
  });

  it('prend le jour du solde retenu, pas celui d une correction plus ancienne', async () => {
    // The query hands the rows back newest first and the valuation reads the first
    // of them. The date has to describe that one: naming an older row would age a
    // figure that was updated last month.
    const svc = valuationService(
      [
        account({
          manualBalances: [balance('340000', '2026-06-30'), balance('320000', '2021-04-18')],
        }),
      ],
      [],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('340000.00');
    expect(acc.balanceAsOf).toBe('2026-06-30');
  });

  it('reste nul sur un compte titres, qui n a pas de valeur saisie', async () => {
    const svc = valuationService(
      [
        account({
          type: 'pea',
          holdings: [
            {
              assetId: 'a-etf',
              quantity: new Decimal('10'),
              costBasis: null,
              worthlessAt: null,
              asset: { kind: 'etf', currency: 'EUR' },
            },
          ],
        }),
      ],
      [
        {
          assetId: 'a-etf',
          price: new Decimal('150'),
          date: new Date('2026-07-20T00:00:00.000Z'),
        },
      ],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    // Its freshness is the quote's, and that one is judged against a threshold.
    // Two different questions, two different fields, and neither answers for the
    // other.
    expect(acc.priceAsOf).toBe('2026-07-20');
    expect(acc.balanceAsOf).toBeNull();
  });

  it('ne fait entrer la date d aucun solde dans les seuils de fraicheur des cours', async () => {
    // A balance from 2021 must not become the oldest "price" of the total: it
    // would fire the stale-quote caveat, which says a source stopped answering,
    // about an account no source was ever going to answer for.
    const svc = valuationService(
      [account({ manualBalances: [balance('320000', '2021-04-18')] })],
      [],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.asOf).toBeNull();
    expect(res.pricing.asOfByKind).toEqual({});
  });
});

describe('RealEstateService: le bien porte le jour de sa derniere estimation', () => {
  function realEstateService(accounts: unknown[]) {
    const prisma = { account: { findMany: vi.fn().mockResolvedValue(accounts) } };
    return new RealEstateService(prisma as never);
  }

  const property = (over: Record<string, unknown>) => ({
    id: 'p1',
    userId: 'u1',
    name: 'Appartement',
    type: 'real_estate',
    institution: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    linkedAccountId: null,
    manualBalances: [],
    ...over,
  });

  it('rend la date de la valeur affichee sur la carte', async () => {
    const svc = realEstateService([
      property({ manualBalances: [balance('320000', '2021-04-18')] }),
    ]);
    const res = await svc.computeForUser('u1');
    expect(res.properties[0]!.value).toBe(320000);
    expect(res.properties[0]!.balanceAsOf).toBe('2021-04-18');
  });

  it('rend null pour un bien qui n a jamais ete estime', async () => {
    // The value falls back to zero there, and inventing a day for it would date a
    // figure nobody wrote.
    const svc = realEstateService([property({ manualBalances: [] })]);
    const res = await svc.computeForUser('u1');
    expect(res.properties[0]!.value).toBe(0);
    expect(res.properties[0]!.balanceAsOf).toBeNull();
  });
});
