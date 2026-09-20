import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { AccountsService } from './accounts.service';
import { ValuationService } from './valuation.service';
import { fakePriceHistory } from '../common/fake-prices';

/**
 * The ceiling on what may be paid into a PEA, and the line this file exists to hold:
 * **the application never computes it**.
 *
 * 150 000 EUR is a ceiling on the versements. The value of the plan is not one: a PEA
 * worth 300 000 EUR after twenty years of gains has consumed no more of its ceiling than
 * the day the last euro was paid in. Neither is the sum of the buy orders: an order paid
 * for with the proceeds of a sale made inside the plan moved no money in, and a versement
 * waiting in the compte espèces bought nothing and appears in no order.
 *
 * What is proved here, in the order the figure travels:
 *
 *  - the reader's figure is stored with the day they stated it, and cleared together;
 *  - it reaches the screens only on an account whose type has a ceiling, and never as a
 *    zero standing in for "not told";
 *  - the estimate is what the orders add up to, offered with the count and the span it is
 *    made of, and it never becomes the stored figure on its own.
 */

function accountsService(prisma: Record<string, unknown>) {
  return new AccountsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

/** A Prisma double holding one account of Alice's and whatever orders a case needs. */
function world(orders: Record<string, unknown>[] = [], account: Record<string, unknown> = {}) {
  const update = vi.fn().mockResolvedValue({});
  const prisma = {
    account: {
      findFirst: vi.fn().mockResolvedValue({ id: 'acc', userId: 'u1', type: 'pea', ...account }),
      update,
    },
    trade: { findMany: vi.fn().mockResolvedValue(orders) },
  };
  return { svc: accountsService(prisma), update, prisma };
}

const order = (over: Record<string, unknown> = {}) => ({
  date: new Date('2024-03-04T00:00:00.000Z'),
  amount: new Decimal('1000'),
  currency: 'EUR',
  ...over,
});

describe('le montant versé que le lecteur déclare', () => {
  it('est écrit avec le jour où il a été déclaré', async () => {
    const { svc, update } = world();
    await svc.patch('u1', 'acc', { contributions: '42000.50' });
    const data = update.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.contributionsEur).toBe('42000.50');
    expect(data.contributionsStatedAt).toBeInstanceOf(Date);
  });

  it('repart à rien quand le lecteur vide le champ', async () => {
    // Both columns, and not just the figure: a date left behind would be the age of
    // nothing, and the screen would draw "déclaré le 14 août" under a card saying it does
    // not know. A stated figure has to be takeable back, or the first typo is permanent.
    const { svc, update } = world();
    await svc.patch('u1', 'acc', { contributions: '' });
    const data = update.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.contributionsEur).toBe(null);
    expect(data.contributionsStatedAt).toBe(null);
  });

  it('reste où il est quand la requête ne parle pas de lui', async () => {
    const { svc, update } = world();
    await svc.patch('u1', 'acc', { institution: 'Parquet Direct' });
    const data = update.mock.calls[0]![0].data as Record<string, unknown>;
    expect('contributionsEur' in data).toBe(false);
    expect('contributionsStatedAt' in data).toBe(false);
  });
});

