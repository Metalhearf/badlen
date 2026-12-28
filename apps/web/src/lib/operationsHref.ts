import { periodBounds, type Period } from './period';
import { filtersToParams, NO_FILTERS, type TransactionFilters } from './transactionFilters';
import { ACCOUNTS_OPERATIONS_PATH } from './wealthAddress';

/** The ledger of operations, opened on exactly these filters. */
export const operationsListHref = (filters: Partial<TransactionFilters>): string =>
  `${ACCOUNTS_OPERATIONS_PATH}?${filtersToParams({ ...NO_FILTERS, ...filters }, new URLSearchParams())}`;

/**
 * The ledger of operations over this period, narrowed to the spending slices given. Operations
 * are dated by the day, so the first whole day from the ring's starting instant holds the same ones.
 */
export function operationsHref(period: Period, slices: string[]): string {
  const { from, to } = periodBounds(period);
  const DAY = 86_400_000;
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
  return operationsListHref({
    spending: slices.join(','),
    from: day(from && new Date(Math.ceil(from.getTime() / DAY) * DAY)),
    to: day(to),
  });
}
