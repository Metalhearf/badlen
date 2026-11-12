// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { FakePrisma } from '../common/fake-prisma';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { EthService } from '../integrations/eth.service';
import { clearSourceRefusals } from '../integrations/http';
import { yahooSymbol } from '../positions/quote-refresh.service';
import { AccountsService } from './accounts.service';

/**
 * A watched Ethereum address synced through the real EthService and fetch layer, with
 * Moralis and the public RPC answered by a stubbed fetch: nothing leaves the machine.
 */

const ADDR_A = '0x' + 'a'.repeat(40);
const ADDR_B = '0x' + 'b'.repeat(40);
const FAKE_BTC_CONTRACT = '0xdead00000000000000000000000000000000beef';
const FAKE_ETH_CONTRACT = '0xdead00000000000000000000000000000000e7e7';

interface Token {
  symbol: string;
  name: string;
  balance: string;
  decimals: number;
  token_address: string;
  possible_spam?: boolean;
  native_token?: boolean;
}

const NATIVE: Token = {
  symbol: 'ETH',
  name: 'Ether',
  balance: '1000000000000000000',
  decimals: 18,
  token_address: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  native_token: true,
};
const USDC: Token = {
  symbol: 'USDC',
  name: 'USD Coin',
  balance: '250000000',
  decimals: 6,
  token_address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
};
const token = (symbol: string, units: string, address: string): Token => ({
  symbol,
  name: symbol,
  balance: units + '0'.repeat(18),
  decimals: 18,
  token_address: address,
  possible_spam: false,
});

type Answer = { status: number; headers?: Record<string, string>; body?: unknown };
let moralis: (key: string, url: URL) => Answer;
let sentWith: string[];

beforeEach(() => {
  clearSourceRefusals();
  sentWith = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (String(url).startsWith('https://deep-index.moralis.io/')) {
        const key = (init.headers as Record<string, string>)['X-API-Key']!;
        sentWith.push(key);
        const a = moralis(key, new URL(url));
        const body = a.body === undefined ? 'refused' : JSON.stringify(a.body);
        return new Response(body, { status: a.status, headers: a.headers });
      }
      // The keyless RPC: one ether at any address.
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0xde0b6b3a7640000' }));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearSourceRefusals();
});

function world() {
  const key = randomBytes(32).toString('base64');
  const config = { get: () => key, getOrThrow: () => key } as unknown as ConfigService;
  const secrets = new SecretCryptoService(config as never);
  const db = new FakePrisma();
  const reader = (user: string, account: string, address: string, moralisKey: string) => {
    db.seed('user', [{ id: user, email: `${user}@example.test`, role: 'user' }]);
    db.seed('account', [
      {
        id: account,
        userId: user,
        name: 'Wallet',
        type: 'crypto_wallet',
        currency: 'EUR',
        connectorMeta: { chain: 'ETH', address },
      },
    ]);
    db.seed('credential', [
      {
        id: `cred-${user}`,
        userId: user,
        provider: 'moralis',
        ...secrets.encrypt(moralisKey, secretContext.credential(user, 'moralis')),
      },
    ]);
  };
  const svc = new AccountsService(
    db.client(),
    secrets,
    null as never,
    new EthService(),
    { getCryptoPricesEur: async () => ({ ethereum: 3000, bitcoin: 90000 }) } as never,
    null as never,
    null as never,
    null as never,
  );
  const lines = (account: string) =>
    db
      .rows('holding')
      .filter((h) => h.accountId === account)
      .map((h) =>
        Object.assign({}, h, { asset: db.rows('asset').find((a) => a.id === h.assetId)! }),
      );
  return { db, svc, reader, lines };
}

