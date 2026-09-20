import { describe, it, expect, vi, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Decimal } from 'decimal.js';
import { BadRequestException } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { ValuationService } from './valuation.service';
import { PositionsService } from '../positions/positions.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { FakePrisma } from '../common/fake-prisma';
import { fakePriceHistory } from '../common/fake-prices';
import { VALUATION_CURRENCY } from '../common/valuation-currency';

/**
 * The line quoted somewhere else.
 *
 * Nothing in this build converts money: there is no exchange-rate source, and every
 * reader of `PriceHistory` asks for rows in one currency. So a security Yahoo quotes
 * in dollars, in pence or in francs gets its quote fetched, stored correctly, and
 * then read by nobody. The line is worth nothing in every total, forever, and until
 * now nothing anywhere said why.
 *
 * Three facts were wrong about it, and this file holds all three:
 *
 *  - `Asset.currency` was written `EUR` by all three creation paths and read by
 *    nobody, so the one column that could have named a dollar line said euro;
 *  - the refresh counted such a line as refreshed, telling the reader the exact
 *    opposite of the blank they were about to see;
 *  - the valuation reported it as "no price", which is what a source outage looks
 *    like too, and which invites a retry that can never work.
 *
 * The last part is the guard: every source file that reads or writes a price row has
 * to state what it does about the currency, so the next reader cannot quietly filter
 * on a hard-coded string again.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A Yahoo chart answer quoting a symbol at a price in a given currency. */
function quotesIn(currency: string, price = 200) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: price, currency } }] } }),
  });
}

const noKeys = { get: async () => null };

/** A reader with one investment account, over a Prisma double and a stubbed Yahoo. */
function reader() {
  const db = new FakePrisma();
  db.seed('user', [{ id: 'u1', email: 'a@b.test', role: 'user' }]);
  db.seed('account', [{ id: 'acc', userId: 'u1', name: 'CTO', type: 'cto', currency: 'EUR' }]);
  const composition = { fetchExpenseRatio: async () => null, fetch: async () => null };
  const service = new AccountsService(
    db.client(),
    { decrypt: (v: string) => v } as never,
    undefined as never,
    undefined as never,
    new PriceService(noKeys as never),
    new OpenFigiService(noKeys as never),
    new EtfPriceService(),
    composition as never,
  );
  return { db, service };
}

function holdingOf(assetId: string, currency: string, quantity = '10') {
  return {
    assetId,
    quantity: new Decimal(quantity),
    costBasis: new Decimal('1000'),
    asset: { kind: 'stock', currency },
  };
}

function accountOf(id: string, holdings: unknown[]) {
  return {
    id,
    name: id,
    type: 'cto',
    institution: null,
    costBasis: null,
    archivedAt: null,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    createdAt: new Date('2021-01-01'),
    holdings,
    manualBalances: [],
  };
}

describe('la devise de cotation est enregistree sur le titre, et non supposee', () => {
  it('un titre cote en dollars est file en USD des sa premiere cotation', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('USD'));

    await service.refresh('u1', 'acc');

    // The quote is stored, and stored honestly: in the currency it came in.
    const [row] = db.rows('priceHistory');
    expect(row!.currency).toBe('USD');
    // And the asset now says so, which is what every read surface goes on.
    expect(db.rows('asset')[0]!.currency).toBe('USD');
  });

  it('un titre cote en euros ne fait aucune ecriture de devise', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      {
        id: 'a1',
        userId: 'u1',
        kind: 'stock',
        ticker: 'LUMI.PA',
        name: 'Maison Lumière',
        currency: 'EUR',
      },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn(VALUATION_CURRENCY));

    await service.refresh('u1', 'acc');
    expect(db.rows('asset')[0]!.currency).toBe(VALUATION_CURRENCY);
  });

  it('une cotation en pence reste en pence: aucune normalisation de casse', async () => {
    // London quotes in GBp, which is hundredths of a pound. Upper-casing it would
    // make the label say pounds about a figure that is pence.
    const { db, service } = reader();
    db.seed('asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'BSSL.L', name: 'S&P', currency: 'EUR' },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('GBp'));

    await service.refresh('u1', 'acc');
    expect(db.rows('asset')[0]!.currency).toBe('GBp');
  });
});

