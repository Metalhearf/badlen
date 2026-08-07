import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { formatEur } from '../lib/format';
import { formatDate } from '../lib/prefs';
import { Money } from '../lib/privacy';
import { Button, DateField, TextField } from './ui';

interface BalanceRow {
  id: string;
  date: string;
  balance: string;
  currency: string;
}

/**
 * The dated balances of one account, and the two ways to repair one: its amount and its
 * date. Both are typed by hand and a balance entered on the wrong day used to be
 * permanent, which quietly moved a step of an account's history to a day it never had.
 *
 * Renders nothing when the account has no manual balance, which is the case of every
 * account valued from its held lines.
 */
export function BalanceHistory({
  accountId,
  onChanged,
}: {
  accountId: string;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['balances', accountId],
    queryFn: () => api.get<BalanceRow[]>(`/accounts/${accountId}/balances`),
  });

  const done = () => {
    setEditing(null);
    setError(null);
    void qc.invalidateQueries({ queryKey: ['balances', accountId] });
    onChanged();
  };
  const failed = (e: unknown) => setError(e instanceof ApiError ? e.message : t('errorFallback'));

  const save = useMutation({
    mutationFn: (row: BalanceRow) =>
      api.patch(`/accounts/${accountId}/balance/${row.id}`, {
        balance: amount.trim().replace(',', '.'),
        date,
      }),
    onSuccess: done,
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/accounts/${accountId}/balance/${id}`),
    onSuccess: done,
    onError: failed,
  });

  if (!data || data.length === 0) return null;

  const start = (row: BalanceRow) => {
    setError(null);
    setEditing(row.id);
    setAmount(row.balance);
    setDate(row.date.slice(0, 10));
  };
  const submit = (row: BalanceRow) => {
    setError(null);
    // The shape the API accepts: a signed amount with at most two decimals, and a day.
    if (!/^-?\d+(\.\d{1,2})?$/.test(amount.trim().replace(',', '.'))) {
      return setError(t('balances.badAmount'));
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(t('balances.badDate'));
    save.mutate(row);
  };

  return (
    <section className="mt-5 border-t border-line pt-4">
      <h3 className="text-sm font-medium">{t('balances.title')}</h3>
      <p className="mt-1 text-xs text-ink-faint">{t('balances.hint')}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-negative">
          {error}
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-2">
        {data.map((row) => (
          <li key={row.id} className="rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 text-sm">
            {editing === row.id ? (
              <div className="flex flex-col gap-2">
                <DateField
                  id={`bal-date-${row.id}`}
                  label={t('balances.date')}
                  value={date}
                  onChange={setDate}
                />
                <TextField
                  id={`bal-amount-${row.id}`}
                  label={t('balances.amount')}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={() => submit(row)} disabled={save.isPending}>
                    {t('save')}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              // Wrapping, and the date never broken inside itself: this list was written
              // for a dialog and now also sits on a page, where at 390px "07 août 2026"
              // was split over three lines to keep two buttons on the same one.
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="whitespace-nowrap tnum text-ink-soft">{formatDate(row.date)}</span>
                <span className="tnum">
                  <Money>{formatEur(row.balance)}</Money>
                </span>
                <span className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => start(row)}
                    className="-my-2 rounded-[var(--radius-sm)] px-2 py-3 text-xs text-ink-soft hover:bg-surface hover:text-ink"
                  >
                    {t('balances.edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove.mutate(row.id)}
                    disabled={remove.isPending}
                    className="-my-2 rounded-[var(--radius-sm)] px-2 py-3 text-xs text-ink-soft hover:bg-surface hover:text-negative"
                  >
                    {t('balances.delete')}
                  </button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