describe("l'estimation à partir des ordres d'achat", () => {
  it('additionne les achats et dit de combien d ordres elle est faite', async () => {
    const { svc } = world([
      order({ date: new Date('2023-08-11T00:00:00.000Z'), amount: new Decimal('1500.25') }),
      order({ date: new Date('2026-05-02T00:00:00.000Z'), amount: new Decimal('2000') }),
    ]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate.amountEur).toBe('3500.25');
    expect(estimate.orders).toBe(2);
    // The span, so the reader can weigh the figure against the plan they really opened:
    // a plan opened in 2019 and imported from 2023 on is short by four years of payments,
    // and this is the pair of dates that lets them see it.
    expect(estimate.from).toBe('2023-08-11');
    expect(estimate.to).toBe('2026-05-02');
  });

  it('ne demande que les achats, jamais les ventes', async () => {
    // A sale is money coming back inside the plan and consumes no ceiling. It is left out
    // in the `where` rather than filtered afterwards, which is what this asserts.
    const { svc, prisma } = world();
    await svc.contributionEstimate('u1', 'acc');
    const where = (prisma.trade.findMany.mock.calls[0]![0] as { where: Record<string, unknown> })
      .where;
    expect(where).toEqual({ accountId: 'acc', side: 'buy' });
  });

  it('laisse de côté un ordre libellé dans une autre devise, et le dit', async () => {
    // Nothing in this build converts money. Folding a 3 000 USD order into a euro total
    // would be the silent conversion the whole application refuses, so it is counted
    // apart and the screen can say the estimate is short by that many orders.
    const { svc } = world([order(), order({ currency: 'USD', amount: new Decimal('3000') })]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate.amountEur).toBe('1000.00');
    expect(estimate.orders).toBe(1);
    expect(estimate.otherCurrencyOrders).toBe(1);
  });

  it('répond zéro et aucune date sur un compte sans le moindre ordre', async () => {
    // The owner's own PEA carries 24 orders and no operation, and the account next to it
    // carries neither. An estimate of nothing is a legitimate answer and must not read as
    // a plan nothing was ever paid into: the screen says it has nothing to propose.
    const { svc } = world([]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate).toEqual({
      amountEur: '0.00',
      orders: 0,
      otherCurrencyOrders: 0,
      from: null,
      to: null,
    });
  });
});

function valuationService(accounts: unknown[]) {
  const prisma = {
    account: { findMany: vi.fn().mockResolvedValue(accounts) },
    priceHistory: fakePriceHistory([]),
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return new ValuationService(prisma as never);
}

function valued(over: Record<string, unknown>) {
  return {
    id: 'acc',
    name: 'PEA',
    type: 'pea',
    institution: null,
    costBasis: null,
    archivedAt: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    createdAt: new Date('2023-01-01'),
    holdings: [],
    manualBalances: [],
    ...over,
  };
}

describe('ce que la valorisation dit des versements', () => {
  it('porte le montant déclaré et sa date sur une enveloppe plafonnée', async () => {
    const svc = valuationService([
      valued({
        contributionsEur: new Decimal('42000'),
        contributionsStatedAt: new Date('2026-08-14T09:12:00.000Z'),
      }),
    ]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe('42000.00');
    expect(acc.contributionsStatedAt).toBe('2026-08-14');
  });

  it('ne porte rien sur un compte dont le type n a pas de plafond', async () => {
    // The figure is in the column -- a reader may have stated it and then corrected the
    // type of their account -- and it stops here: an assurance-vie takes what it is paid,
    // and a ceiling drawn on one would be a legal statement about the wrong product.
    const svc = valuationService([valued({ type: 'av', contributionsEur: new Decimal('42000') })]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe(null);
    expect(acc.contributionsStatedAt).toBe(null);
  });

  it('répond null et jamais zéro quand rien n a été déclaré', async () => {
    // The distinction the whole card exists for: "nothing paid in" is a figure and "not
    // told" is not one, and a zero here would be the application guessing.
    const svc = valuationService([valued({})]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe(null);
  });

  it('ne confond jamais le montant versé avec ce que le compte vaut', async () => {
    // The trap this task is named after. A PEA holding 300 000 EUR has not overrun a
    // ceiling of 150 000: it has been paid 40 000 and has grown. The two figures travel
    // under two names on one payload, and the value never lands in the other one.
    const svc = valuationService([
      valued({
        manualBalances: [{ balance: new Decimal('300000'), date: new Date('2026-08-01') }],
        contributionsEur: new Decimal('40000'),
        contributionsStatedAt: new Date('2026-08-01T00:00:00.000Z'),
      }),
    ]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('300000.00');
    expect(acc.contributionsEur).toBe('40000.00');
  });
});
