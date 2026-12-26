import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BigNumber } from '@prisma/orm-postgres/runtime';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AccountsService } from './accounts.service';

/** Giving a wallet typed by hand an address, and taking it back. No chain is ever asked. */

const USER = 'user-1';
const BTC_ADDRESS = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const ETH_ADDRESS = '0x00000000219ab540356cBB839Cbe05303d7705Fa';

async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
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
  await db.seed('Asset', [
    { id: 'asset-btc', userId: USER, kind: 'crypto', ticker: 'BTC', name: 'BTC', currency: 'EUR' },
  ]);
  await db.seed('Holding', [
    {
      id: 'h-btc',
      accountId: 'acc-hand',
      assetId: 'asset-btc',
      quantity: '0.5',
      entryDate: new Date('2024-01-01T00:00:00.000Z'),
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
    },
  ]);
  await db.seed('PriceHistory', [
    {
      id: 'p-old',
      assetId: 'asset-btc',
      date: new Date('2024-06-01T00:00:00.000Z'),
      price: '60000',
      currency: 'EUR',
    },
  ]);
  await db.seed('NetWorthSnapshot', [
    {
      id: 's-old',
      userId: USER,
      date: new Date('2024-06-01T00:00:00.000Z'),
      gross: '30000',
      liabilities: '0',
      net: '30000',
    },
  ]);
  return db;
}

function service(db: TestDatabase, quantity = '0.6') {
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
    db.db,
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

/** Every decimal column as its digits, the way a reader compares figures. */
function plain<T extends object>(row: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v instanceof BigNumber ? v.toFixed() : v]),
  );
}

const account = async (db: TestDatabase, id: string) =>
  (await db.db.orm.public.Account.where({ id }).first())!;
const holdings = async (db: TestDatabase) =>
  (await db.db.orm.public.Holding.orderBy((h) => h.createdAt.asc()).all()).map(plain);
const prices = async (db: TestDatabase) => (await db.db.orm.public.PriceHistory.all()).map(plain);

describe('PUT /accounts/:id/address', () => {
  it('reads the chain from now on and keeps the line, its start and its past', async () => {
    const db = await world();
    const { svc, btc } = service(db);

    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: ` ${BTC_ADDRESS} ` });

    expect(btc.getBalance).toHaveBeenCalledWith(BTC_ADDRESS);
    expect(await account(db, 'acc-hand')).toMatchObject({
      name: 'Froid',
      syncMode: 'connector',
      connectorMeta: { chain: 'BTC', address: BTC_ADDRESS },
    });
    // The same line, not a twin: its entry day is where the curve starts.
    const lines = (await holdings(db)).filter((h) => h.accountId === 'acc-hand');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 'h-btc', quantity: '0.6' });
    expect(lines[0]!.entryDate).toEqual(new Date('2024-01-01T00:00:00.000Z'));
    const assets = await db.db.orm.public.Asset.all();
    expect(assets).toHaveLength(1);
    expect(assets[0]!.coingeckoId).toBe('bitcoin');
    // What was recorded stays as recorded; the read adds today's price beside it.
    const recorded = await prices(db);
    expect(recorded.find((p) => p.id === 'p-old')).toMatchObject({ price: '60000' });
    expect(recorded).toHaveLength(2);
    expect((await db.db.orm.public.NetWorthSnapshot.all()).map(plain)).toEqual([
      expect.objectContaining({ id: 's-old', net: '30000' }),
    ]);
  });

  it('merges two typed lines of the coin into the oldest one', async () => {
    const db = await world();
    await db.seed('Holding', [
      {
        id: 'h-btc-2',
        accountId: 'acc-hand',
        assetId: 'asset-btc',
        quantity: '0.1',
        createdAt: new Date('2025-01-01T00:00:00.000Z'),
      },
    ]);
    await service(db).svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });
    expect((await holdings(db)).map((h) => h.id)).toEqual(['h-btc']);
  });

  it('refuses an address of the wrong shape before writing or asking anything', async () => {
    const db = await world();
    const { svc, btc } = service(db);
    await expect(
      svc.linkAddress(USER, 'acc-hand', { chain: 'ETH', address: BTC_ADDRESS }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(btc.getBalance).not.toHaveBeenCalled();
    expect((await account(db, 'acc-hand')).connectorMeta).toBeNull();
  });

  it('refuses an address another wallet already reads, whatever its case', async () => {
    const db = await world();
    const { svc } = service(db);
    const refused = svc.linkAddress(USER, 'acc-hand', {
      chain: 'ETH',
      address: ETH_ADDRESS.toLowerCase(),
    });
    await expect(refused).rejects.toBeInstanceOf(ConflictException);
    await expect(refused).rejects.toThrow('Lu');
    expect((await account(db, 'acc-hand')).connectorMeta).toBeNull();
  });

  it('refuses the same address at creation too', async () => {
    const db = await world();
    await expect(
      service(db).svc.create(USER, {
        name: 'Encore',
        type: 'crypto_wallet',
        chain: 'ETH',
        address: ETH_ADDRESS,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await db.db.orm.public.Account.all()).toHaveLength(3);
  });

  /**
   * Regression: a key without `accounts:read` could tell, with no write,
   * whether the reader already watches a candidate address, from a 409 against a create.
   */
  it('answers a caller that may not read the accounts the same whether the address is watched or not', async () => {
    const answers: string[] = [];
    for (const address of [ETH_ADDRESS, '0x52908400098527886E0F7030069857D2E4169EE7']) {
      const db = await world();
      const refused = service(db).svc.create(
        USER,
        { name: 'Encore', type: 'crypto_wallet', chain: 'ETH', address },
        false,
      );
      await expect(refused).rejects.toBeInstanceOf(ForbiddenException);
      answers.push(
        await refused.then(
          () => '',
          (e: Error) => e.message,
        ),
      );
      expect(await db.db.orm.public.Account.all()).toHaveLength(3);
    }
    expect(answers[0]).toBe(answers[1]);
  });

  it('is a wallet thing only', async () => {
    const db = await world();
    await expect(
      service(db).svc.linkAddress(USER, 'acc-pea', { chain: 'BTC', address: BTC_ADDRESS }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps the address when the chain is down, for the next sync to read', async () => {
    const db = await world();
    const { svc, btc } = service(db);
    btc.getBalance.mockRejectedValue(new ServiceUnavailableException('down'));
    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });
    expect((await account(db, 'acc-hand')).syncMode).toBe('connector');
    expect((await holdings(db))[0]).toMatchObject({ id: 'h-btc', quantity: '0.5' });
  });
});

describe('DELETE /accounts/:id/address', () => {
  it('goes back to lines typed by hand, holding what the last read found', async () => {
    const db = await world();
    const { svc } = service(db);
    await svc.linkAddress(USER, 'acc-hand', { chain: 'BTC', address: BTC_ADDRESS });

    await svc.unlinkAddress(USER, 'acc-hand');

    expect((await account(db, 'acc-hand')).syncMode).toBe('manual');
    expect(await holdings(db)).toEqual([expect.objectContaining({ id: 'h-btc', quantity: '0.6' })]);
    expect(await prices(db)).toHaveLength(2);
    await expect(svc.sync(USER, 'acc-hand')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a wallet that reads no address', async () => {
    const db = await world();
    await expect(service(db).svc.unlinkAddress(USER, 'acc-hand')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