describe('a Moralis failure on an ETH wallet sync', () => {
  it("keeps reader B's tokens and their cost basis when reader A's key was refused", async () => {
    const { db, svc, reader, lines } = world();
    reader('u-a', 'acc-a', ADDR_A, 'key-a');
    reader('u-b', 'acc-b', ADDR_B, 'key-b');
    moralis = (key) =>
      key === 'key-a'
        ? { status: 429, headers: { 'retry-after': '60' } }
        : { status: 200, body: { result: [NATIVE, USDC] } };

    await svc.sync('u-b', 'acc-b');
    const usdc = lines('acc-b').find((l) => l.asset.ticker === 'USDC')!;
    await db.client().holding.update({ where: { id: usdc.id }, data: { costBasis: '240.00' } });

    await expect(svc.sync('u-a', 'acc-a')).rejects.toBeInstanceOf(ServiceUnavailableException);
    sentWith = [];
    await svc.sync('u-b', 'acc-b');

    expect(sentWith).toEqual(['key-b']);
    expect(lines('acc-b').find((l) => l.asset.ticker === 'USDC')).toMatchObject({
      id: usdc.id,
      costBasis: '240.00',
    });
  });

  it.each<[string, Answer]>([
    ['a refusal', { status: 401 }],
    ['an outage', { status: 503 }],
    ['an answer that is not a token list', { status: 200, body: { result: 'nope' } }],
  ])('after %s, answers as an unavailable source and writes nothing', async (_, answer) => {
    const { db, svc, reader, lines } = world();
    reader('u-b', 'acc-b', ADDR_B, 'key-b');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-b', 'acc-b');
    const before = structuredClone(db.rows('holding'));

    moralis = () => answer;
    await expect(svc.sync('u-b', 'acc-b')).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(db.rows('holding')).toEqual(before);
    expect(
      lines('acc-b')
        .map((l) => l.asset.ticker)
        .sort(),
    ).toEqual(['ETH', 'USDC']);
  });
});