describe('un rafraichissement ne compte pas comme rafraichie une ligne qui restera vide', () => {
  it('une cotation etrangere a son propre compte, et jamais celui des lignes actualisees', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
    ]);
    db.seed('holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('USD'));

    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 0,
      unpriced: 0,
      foreignCurrency: 1,
    });
  });

  it('les trois issues cohabitent sur le meme compte', async () => {
    const { db, service } = reader();
    db.seed('asset', [
      {
        id: 'a1',
        userId: 'u1',
        kind: 'stock',
        ticker: 'LUMI.PA',
        name: 'Maison Lumière',
        currency: 'EUR',
      },
      { id: 'a2', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
      { id: 'a3', userId: 'u1', kind: 'stock', ticker: 'ZZZZ', name: 'Rien', currency: 'EUR' },
    ]);
    db.seed('holding', [
      { id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '1' },
      { id: 'h2', accountId: 'acc', assetId: 'a2', quantity: '1' },
      { id: 'h3', accountId: 'acc', assetId: 'a3', quantity: '1' },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const meta = url.includes('LUMI.PA')
          ? { regularMarketPrice: 700, currency: 'EUR' }
          : url.includes('FRUI')
            ? { regularMarketPrice: 200, currency: 'USD' }
            : null;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ chart: { result: meta ? [{ meta }] : [] } }),
        });
      }),
    );

    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 1,
      unpriced: 1,
      foreignCurrency: 1,
    });
  });
});

describe('la valorisation dit pourquoi la ligne manque, et pas seulement qu elle manque', () => {
  function valuation(accounts: unknown[], prices: unknown[]) {
    return new ValuationService({
      account: { findMany: vi.fn().mockResolvedValue(accounts) },
      priceHistory: fakePriceHistory(prices),
      // No lot on any of these lines: the stated quantity stands, and what is under
      // test is the currency of the price rather than the quantity.
      trade: { findMany: vi.fn().mockResolvedValue([]) },
    } as never).computeForUser('u1');
  }

  it('une ligne cotee en dollars n est jamais valorisee, et sa devise est nommee', async () => {
    // The stored row is a real, correct, recent quote. It is simply in a currency
    // no total can read, which is the whole point.
    const res = await valuation(
      [accountOf('acc', [holdingOf('a1', 'USD')])],
      [{ assetId: 'a1', date: new Date('2026-07-30'), price: new Decimal('200'), currency: 'USD' }],
    );
    expect(res.accounts[0]!.valueEur).toBe('0.00');
    expect(res.accounts[0]!.unpricedHoldings).toBe(1);
    expect(res.accounts[0]!.foreignCurrency).toEqual(['USD']);
    expect(res.pricing.foreignCurrency).toEqual(['USD']);
  });

  it('une ligne sans aucun cours ne se fait pas accuser d une devise', async () => {
    const res = await valuation([accountOf('acc', [holdingOf('a1', VALUATION_CURRENCY)])], []);
    expect(res.accounts[0]!.unpricedHoldings).toBe(1);
    expect(res.accounts[0]!.foreignCurrency).toEqual([]);
    expect(res.pricing.foreignCurrency).toEqual([]);
  });

  it('le total nomme chaque devise une fois, triee, a travers tous les comptes', async () => {
    const res = await valuation(
      [
        accountOf('a', [holdingOf('a1', 'USD'), holdingOf('a2', 'USD')]),
        accountOf('b', [holdingOf('a3', 'GBp'), holdingOf('a4', VALUATION_CURRENCY)]),
      ],
      [],
    );
    expect(res.pricing.unpricedHoldings).toBe(4);
    expect(res.pricing.foreignCurrency).toEqual(['GBp', 'USD']);
  });

  it('une ligne cotee ailleurs mais qui porte quand meme un cours en euros est valorisee', async () => {
    // A line whose asset moved to a foreign quote yesterday still has euro history.
    // Blaming the currency for a hole that is not there would be a second wrong
    // sentence, so the list only ever names lines actually missing from the total.
    const res = await valuation(
      [accountOf('acc', [holdingOf('a1', 'USD', '2')])],
      [
        {
          assetId: 'a1',
          date: new Date('2026-07-30'),
          price: new Decimal('100'),
          currency: VALUATION_CURRENCY,
        },
      ],
    );
    expect(res.accounts[0]!.valueEur).toBe('200.00');
    expect(res.pricing.foreignCurrency).toEqual([]);
  });
});

