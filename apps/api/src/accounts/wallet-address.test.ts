import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsService } from './accounts.service';

/** Giving a wallet typed by hand an address, and taking it back. No chain is ever asked. */

const USER = 'user-1';
const BTC_ADDRESS = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const ETH_ADDRESS = '0x00000000219ab540356cBB839Cbe05303d7705Fa';

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', role: 'user' }]);
  db.seed('account', [
    { id: 'acc-hand', userId: USER, name: 'Froid', type: 'crypto_wallet', syncMode: 'manual' },
    {
      id: 'acc-read',
      userId: USER,
      name: 'Lu',
      type: 'crypto_wallet',
      syncMode: 'connector',
      connectorMeta: { chain: 'ETH', address: ETH_ADDRESS },
    },
    { id: 'acc-pea', userId: USER, name: 'PEA', type: 'pea', syncMode: 'manual' },
  ]);
  // A coin typed by ticker, as the manual form writes it: no CoinGecko id.
  db.seed('asset', [
    { id: 'asset-btc', userId: USER, kind: 'crypto', ticker: 'BTC', name: 'BTC', currency: 'EUR' },
  ]);
  db.seed('holding', [
    {
      id: 'h-btc',
      accountId: 'acc-hand',
      assetId: 'asset-btc',
      quantity: '0.5',
      entryDate: new Date('2024-01-01T00:00:00.000Z'),
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
    },
  ]);
  db.seed('priceHistory', [
    {
      id: 'p-old',
      assetId: 'asset-btc',
      date: new Date('2024-06-01T00:00:00.000Z'),
      price: '60000',
      currency: 'EUR',
    },
  ]);
  db.seed('netWorthSnapshot', [
    { id: 's-old', userId: USER, date: new Date('2024-06-01T00:00:00.000Z'), net: '30000' },
  ]);
  return db;
}

function service(db: FakePrisma, quantity = '0.6') {
  const btc = {
    getBalance: vi.fn().mockResolvedValue({
      chain: 'BTC',
      address: BTC_ADDRESS,
      source: 'test',
      balances: [{ symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', quantity }],
    }),
  };
  const price = { getCryptoPricesEur: vi.fn().mockResolvedValue({ bitcoin: 70000 }) };
  const svc = new AccountsService(
    db.client(),
    null as never,
    btc as never,
    null as never,
    price as never,
    null as never,
    null as never,
    null as never,
  );
  return { svc, btc };
}

const account = (db: FakePrisma, id: string) => db.rows('account').find((a) => a.id === id)!;

describe('PUT /accounts/:id/address', () => {
  it('reads the chain from now on and keeps the line, its start and its past', async () => {
    const db = world();
    const { svc, btc } = service(db);

    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: ` ${BTC_ADDRESS} ` });

    expect(btc.getBalance).toHaveBeenCalledWith(BTC_ADDRESS);
    expect(account(db, 'acc-hand')).toMatchObject({
      name: 'Froid',
      syncMode: 'connector',
      connectorMeta: { chain: 'BTC', address: BTC_ADDRESS },
    });
    // The same line, not a twin: its entry day is where the curve starts.
    const lines = db.rows('holding').filter((h) => h.accountId === 'acc-hand');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 'h-btc', quantity: '0.6' });
    expect(lines[0]!.entryDate).toEqual(new Date('2024-01-01T00:00:00.000Z'));
    expect(db.rows('asset')).toHaveLength(1);
    expect(db.rows('asset')[0]!.coingeckoId).toBe('bitcoin');
    // What was recorded stays as recorded; the read adds today's price beside it.
    const prices = db.rows('priceHistory');
    expect(prices.find((p) => p.id === 'p-old')).toMatchObject({ price: '60000' });
    expect(prices).toHaveLength(2);
    expect(db.rows('netWorthSnapshot')).toEqual([
      expect.objectContaining({ id: 's-old', net: '30000' }),
    ]);
  });

  it('merges two typed lines of the coin into the oldest one', async () => {
    const db = world();
    db.seed('holding', [
      {
        id: 'h-btc-2',
        accountId: 'acc-hand',
        assetId: 'asset-btc',
        quantity: '0.1',
        createdAt: new Date('2025-01-01T00:00:00.000Z'),
      },
    ]);
    await service(db).svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });
    expect(db.rows('holding').map((h) => h.id)).toEqual(['h-btc']);
  });

  it('refuses an address of the wrong shape before writing or asking anything', async () => {
    const db = world();
    const { svc, btc } = service(db);
    await expect(
      svc.linkAddress(USER, 'acc-hand', { chain: 'ETH', address: BTC_ADDRESS }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(btc.getBalance).not.toHaveBeenCalled();
    expect(account(db, 'acc-hand').connectorMeta).toBeUndefined();
  });

  it('refuses an address another wallet already reads, whatever its case', async () => {
    const db = world();
    const { svc } = service(db);
    const refused = svc.linkAddress(USER, 'acc-hand', {
      chain: 'ETH',
      address: ETH_ADDRESS.toLowerCase(),
    });
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    await expect(refused).rejects.toThrow('Lu');
    expect(account(db, 'acc-hand').connectorMeta).toBeUndefined();
  });

  it('refuses the same address at creation too', async () => {
    const db = world();
    await expect(
      service(db).svc.create(USER, {
        name: 'Encore',
        type: 'crypto_wallet',
        chain: 'ETH',
        address: ETH_ADDRESS,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.rows('account')).toHaveLength(3);
  });

  it('names no wallet to a caller that may not read the accounts', async () => {
    const db = world();
    const refused = service(db).svc.create(
      USER,
      { name: 'Encore', type: 'crypto_wallet', chain: 'ETH', address: ETH_ADDRESS },
      false,
    );
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    await expect(refused).rejects.not.toThrow('Lu');
    expect(db.rows('account')).toHaveLength(3);
  });

  it('is a wallet thing only', async () => {
    const db = world();
    await expect(
      service(db).svc.linkAddress(USER, 'acc-pea', { chain: 'BTC', address: BTC_ADDRESS }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps the address when the chain is down, for the next sync to read', async () => {
    const db = world();
    const { svc, btc } = service(db);
    btc.getBalance.mockRejectedValue(new ServiceUnavailableException('down'));
    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });
    expect(account(db, 'acc-hand').syncMode).toBe('connector');
    expect(db.rows('holding')[0]).toMatchObject({ id: 'h-btc', quantity: '0.5' });
  });
});

describe('DELETE /accounts/:id/address', () => {
  it('goes back to lines typed by hand, holding what the last read found', async () => {
    const db = world();
    const { svc } = service(db);
    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });

    await svc.unlinkAddress(USER, 'acc-hand');

    expect(account(db, 'acc-hand').syncMode).toBe('manual');
    expect(db.rows('holding')).toEqual([expect.objectContaining({ id: 'h-btc', quantity: '0.6' })]);
    expect(db.rows('priceHistory')).toHaveLength(2);
    await expect(svc.sync(USER, 'acc-hand')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a wallet that reads no address', async () => {
    const db = world();
    await expect(service(db).svc.unlinkAddress(USER, 'acc-hand')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
