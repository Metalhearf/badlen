// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { FakePrisma } from './fake-prisma';
import { AccountsService } from '../accounts/accounts.service';
import { TransactionsService } from '../transactions/transactions.service';
import { ImportService } from '../import/import.service';
import { LotsService } from '../positions/lots.service';

function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: 'u1', isDemo: false }]);
  db.seed('account', [
    {
      id: 'shut',
      userId: 'u1',
      type: 'checking',
      currency: 'EUR',
      archivedAt: new Date('2026-06-30'),
    },
  ]);
  db.seed('holding', [{ id: 'h1', accountId: 'shut', assetId: 'a1', quantity: '1' }]);
  db.seed('manualBalance', [
    { id: 'b1', accountId: 'shut', date: new Date('2026-06-01'), balance: '10.00' },
  ]);
  db.seed('transaction', [
    { id: 't1', accountId: 'shut', date: new Date('2026-06-02'), amount: '-1.00', label: 'x' },
  ]);
  db.seed('trade', [{ id: 'l1', userId: 'u1', accountId: 'shut', assetId: 'a1' }]);
  db.seed('deletedTransaction', []);
  const prisma = db.client();
  const accounts = new AccountsService(
    prisma,
    ...(Array(7).fill(undefined) as [never, never, never, never, never, never, never]),
  );
  const transactions = new TransactionsService(prisma);
  return {
    db,
    accounts,
    transactions,
    imports: new ImportService(prisma, transactions),
    lots: new LotsService(prisma),
  };
}

describe('the state machine audit of 2026-11-10: an archived account takes nothing', () => {
  it('refuses every door that writes into it, and changes no row', async () => {
    const { db, accounts, transactions, imports, lots } = world();
    const tables = ['account', 'holding', 'manualBalance', 'transaction', 'trade'] as const;
    const dump = () => JSON.stringify(tables.map((t) => db.rows(t)));
    const before = dump();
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
    expect(dump()).toBe(before);
  });

  it('files none of its operations when every operation is categorized at once', async () => {
    const { db, accounts, transactions } = world();
    db.seed('category', [{ id: 'c1', userId: 'u1', name: 'Courses', kind: 'expense' }]);
    db.seed('categoryRule', [{ id: 'r1', userId: 'u1', pattern: 'x', categoryId: 'c1' }]);
    await accounts.patch('u1', 'shut', { archived: false } as never);
    const { stamp } = (await transactions.previewAutoCategorize('u1'))[0]!;
    await accounts.patch('u1', 'shut', { archived: true } as never);

    expect(await transactions.previewAutoCategorize('u1')).toEqual([]);
    expect(await transactions.autoCategorize('u1')).toMatchObject({ scanned: 0, categorized: 0 });
    expect(
      await transactions.applyAutoCategorize('u1', [{ id: 't1', categoryId: 'c1', stamp }]),
    ).toEqual({ categorized: 0, stale: 1 });
    expect(db.rows('transaction')[0]!.categoryId ?? null).toBeNull();
  });

  it('stays open to reactivation, after which it takes a balance again', async () => {
    const { db, accounts } = world();
    await accounts.patch('u1', 'shut', { archived: false } as never);
    await accounts.addBalance('u1', 'shut', { balance: '1' });
    expect(db.rows('manualBalance')).toHaveLength(2);
  });
});