describe('la page des positions porte la raison ligne par ligne', () => {
  function positions(holdings: unknown[], prices: unknown[]) {
    const service = new PositionsService(
      {
        holding: { findMany: vi.fn().mockResolvedValue(holdings) },
        priceHistory: { findMany: vi.fn().mockResolvedValue(prices) },
        trade: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([]) },
      } as never,
      {} as never,
    );
    return service.computeForUser('u1');
  }

  const row = (assetId: string, currency: string) => ({
    id: `h-${assetId}`,
    accountId: 'acc',
    assetId,
    quantity: new Decimal('10'),
    costBasis: new Decimal('1000'),
    feesTotal: null,
    asset: { name: assetId, ticker: assetId, isin: null, kind: 'stock', ter: null, currency },
    account: { name: 'CTO', type: 'cto', openedAt: null },
  });

  it('la ligne etrangere porte sa devise, la ligne muette n en porte pas', async () => {
    const res = await positions([row('a1', 'USD'), row('a2', VALUATION_CURRENCY)], []);
    const byId = new Map(res.positions.map((p) => [p.id, p]));
    expect(byId.get('h-a1')!.price).toBeNull();
    expect(byId.get('h-a1')!.quoteCurrency).toBe('USD');
    expect(byId.get('h-a2')!.quoteCurrency).toBeNull();
    expect(res.pricing.foreignCurrency).toEqual(['USD']);
  });

  it('une ligne etrangere qui porte un cours en euros ne compte pas comme un trou', async () => {
    // The row keeps saying which currency it is quoted in, because that is a fact
    // about the line; the summary only names the currencies that cost the total a
    // line, so a caveat never appears above a figure that is complete.
    const res = await positions(
      [row('a1', 'USD')],
      [{ assetId: 'a1', price: new Decimal('100'), date: new Date('2026-07-30') }],
    );
    expect(res.positions[0]!.quoteCurrency).toBe('USD');
    expect(res.positions[0]!.value).toBe(1000);
    expect(res.pricing.foreignCurrency).toEqual([]);
  });
});

describe('un compte dans une autre devise est refuse a la porte', () => {
  it('refuse la creation en nommant la devise et la raison', async () => {
    const { service } = reader();
    const failure = await service
      .create('u1', { name: 'Broker US', type: 'cto', currency: 'USD' } as never)
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(BadRequestException);
    expect(String((failure as Error).message)).toContain('USD');
  });

  it('accepte la devise de valorisation, quelle que soit la casse', async () => {
    const { service } = reader();
    const created = await service.create('u1', {
      name: 'PEA',
      type: 'pea',
      currency: 'eur',
    } as never);
    expect(created.currency).toBe(VALUATION_CURRENCY);
  });

  it('un compte sans devise reste un compte en euros', async () => {
    const { service } = reader();
    const created = await service.create('u1', { name: 'PEA', type: 'pea' } as never);
    expect(created.currency).toBe(VALUATION_CURRENCY);
  });
});

/**
 * What one source file does about the currency of a price. Every file that touches
 * `priceHistory` needs one, so a new reader cannot filter on a hard-coded string and
 * silently drop the same lines all over again.
 */
type Decision =
  /** Reads rows through `VALUATION_CURRENCY`, so a foreign quote is knowingly left out. */
  | 'reads-valuation-currency'
  /** Writes rows in the currency the source stated, never a supposed one. */
  | 'writes-source-currency'
  /** Copies rows across without reading a figure out of them. */
  | 'carried'
  /**
   * Removes rows without looking at the currency at all, which for a deletion is the
   * only right answer: a wipe that narrowed to `VALUATION_CURRENCY` would leave a
   * reader's dollar-quoted series standing after they asked for everything to go.
   */
  | 'deleted-regardless';

interface FileDecision {
  file: string;
  decisions: Decision[];
  why: string;
}

