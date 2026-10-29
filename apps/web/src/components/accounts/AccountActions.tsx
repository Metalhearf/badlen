import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { Button, Card, DateField, Refusal, SectionTitle } from '../ui';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import { STATIC_DEMO } from '../../demo/staticDemo';

/**
 * What can be done to the account itself, as opposed to what it holds: close it, delete it,
 * and, on a wallet read off a chain, fetch what it holds again. Together in one card at the
 * end of the account's own tab rather than on its heading, because all three act on the
 * envelope rather than on the money in it and one of them cannot be undone.
 *
 * Nothing here navigates. `Accounts` already sends an id it cannot find to the category,
 * and a category with nothing left in it to the list of categories; a second answer
 * written here would be the same rule kept in two places.
 */
export function AccountActions({
  account,
  onChanged,
}: {
  account: AccountRow;
  /** Everything a write here moves, expired by the tab that knows the whole list. */
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const [confirming, setConfirming] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fallback = (e: unknown, other: string) => (e instanceof ApiError ? e.message : other);

  // A refresh whose source is down answers 503 naming it, and that answer has to reach the
  // reader: a button that spins while nothing changes reads as "your figures are current".
  const syncMut = useMutation({
    mutationFn: () => {
      setSyncError(null);
      return api.post(`/accounts/${account.id}/sync`);
    },
    onSuccess: onChanged,
    onError: (e) => setSyncError(fallback(e, t('common:actionError'))),
  });

  const archiveMut = useMutation({
    mutationFn: () => api.patch(`/accounts/${account.id}`, { archived: !account.archived }),
    onSuccess: onChanged,
  });
  // The click is rarely the day the account really closed, and the timeline dates the
  // closure (or the sale of a property) on this one.
  const [closedOn, setClosedOn] = useState(account.archivedAt ?? '');
  const closedOnMut = useMutation({
    mutationFn: (day: string) => api.patch(`/accounts/${account.id}`, { archivedAt: day }),
    onSuccess: onChanged,
  });

  const deleteMut = useMutation({
    mutationFn: () => {
      setDeleteError(null);
      return api.del(`/accounts/${account.id}`);
    },
    onSuccess: () => {
      setConfirming(false);
      onChanged();
    },
    onError: (e) => setDeleteError(fallback(e, t('common:actionError'))),
  });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle
          title={t('accounts.manage.title')}
          info={t('accounts.manage.hint')}
          size="sm"
        />
        <div className="flex flex-wrap gap-2">
          {/* Only on a wallet read off a chain: this button asks a blockchain what the
              address holds now. Everywhere else the same route only re-prices lines
              somebody typed, and the button that does that already sits on the line it
              qualifies, next to the date that says the price is old. */}
          {account.type === 'crypto_wallet' && !account.archived && !STATIC_DEMO && (
            <Button variant="outline" onClick={() => syncMut.mutate()} disabled={syncMut.isPending}>
              {syncMut.isPending ? t('accounts.manage.syncing') : t('accounts.manage.sync')}
            </Button>
          )}
          {/* One button that flips rather than two, and its label is where a reader
              reads the account's state: the same bargain the row of the older table
              struck, and the reason no badge is repeated here. */}
          <Button
            variant="outline"
            onClick={() => archiveMut.mutate()}
            disabled={archiveMut.isPending}
          >
            {account.archived ? t('accounts.manage.unarchive') : t('accounts.manage.archive')}
          </Button>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            {t('accounts.manage.delete')}
          </Button>
        </div>
      </div>

      {account.archived && (
        <div className="mt-4 max-w-56">
          <DateField
            id={`closed-on-${account.id}`}
            label={t('accounts.manage.closedOn')}
            info={t('accounts.manage.closedOnHint')}
            value={closedOn}
            onChange={setClosedOn}
            onBlur={() => {
              if (closedOn && closedOn !== account.archivedAt) closedOnMut.mutate(closedOn);
            }}
          />
          {closedOnMut.isError && (
            <Refusal className="mt-2">
              {fallback(closedOnMut.error, t('common:actionError'))}
            </Refusal>
          )}
        </div>
      )}

      {syncError && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {syncError}
        </p>
      )}

      {/* The same dialog the operations list opens, with this screen's own question in
          it: what deletion means differs, what "is this really gone" looks like must not. */}
      {confirming && (
        <ConfirmDeleteDialog
          title={t('accounts.manage.deleteTitle')}
          name={account.name}
          bodySuffix={t('accounts.manage.deleteBody')}
          confirmLabel={t('accounts.manage.delete')}
          pendingLabel={t('accounts.manage.deleting')}
          error={deleteError}
          pending={deleteMut.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => deleteMut.mutate()}
        />
      )}
    </Card>
  );
}
