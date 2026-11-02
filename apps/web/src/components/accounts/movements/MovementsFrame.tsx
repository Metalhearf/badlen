import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../../../lib/api';
import { qk } from '../../../lib/queryKeys';
import { holdsLines, LINE_FORM, type AccountRow } from '../../../lib/accounts';
import type { PositionsData } from '../../../lib/positions';
import {
  filtersToParams,
  NO_FILTERS,
  type TransactionFilters,
} from '../../../lib/transactionFilters';
import { Button } from '../../ui';
import { IconFileUp, IconList, IconPlus } from '../../icons';
import { TransactionSearchBar } from '../../TransactionSearchBar';
import { ACCOUNTS_OPERATIONS_PATH } from '../../../lib/wealthAddress';
import { AddLotDialog, type LineHome } from '../AddLotDialog';

interface AccountChoice {
  id: string;
  name: string;
  archived: boolean;
}
interface CategoryChoice {
  id: string;
  name: string;
  parentId: string | null;
}

/**
 * The row of controls above the list, and the dialog one of them opens, around whatever the
 * list is doing.
 *
 * A frame rather than a line inside the list, because the list has four states: refused,
 * loading, empty, and a run of months, and neither control belongs to any of them: the
 * way out to the ledger is decided by the perimeter being one compte, and the way to record
 * an order by that compte being able to hold lines. Written inside the last state they
 * would have been missing from the three a reader needs them in most, an empty PEA first
 * among them.
 */
export function MovementsFrame({
  accounts,
  filters,
  onFilters,
  accountChoices,
  categories,
  children,
}: {
  accounts: AccountRow[];
  filters: TransactionFilters;
  onFilters: (next: TransactionFilters) => void;
  accountChoices: AccountChoice[];
  categories: CategoryChoice[];
  children: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const [addingOrder, setAddingOrder] = useState(false);

  /** The account this tab is about, when it is about one: what the ledger can filter on. */
  const onlyAccount = accounts.length === 1 ? accounts[0]!.id : null;

  /**
   * The accounts of this perimeter a dated order can even be about. A livret carries a
   * balance and never an order, and a closed account is read and not written.
   */
  const lineAccounts = useMemo(
    () => accounts.filter((it) => holdsLines(it.type) && !it.archived),
    [accounts],
  );

  /**
   * The lines an order could land on, from the answer the Lignes tab already holds in the
   * cache. Asked for only where an order is possible.
   */
  const { data: positions, isLoading: linesLoading } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
    enabled: lineAccounts.length > 0,
  });
  const lines = useMemo(() => {
    const held = new Set(lineAccounts.map((it) => it.id));
    return (positions?.positions ?? []).filter((it) => held.has(it.accountId));
  }, [positions, lineAccounts]);

  // Where a line is created, for a perimeter that holds none yet: the form the Lignes tab
  // of that same account ends on, so there is one place in the product that creates a line.
  const homes = useMemo<LineHome[]>(
    () =>
      lineAccounts.map((it) => ({
        id: it.id,
        name: it.name,
        path: `/ajouter/${LINE_FORM[it.type]}?account=${it.id}`,
      })),
    [lineAccounts],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* The ledger's own bar, on this perimeter: same component, same questions, minus
          the one the perimeter already answers. */}
      <TransactionSearchBar
        filters={filters}
        onChange={onFilters}
        accounts={accountChoices}
        categories={categories}
        withAccount={accounts.length > 1}
      />
      {(onlyAccount !== null || lineAccounts.length > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          {/* The same movements read the other way, for the one perimeter the ledger of
              operations can be narrowed to. Drawn on a compte and not on a category, because
              that list filters on one account and holds no shape for several: a link from a
              category would land on every operation the reader owns while promising the
              category's own, which is worse than no link. It is a way out and not a way in, so
              it is a link and never the tab's content: what is under it here is the three
              natures of this account, and what is over there is the one nature that can be
              searched, filtered and categorised. */}
          {onlyAccount && (
            <Link
              /* Through the codec that page reads its address with, rather than by spelling
                 the parameter here: a second copy of the slug is a second place for it to go
                 stale, and the ledger would answer an unfiltered list without saying so. */
              to={`${ACCOUNTS_OPERATIONS_PATH}?${filtersToParams(
                { ...NO_FILTERS, accountId: onlyAccount },
                new URLSearchParams(),
              )}`}
              className="inline-flex w-fit items-center gap-1.5 text-sm text-brand underline-offset-2 hover:underline pointer-coarse:min-h-9"
            >
              <IconList aria-hidden width={16} height={16} className="shrink-0" />
              {t('accounts.movements.allOperations')}
            </Link>
          )}
          {onlyAccount && !accounts[0]!.archived && (
            <Link
              to={`/ajouter/releve?account=${onlyAccount}`}
              className="inline-flex w-fit items-center gap-1.5 text-sm text-brand underline-offset-2 hover:underline pointer-coarse:min-h-9"
            >
              <IconFileUp aria-hidden width={16} height={16} className="shrink-0" />
              {t('accounts.movements.importStatement')}
            </Link>
          )}
          {/* `ml-auto` and not a `justify-between` on the row: the way out beside it is drawn
              on a compte and not on a category, and a row of one control would otherwise put
              this button where the link is missing from. */}
          {lineAccounts.length > 0 && (
            <Button size="sm" className="ml-auto" onClick={() => setAddingOrder(true)}>
              <IconPlus width={16} height={16} />
              {t('accounts.movements.order.open')}
            </Button>
          )}
        </div>
      )}
      {children}
      {addingOrder && (
        <AddLotDialog
          lines={lines}
          homes={homes}
          loading={linesLoading}
          // The security alone tells two rows apart on a compte; across a category it does
          // not, and the account is what separates two lines of the same World fund.
          namesAccount={lineAccounts.length > 1}
          onClose={() => setAddingOrder(false)}
        />
      )}
    </div>
  );
}