describe('a token named after a coin the reader holds', () => {
  it('is never quoted as the coin its ticker names', () => {
    const coin = { kind: 'crypto', ticker: 'BTC', coingeckoId: null };
    expect(yahooSymbol(coin)).toBe('BTC-EUR');
    expect(yahooSymbol({ ...coin, contract: `ETH:${FAKE_BTC_CONTRACT}` })).toBeNull();
  });

  it('files a non-native BTC and ETH as assets of their own, leaving bitcoin and ether alone', async () => {
    const { db, svc, reader, lines } = world();
    reader('u-c', 'acc-c', ADDR_A, 'key-c');
    db.seed('account', [
      { id: 'acc-btc', userId: 'u-c', name: 'Cold', type: 'crypto_wallet', currency: 'EUR' },
      { id: 'acc-exch', userId: 'u-c', name: 'Exchange', type: 'crypto_wallet', currency: 'EUR' },
    ]);
    db.seed('asset', [
      {
        id: 'asset-btc',
        userId: 'u-c',
        kind: 'crypto',
        ticker: 'BTC',
        name: 'Bitcoin',
        coingeckoId: 'bitcoin',
        currency: 'EUR',
      },
      // Typed by ticker on an exchange: no CoinGecko id, the widest net a symbol could fall in.
      {
        id: 'asset-sol',
        userId: 'u-c',
        kind: 'crypto',
        ticker: 'SOL',
        name: 'SOL',
        currency: 'EUR',
      },
    ]);
    db.seed('holding', [
      { id: 'h-btc', accountId: 'acc-btc', assetId: 'asset-btc', quantity: '0.05' },
      { id: 'h-sol', accountId: 'acc-exch', assetId: 'asset-sol', quantity: '3' },
    ]);
    moralis = () => ({
      status: 200,
      body: {
        result: [
          NATIVE,
          token('BTC', '1000', FAKE_BTC_CONTRACT),
          token('ETH', '500', FAKE_ETH_CONTRACT),
          token('SOL', '42', '0x' + '5'.repeat(40)),
        ],
      },
    });

    await svc.sync('u-c', 'acc-c');

    const held = lines('acc-c');
    expect(held.map((l) => l.assetId)).not.toContain('asset-btc');
    expect(held.map((l) => l.assetId)).not.toContain('asset-sol');
    const ether = held.filter((l) => l.asset.coingeckoId === 'ethereum');
    expect(ether).toHaveLength(1);
    expect(ether[0]!.quantity).toBe('1.000000000000000000');
    const fakes = held.filter((l) => l.asset.contract);
    expect(
      fakes.map((l) => [l.asset.ticker, l.asset.coingeckoId ?? null, l.asset.contract]),
    ).toEqual([
      ['BTC', null, `ETH:${FAKE_BTC_CONTRACT}`],
      ['ETH', null, `ETH:${FAKE_ETH_CONTRACT}`],
      ['SOL', null, `ETH:0x${'5'.repeat(40)}`],
    ]);
    expect(db.rows('holding').find((h) => h.id === 'h-btc')).toMatchObject({ quantity: '0.05' });
    expect(db.rows('holding').find((h) => h.id === 'h-sol')).toMatchObject({ quantity: '3' });

    // The next sync finds each token again by its contract, not a twin of it.
    const assets = db.rows('asset').length;
    await svc.sync('u-c', 'acc-c');
    expect(db.rows('asset')).toHaveLength(assets);
  });

  it('cuts the symbol and name a contract chose for its token to 64 characters', async () => {
    const { db, svc, reader } = world();
    reader('u-n', 'acc-n', ADDR_A, 'key-n');
    const loud = { ...token('S'.repeat(500), '1', FAKE_BTC_CONTRACT), name: 'N'.repeat(5000) };
    moralis = () => ({ status: 200, body: { result: [loud] } });

    await svc.sync('u-n', 'acc-n');

    expect(db.rows('asset').find((a) => a.contract)).toMatchObject({
      ticker: 'S'.repeat(64),
      name: 'N'.repeat(64),
    });
  });

  it('keeps the line and its cost basis of a token filed by its symbol before contracts were kept', async () => {
    const { db, svc, reader, lines } = world();
    reader('u-d', 'acc-d', ADDR_B, 'key-d');
    db.seed('account', [
      { id: 'acc-exch', userId: 'u-d', name: 'Exchange', type: 'crypto_wallet', currency: 'EUR' },
    ]);
    db.seed('asset', [
      {
        id: 'asset-usdc',
        userId: 'u-d',
        kind: 'crypto',
        ticker: 'USDC',
        name: 'USD Coin',
        currency: 'EUR',
      },
      {
        id: 'asset-dai',
        userId: 'u-d',
        kind: 'crypto',
        ticker: 'DAI',
        name: 'DAI',
        currency: 'EUR',
      },
    ]);
    db.seed('holding', [
      {
        id: 'h-usdc',
        accountId: 'acc-d',
        assetId: 'asset-usdc',
        quantity: '200',
        costBasis: '190',
      },
      // One asset shared with an exchange line, as the symbol lookup used to file it.
      { id: 'h-dai', accountId: 'acc-d', assetId: 'asset-dai', quantity: '10', costBasis: '9' },
      { id: 'h-dai-exch', accountId: 'acc-exch', assetId: 'asset-dai', quantity: '7' },
    ]);
    db.seed('trade', [
      {
        id: 'lot-dai',
        userId: 'u-d',
        accountId: 'acc-d',
        assetId: 'asset-dai',
        side: 'buy',
        quantity: '10',
      },
    ]);
    const DAI = token('DAI', '12', '0x6B175474E89094C44Da98b954EedeAC495271d0F');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC, DAI] } });

    await svc.sync('u-d', 'acc-d');

    const byTicker = new Map(lines('acc-d').map((l) => [l.asset.ticker, l]));
    expect(byTicker.get('USDC')).toMatchObject({
      id: 'h-usdc',
      assetId: 'asset-usdc',
      costBasis: '190',
    });
    expect(byTicker.get('USDC')!.asset.contract).toBe(`ETH:${USDC.token_address.toLowerCase()}`);
    expect(byTicker.get('DAI')).toMatchObject({ id: 'h-dai', costBasis: '9' });
    expect(byTicker.get('DAI')!.assetId).not.toBe('asset-dai');
    expect(db.rows('trade')[0]!.assetId).toBe(byTicker.get('DAI')!.assetId);
    expect(db.rows('holding').find((h) => h.id === 'h-dai-exch')).toMatchObject({
      assetId: 'asset-dai',
    });
    expect(db.rows('asset').find((a) => a.id === 'asset-dai')!.contract ?? null).toBeNull();
  });

  it('keeps the cost, lot and price of a token filed by its symbol in two watched wallets', async () => {
    const { db, svc, reader, lines } = world();
    reader('u-e', 'acc-w1', ADDR_A, 'key-e');
    db.seed('account', [
      {
        id: 'acc-w2',
        userId: 'u-e',
        name: 'Wallet 2',
        type: 'crypto_wallet',
        currency: 'EUR',
        connectorMeta: { chain: 'ETH', address: ADDR_B },
      },
    ]);
    db.seed('asset', [
      {
        id: 'asset-usdc',
        userId: 'u-e',
        kind: 'crypto',
        ticker: 'USDC',
        name: 'USD Coin',
        currency: 'EUR',
      },
    ]);
    db.seed('holding', [
      { id: 'h-w1', accountId: 'acc-w1', assetId: 'asset-usdc', quantity: '200', costBasis: '190' },
      { id: 'h-w2', accountId: 'acc-w2', assetId: 'asset-usdc', quantity: '300', costBasis: '295' },
    ]);
    db.seed('trade', [
      {
        id: 'lot-w1',
        userId: 'u-e',
        accountId: 'acc-w1',
        assetId: 'asset-usdc',
        side: 'buy',
        quantity: '200',
      },
      {
        id: 'lot-w2',
        userId: 'u-e',
        accountId: 'acc-w2',
        assetId: 'asset-usdc',
        side: 'buy',
        quantity: '300',
      },
    ]);
    db.seed('priceHistory', [
      {
        id: 'p-usdc',
        assetId: 'asset-usdc',
        date: new Date('2026-11-01'),
        price: '0.92',
        currency: 'EUR',
      },
    ]);
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });

    for (const acc of ['acc-w1', 'acc-w2', 'acc-w1', 'acc-w2']) await svc.sync('u-e', acc);

    for (const [acc, id, cost, lot] of [
      ['acc-w1', 'h-w1', '190', 'lot-w1'],
      ['acc-w2', 'h-w2', '295', 'lot-w2'],
    ]) {
      const line = lines(acc!).find((l) => l.asset.ticker === 'USDC')!;
      expect(line).toMatchObject({ id, costBasis: cost });
      expect(line.asset.contract).toBe(`ETH:${USDC.token_address.toLowerCase()}`);
      expect(db.rows('trade').find((t) => t.id === lot)!.assetId).toBe(line.assetId);
      expect(
        db
          .rows('priceHistory')
          .filter((p) => p.assetId === line.assetId)
          .map((p) => p.price),
      ).toContain('0.92');
    }
  });
});

