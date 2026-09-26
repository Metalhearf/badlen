import { useMemo, useState } from 'react';
import type { Movement, MovementMonth } from '../../../lib/movements';
import { NO_FILTERS, type TransactionFilters } from '../../../lib/transactionFilters';

/**
 * What the ledger of operations carries and this tab did not: a search and the filters,
 * over the perimeter the tab is about.
 *
 * Narrowed over the months already loaded rather than sent to the route: this list is a
 * calendar of three natures and the route answers it as a whole, so filtering server-side
 * would mean teaching it three filters it has no column for. What a reader does with it is
 * find a row among the ones on screen, and the count under the list still says how many of
 * the perimeter's movements are loaded at all.
 */
export function useMovementFilter(allMonths: MovementMonth[]) {
  const [filters, setFilters] = useState<TransactionFilters>(NO_FILTERS);
  const months = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const keep = (row: Movement) => {
      const label = row.kind === 'balance' ? row.accountName : (row.label ?? '');
      if (q && !label.toLowerCase().includes(q)) return false;
      if (filters.from && row.date < filters.from) return false;
      if (filters.to && row.date > filters.to) return false;
      if (filters.direction) {
        // A purchase is money leaving the pocket even though the column stores it
        // unsigned, which is why the side decides rather than the sign.
        const outgoing = row.kind === 'lot' ? row.side === 'buy' : Number(row.amount) < 0;
        if (filters.direction === 'in' && outgoing) return false;
        if (filters.direction === 'out' && !outgoing) return false;
      }
      return true;
    };
    return allMonths
      .map((m) => ({ ...m, movements: m.movements.filter(keep) }))
      .filter((m) => m.movements.length > 0);
  }, [allMonths, filters]);
  const shown = months.reduce((n, m) => n + m.movements.length, 0);
  return { filters, setFilters, months, shown };
}
