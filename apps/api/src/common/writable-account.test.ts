// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { emptyDatabase } from './test-db';
import { AccountsService } from '../accounts/accounts.service';
import { TransactionsService } from '../transactions/transactions.service';
import { ImportService } from '../import/import.service';
import { LotsService } from '../positions/lots.service';

async function world() {
  const t = await emptyDatabase();
  await t.seed('User', [
    { id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x', isDemo: false },
  ]);
  await t.seed('Account', [
    {
      id: 'shut',
      userId: 'u1',
      name: 'Compte clos',
      type: 'checking',
      currency: 'EUR',
      archivedAt: new Date('2026-06-30'),
    },
  ]);
  await t.seed('Asset', [{ id: 'a1', userId: 'u1', kind: 'stock', name: 'Titre' }]);
  await t.seed('Holding', [{ id: 'h1', accountId: 'shut', assetId: 'a1', quantity: '1' }]);
  await t.seed('ManualBalance', [
    { id: 'b1', accountId: 'shut', date: new Date('2026-06-01'), balance: '10.00' },
  ]);
  await t.seed('Transaction', [
    {
      id: 't1',
      accountId: 'shut',
      date: new Date('2026-06-02'),
      amount: '-1.00',
      label: 'x',
      searchText: 'x',
      dedupHash: 't1',
    },
  ]);
  await t.seed('Trade', [
    {
      id: 'l1',
      userId: 'u1',
      accountId: 'shut',
      assetId: 'a1',
      date: new Date('2026-06-02'),
      side: 'buy',
      quantity: '1',
      unitPrice: '1',
      amount: '1',
    },
  ]);
  const accounts = new AccountsService(
    t.db,
    ...(Array(7).fill(undefined) as [never, never, never, never, never, never, never]),
  );
  const transactions = new TransactionsService(t.db);
  return {
    t,
    accounts,
    transactions,
    imports: new ImportService(t.db, transactions),
    lots: new LotsService(t.db),
  };
}

describe('the state machine audit of 2026-11-10: an archived account takes nothing', () => {
  it('refuses every door that writes into it, and changes no row', async () => {
    const { t, accounts, transactions, imports, lots } = await world();
    const tables = ['Account', 'Holding', 'ManualBalance', 'Transaction', 'Trade'] as const;
    const dump = async () =>
      JSON.stringify(
        await Promise.all(tables.map((table) => t.sql(`SELECT * FROM "${table}" ORDER BY id`))),
      );
    const before = await dump();
    const line = { date: '2026-07-01', amount: '-5.00', currency: 'EUR', label: 'y' };
    const doors: [string, () => Promise<unknown>][] = [
      ['balance', () => accounts.addBalance('u1', 'shut', { balance: '1' })],
      ['balance edit', () => accounts.updateBalance('u1', 'shut', 'b1', { balance: '2' })],
      ['balance delete', () => accounts.removeBalance('u1', 'shut', 'b1')],
      ['wallet sync', () => accounts.sync('u1', 'shut')],
      ['line', () => accounts.addHolding('u1', 'shut', { isin: 'FR0000000000' } as never)],
      ['crypto line', () => accounts.addCryptoHolding('u1', 'shut', { symbol: 'X' } as never)],
      ['line edit', () => accounts.updateHolding('u1', 'shut', 'h1', { quantity: '2' })],
      ['line delete', () => accounts.removeHolding('u1', 'shut', 'h1')],
      ['orphan order', () => accounts.removeOrphanLot('u1', 'shut', 'l1')],
      ['operation', () => transactions.create('u1', { ...line, accountId: 'shut' } as never)],
      ['operation edit', () => transactions.update('u1', 't1', { label: 'z' })],
      ['operation delete', () => transactions.remove('u1', 't1')],
      ['import', () => imports.importCanonical('u1', 'shut', [line])],
      ['statement', () => imports.commit('u1', 'shut', [line] as never)],
      ['order', () => lots.create('u1', 'h1', { side: 'buy', quantity: '1' } as never)],
      ['order edit', () => lots.update('u1', 'h1', 'l1', {} as never)],
      ['order delete', () => lots.remove('u1', 'h1', 'l1')],
    ];
    for (const [door, write] of doors) {
      await expect(write(), door).rejects.toMatchObject({ status: 409 });
    }
    expect(await dump()).toBe(before);
  });

  it('files none of its operations when every operation is categorized at once', async () => {
    const { t, accounts, transactions } = await world();
    await t.seed('Category', [{ id: 'c1', userId: 'u1', name: 'Courses' }]);
    await t.seed('CategoryRule', [{ id: 'r1', userId: 'u1', pattern: 'x', categoryId: 'c1' }]);
    await accounts.patch('u1', 'shut', { archived: false } as never);
    const { stamp } = (await transactions.previewAutoCategorize('u1'))[0]!;
    await accounts.patch('u1', 'shut', { archived: true } as never);

    expect(await transactions.previewAutoCategorize('u1')).toEqual([]);
    expect(await transactions.autoCategorize('u1')).toMatchObject({ scanned: 0, categorized: 0 });
    expect(
      await transactions.applyAutoCategorize('u1', [{ id: 't1', categoryId: 'c1', stamp }]),
    ).toEqual({ categorized: 0, stale: 1 });
    expect(await t.sql('SELECT "categoryId" FROM "Transaction"')).toEqual([{ categoryId: null }]);
  });

  it('stays open to reactivation, after which it takes a balance again', async () => {
    const { t, accounts } = await world();
    await accounts.patch('u1', 'shut', { archived: false } as never);
    await accounts.addBalance('u1', 'shut', { balance: '1' });
    expect(await t.db.orm.public.ManualBalance.all()).toHaveLength(2);
  });
});
