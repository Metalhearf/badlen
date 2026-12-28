import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { activeLocale, formatEur } from '../lib/format';
import { formatDate } from '../lib/preferences';
import { Money } from '../lib/privacy';
import { IconCaretUp, IconEdit, IconTrash } from './icons';
import { RowIconButton } from './RowIconButton';
import { InfoDot } from './HoverCard';
import { Button, DateField, LoadMore, SectionTitle, TextField, useLot } from './ui';
import { decimalInput } from '../lib/decimal';

/** The amount owed, as the value it subtracts: negative whichever sign it was stored with. */
function negated(balance: string): string {
  const owed = balance.replace(/^-/, '');
  return Number(owed) === 0 ? owed : `-${owed}`;
}

interface BalanceRow {
  id: string;
  date: string;
  balance: string;
  currency: string;
}

/**
 * The dated balances of one account, and the two ways to repair one: its amount and its
 * date. Both are typed by hand, and a balance entered on the wrong day would otherwise be
 * permanent.
 *
 * Renders nothing when the account has no manual balance, which is the case of every
 * account valued from its held lines.
 *
 * The bin asks before it writes: a word could just about carry a deletion on the first
 * click, a silent glyph cannot.
 */
export function BalanceHistory({
  accountId,
  onChanged,
  heading,
  liability = false,
  foldable = false,
}: {
  accountId: string;
  onChanged: () => void;
  /**
   * What this run of balances is called, when the caller knows something the rows do not:
   * on an envelope these same rows are the cash of the account rather than the account.
   */
  heading?: { title: string; hint: string };
  /**
   * Written with the sign the header gives the account's value: a debt is typed and stored
   * as the amount owed, and listed under a negative total as a positive one it read as a
   * credit. Only the listing changes; the edit field keeps the stored amount.
   */
  liability?: boolean;
  /**
   * Closed behind its title and the number of balances it holds. Where the account's whole
   * tab is this list, an automatic feed writes one balance a week and the list would be
   * most of the page.
   */
  foldable?: boolean;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** The row whose deletion is waiting for a second click. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);

  const { data } = useQuery({
    queryKey: qk.balances(accountId),
    queryFn: () => api.get<BalanceRow[]>(`/accounts/${accountId}/balances`),
  });

  const done = () => {
    setEditing(null);
    setConfirming(null);
    setError(null);
    void qc.invalidateQueries({ queryKey: qk.balances(accountId) });
    onChanged();
  };
  const failed = (e: unknown) =>
    setError(e instanceof ApiError ? e.message : t('common:actionError'));

  const save = useMutation({
    mutationFn: (row: BalanceRow) =>
      api.patch(`/accounts/${accountId}/balance/${row.id}`, {
        balance: decimalInput(amount, activeLocale()),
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

  const lot = useLot(data ?? []);
  if (!data || data.length === 0) return null;

  const start = (row: BalanceRow) => {
    setError(null);
    setConfirming(null);
    setEditing(row.id);
    setAmount(row.balance);
    setDate(row.date.slice(0, 10));
  };
  const submit = (row: BalanceRow) => {
    setError(null);
    // The shape the API accepts: a signed amount with at most two decimals, and a day.
    if (!/^-?\d+(\.\d{1,2})?$/.test(decimalInput(amount, activeLocale()) ?? '')) {
      return setError(t('balances.badAmount'));
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError(t('balances.badDate'));
    save.mutate(row);
  };

  const folded = foldable && !unfolded;
  const title = heading?.title ?? t('balances.title');

  return (
    <section className="mt-5 border-t border-line pt-4">
      {foldable ? (
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5">
            <h3 className="min-w-0 font-display text-base tracking-tight">
              <button
                type="button"
                aria-expanded={unfolded}
                onClick={() => setUnfolded((v) => !v)}
                className="flex items-center gap-2 rounded-[var(--radius-sm)] py-1 text-left pointer-coarse:min-h-9"
              >
                <span>
                  {title} <span className="tnum text-ink-faint">({data.length})</span>
                </span>
                <IconCaretUp
                  aria-hidden
                  width={14}
                  height={14}
                  className={unfolded ? 'shrink-0' : 'shrink-0 rotate-180'}
                />
              </button>
            </h3>
            <InfoDot text={heading?.hint ?? t('balances.hint')} title={title} />
          </span>
        </div>
      ) : (
        <SectionTitle
          title={title}
          info={heading?.hint ?? t('balances.hint')}
          level={3}
          size="sm"
        />
      )}
      {folded ? null : (
        <>
          {error && (
            <p role="alert" className="mt-2 text-sm text-negative">
              {error}
            </p>
          )}
          <ul className="mt-3 flex flex-col gap-2">
            {lot.shown.map((row) => (
              <li
                key={row.id}
                className="rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 text-sm"
              >
                {editing === row.id ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submit(row);
                    }}
                  >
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
                      <Button type="submit" busy={save.isPending}>
                        {t('save')}
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                        {t('cancel')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  // Wrapping, and the date never broken inside itself: this list was written
                  // for a dialog and now also sits on a page, where at 390px "07 août 2026"
                  // was split over three lines to keep two buttons on the same one.
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="whitespace-nowrap tnum text-ink-soft">
                      {formatDate(row.date)}
                    </span>
                    <span className="tnum">
                      <Money>{formatEur(liability ? negated(row.balance) : row.balance)}</Money>
                    </span>
                    {confirming === row.id ? (
                      // The bin asked, and the answer is spelt out. This is the last moment a
                      // reader can tell what the click does, and an icon here would be the
                      // one place where the word is worth more than the drawing.
                      <span className="-my-1 ml-auto inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => !remove.isPending && remove.mutate(row.id)}
                          aria-disabled={remove.isPending || undefined}
                          className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs font-medium text-negative hover:underline"
                        >
                          {t('balances.delete')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirming(null)}
                          className="rounded-[var(--radius-sm)] px-2 py-2.5 text-xs text-ink-faint hover:text-ink"
                        >
                          {t('cancel')}
                        </button>
                      </span>
                    ) : (
                      // Tight between the two, as everywhere else a row carries a pair: they
                      // read as one control when they sit together, and pushed right on the
                      // line they wrap onto at 390px, where `justify-between` would otherwise
                      // leave a lone child at the left margin under the date.
                      <span className="-my-1 ml-auto flex gap-0.5">
                        <RowIconButton
                          label={t('balances.editOf', { date: formatDate(row.date) })}
                          title={t('balances.edit')}
                          hoverFill="surface"
                          onClick={() => start(row)}
                        >
                          <IconEdit width={16} height={16} />
                        </RowIconButton>
                        <RowIconButton
                          label={t('balances.deleteOf', { date: formatDate(row.date) })}
                          title={t('balances.delete')}
                          hoverFill="surface"
                          danger
                          busy={remove.isPending}
                          onClick={() => setConfirming(row.id)}
                        >
                          <IconTrash width={16} height={16} />
                        </RowIconButton>
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {lot.left > 0 && (
            <LoadMore
              className="mt-3"
              label={t('balances.loadMore', { count: lot.left })}
              onClick={lot.more}
            />
          )}
        </>
      )}
    </section>
  );
}