describe('a lookalike of a token the reader typed by hand', () => {
  const LOOKALIKE = token('USDC', '1000000', '0xbad0' + '0'.repeat(32) + '5dc0');
  const typed = (ticker: string, quantity: string, costBasis: string, quote: string) => {
    const { db, svc, reader, lines } = world();
    reader('u-f', 'acc-f', ADDR_A, 'key-f');
    db.seed('asset', [
      { id: 'asset-typed', userId: 'u-f', kind: 'crypto', ticker, name: ticker, currency: 'EUR' },
    ]);
    db.seed('holding', [
      { id: 'h-typed', accountId: 'acc-f', assetId: 'asset-typed', quantity, costBasis },
    ]);
    db.seed('trade', [
      {
        id: 'lot-typed',
        userId: 'u-f',
        accountId: 'acc-f',
        assetId: 'asset-typed',
        side: 'buy',
        quantity,
      },
    ]);
    db.seed('priceHistory', [
      {
        id: 'p-typed',
        assetId: 'asset-typed',
        date: new Date('2026-11-01'),
        price: quote,
        currency: 'EUR',
      },
    ]);
    const stolen = (contract: string) => {
      const line = lines('acc-f').find((l) => l.asset.contract === `ETH:${contract}`)!;
      return {
        costBasis: line.costBasis ?? null,
        lots: db.rows('trade').filter((t) => t.assetId === line.assetId).length,
        prices: db.rows('priceHistory').filter((p) => p.assetId === line.assetId).length,
      };
    };
    return { svc, lines, stolen };
  };

  it('listed before the genuine token leaves the typed line on the genuine contract', async () => {
    const { svc, lines, stolen } = typed('USDC', '200', '190', '0.92');
    moralis = () => ({ status: 200, body: { result: [NATIVE, LOOKALIKE, USDC] } });

    await svc.sync('u-f', 'acc-f');

    const genuine = lines('acc-f').find((l) => l.id === 'h-typed')!;
    expect(genuine.asset.contract).toBe(`ETH:${USDC.token_address.toLowerCase()}`);
    expect(genuine).toMatchObject({ costBasis: '190', quantity: '250.000000' });
    expect(stolen(LOOKALIKE.token_address)).toEqual({ costBasis: null, lots: 0, prices: 0 });
  });

  it.each([
    ['a USDC alone', 'USDC', '200', '190', '0.92', LOOKALIKE],
    ['a token named BTC', 'BTC', '0.05', '3000', '90000', token('BTC', '1000', FAKE_BTC_CONTRACT)],
  ])(
    '%s never receives the typed line cost, lots or price',
    async (_, ticker, qty, cost, quote, fake) => {
      const { svc, stolen } = typed(ticker, qty, cost, quote);
      moralis = () => ({ status: 200, body: { result: [NATIVE, fake] } });

      await svc.sync('u-f', 'acc-f');

      expect(stolen(fake.token_address)).toEqual({ costBasis: null, lots: 0, prices: 0 });
    },
  );
});