const PRICE_FILES: FileDecision[] = [
  {
    file: 'accounts/accounts.service.ts',
    decisions: ['writes-source-currency'],
    why: 'the daily quote funnel: stores what Yahoo or CoinGecko stated and files it on the asset',
  },
  {
    file: 'accounts/snapshots.service.ts',
    decisions: ['reads-valuation-currency', 'writes-source-currency'],
    why: 'backfills history in the currency the history stated, and reconstructs from euro rows only',
  },
  {
    file: 'accounts/counted-cost.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the one read of "does this line have a price", which every account total, the pricing block naming the currencies it had to leave out and the money-in of /performance all ask through: a line quoted in dollars is an unpriced line to all three, and it became one rule so the last of them could stop counting a cost against a value it had dropped',
  },
  {
    file: 'positions/positions.service.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the per-line table and its sparkline, each row carrying the currency it is quoted in',
  },
  {
    file: 'positions/quote-refresh.service.ts',
    decisions: ['writes-source-currency', 'reads-valuation-currency'],
    why: 'the hand-made refresh of one line: files the quote in the currency it came in, then reads back the euro row the row will show, so a dollar close is stored and not passed off as a new value',
  },
  {
    file: 'accounts/account-performance.service.ts',
    decisions: ['reads-valuation-currency'],
    why: "one account's own curve, valued from the stored quotes of the securities it holds: it reads the euro rows only, exactly as the rebuilt net-worth history does, because a curve that added a dollar close to a euro one would draw a number in no currency at all",
  },
  {
    file: 'movements/movements.service.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the month-by-month movement list reads back the last euro price of each security a purchase named, so a line quoted elsewhere shows no performance rather than one this build has no rate to compute',
  },
  {
    file: 'api-keys/public-api.controller.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the price series a program reads over /v1, in the one currency the rest of /v1 reports',
  },
  {
    file: 'data-io/data-io.service.ts',
    decisions: ['carried'],
    why: 'export and restore copy each row with its own currency, so a foreign series survives intact',
  },
  {
    file: 'demo/demo-seed.service.ts',
    decisions: ['writes-source-currency'],
    why: 'the frozen sample history, written in euros because that is what the sample is quoted in',
  },
  {
    file: 'data-io/wipe.service.ts',
    decisions: ['deleted-regardless'],
    why: 'the financial erasure counts the rows it is about to take and lets them go with their asset, naming no currency: filtering on one here would leave a foreign series behind after a reader asked for everything to go',
  },
];

/** Source files (tests excluded) that touch stored price rows. */
function filesTouchingPrices(): string[] {
  const root = join(__dirname, '..');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
        if (/\bpriceHistory\s*\./.test(readFileSync(full, 'utf8'))) {
          found.push(full.slice(root.length + 1));
        }
      }
    }
  };
  walk(root);
  return found.sort();
}

describe('chaque fichier qui touche un cours a repondu sur sa devise', () => {
  it('trouve bien les fichiers qu il pretend surveiller', () => {
    // A scanner that matches nothing passes every assertion below in silence.
    expect(filesTouchingPrices().length).toBeGreaterThanOrEqual(5);
  });

  it('a une decision par fichier', () => {
    expect(filesTouchingPrices()).toEqual(PRICE_FILES.map((f) => f.file).sort());
  });

  it('donne une raison avec chaque decision', () => {
    for (const f of PRICE_FILES) {
      expect(f.decisions.length, f.file).toBeGreaterThan(0);
      expect(f.why.length, f.file).toBeGreaterThan(20);
    }
  });

  it('aucun lecteur ne filtre sur une devise ecrite en dur', () => {
    // The drift this whole file exists to stop: five readers each carried their own
    // `currency: 'EUR'`, so the rule they all obeyed was written nowhere and named
    // nothing. A sixth would have been added the same way.
    const root = join(__dirname, '..');
    const offenders = PRICE_FILES.filter((f) => f.decisions.includes('reads-valuation-currency'))
      .map((f) => ({ file: f.file, source: readFileSync(join(root, f.file), 'utf8') }))
      .filter((f) => /currency:\s*'[A-Za-z]{3}'/.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  /**
   * The mirror of the test above, for the one decision where naming a currency would be
   * the defect rather than the fix: an erasure has to take the dollar rows too.
   */
  it('l effacement ne nomme aucune devise, sinon il laisserait une serie derriere lui', () => {
    const root = join(__dirname, '..');
    for (const f of PRICE_FILES.filter((x) => x.decisions.includes('deleted-regardless'))) {
      const source = readFileSync(join(root, f.file), 'utf8');
      expect(source, f.file).not.toMatch(/currency/);
    }
  });
});
