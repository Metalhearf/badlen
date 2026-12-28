import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { CashMovement, LotMovement, MovementMonth } from '../../../lib/movements';
import { NO_FILTERS } from '../../../lib/transactionFilters';
import { useMovementFilter } from './useMovementFilter';

// The Mouvements tab ignored the account, category and "uncategorized" filters its bar draws.
const cash = (id: string, accountId: string, categoryId: string | null): CashMovement => ({
  kind: 'transaction',
  id,
  date: '2026-08-12',
  label: id,
  amount: '-10.00',
  type: null,
  accountId,
  accountName: accountId,
  categoryId,
  categoryName: categoryId,
  currency: 'EUR',
});
const order: LotMovement = {
  kind: 'lot',
  id: 'lot-1',
  date: '2026-08-10',
  label: 'MSCI World',
  amount: '250.00',
  accountId: 'pea',
  accountName: 'PEA',
  side: 'buy',
  quantity: '2',
  unitPrice: '125',
  fee: null,
  holdingId: 'h-1',
  perfSince: null,
};
const months: MovementMonth[] = [
  {
    month: '2026-08',
    movements: [
      cash('resto', 'checking', 'food-out'),
      cash('market', 'checking', 'food-in'),
      cash('misc', 'savings', null),
      order,
    ],
    cashNet: null,
    invested: null,
    onDeletedLines: null,
    earned: null,
  },
];
const categories = [
  { id: 'food', parentId: null },
  { id: 'food-out', parentId: 'food' },
  { id: 'food-in', parentId: 'food' },
];

const ids = (result: { current: ReturnType<typeof useMovementFilter> }) =>
  result.current.months.flatMap((m) => m.movements.map((it) => it.id));

describe('useMovementFilter', () => {
  it('narrows to one account', () => {
    const { result } = renderHook(() => useMovementFilter(months, categories));
    act(() => result.current.setFilters({ ...NO_FILTERS, accountId: 'savings' }));
    expect(ids(result)).toEqual(['misc']);
  });

  it('brings the sub-categories of a parent and leaves orders out', () => {
    const { result } = renderHook(() => useMovementFilter(months, categories));
    act(() => result.current.setFilters({ ...NO_FILTERS, categoryId: 'food' }));
    expect(ids(result)).toEqual(['resto', 'market']);
  });

  it('keeps one sub-category alone', () => {
    const { result } = renderHook(() => useMovementFilter(months, categories));
    act(() => result.current.setFilters({ ...NO_FILTERS, categoryId: 'food-out' }));
    expect(ids(result)).toEqual(['resto']);
  });

  it('keeps the cash flows nothing files', () => {
    const { result } = renderHook(() => useMovementFilter(months, categories));
    act(() => result.current.setFilters({ ...NO_FILTERS, uncategorized: true }));
    expect(ids(result)).toEqual(['misc']);
  });
});