describe('an empty token list for a wallet that holds lines', () => {
  const DAY = 86_400_000;
  const meta = (db: FakePrisma) =>
    db.rows('account').find((a) => a.id === 'acc-e')!.connectorMeta as Record<string, unknown>;

  afterEach(() => vi.useRealTimers());

  it('deletes nothing until a second empty answer comes a day after the first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { db, svc, reader, lines } = world();
    reader('u-e', 'acc-e', ADDR_A, 'key-e');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-e', 'acc-e');
    const before = structuredClone(db.rows('holding'));

    moralis = () => ({ status: 200, body: { result: [] } });
    await svc.sync('u-e', 'acc-e');
    const first = meta(db).emptySince;
    expect(first).toEqual(expect.any(String));
    vi.setSystemTime(Date.now() + DAY - 60_000);
    await svc.sync('u-e', 'acc-e');
    expect(db.rows('holding')).toEqual(before);
    expect(meta(db).emptySince).toBe(first);

    vi.setSystemTime(Date.now() + 60_000);
    await svc.sync('u-e', 'acc-e');
    expect(lines('acc-e')).toEqual([]);
    expect(meta(db)).not.toHaveProperty('emptySince');
    expect(meta(db)).toMatchObject({ chain: 'ETH', address: ADDR_A });
  });

  it('forgets the first empty answer once the source lists the wallet again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { db, svc, reader, lines } = world();
    reader('u-e', 'acc-e', ADDR_A, 'key-e');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-e', 'acc-e');

    moralis = () => ({ status: 200, body: { result: [] } });
    await svc.sync('u-e', 'acc-e');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-e', 'acc-e');
    expect(meta(db)).not.toHaveProperty('emptySince');

    vi.setSystemTime(Date.now() + 2 * DAY);
    moralis = () => ({ status: 200, body: { result: [] } });
    await svc.sync('u-e', 'acc-e');
    expect(lines('acc-e')).toHaveLength(2);
  });
});

describe('a Moralis answer over several pages', () => {
  const AIRDROP = token('AIRDROP1', '5', '0xa1a1' + '0'.repeat(36));

  it('follows the cursor and keeps the lines of the later pages', async () => {
    const { db, svc, reader, lines } = world();
    reader('u-g', 'acc-g', ADDR_A, 'key-g');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-g', 'acc-g');
    const usdc = lines('acc-g').find((l) => l.asset.ticker === 'USDC')!;
    await db.client().holding.update({ where: { id: usdc.id }, data: { costBasis: '190' } });

    sentWith = [];
    moralis = (_, url) =>
      url.searchParams.get('cursor') === 'next-page-token'
        ? { status: 200, body: { cursor: null, page_size: 2, result: [USDC] } }
        : {
            status: 200,
            body: { cursor: 'next-page-token', page_size: 2, result: [NATIVE, AIRDROP] },
          };
    await svc.sync('u-g', 'acc-g');

    expect(sentWith).toHaveLength(2);
    expect(lines('acc-g').find((l) => l.asset.ticker === 'USDC')).toMatchObject({
      id: usdc.id,
      costBasis: '190',
    });
  });

  it('that never ends answers as an unavailable source and writes nothing', async () => {
    const { db, svc, reader } = world();
    reader('u-g', 'acc-g', ADDR_A, 'key-g');
    moralis = () => ({ status: 200, body: { result: [NATIVE, USDC] } });
    await svc.sync('u-g', 'acc-g');
    const before = structuredClone(db.rows('holding'));

    moralis = () => ({ status: 200, body: { cursor: 'again', result: [NATIVE] } });
    await expect(svc.sync('u-g', 'acc-g')).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(db.rows('holding')).toEqual(before);
  });
});
