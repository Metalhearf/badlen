import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button, Card } from '../components/ui';
import { formatEur, signClass } from '../lib/format';
import { Money } from '../lib/privacy';

interface Category {
  id: string;
  name: string;
}
interface TxRow {
  id: string;
  date: string;
  amount: string;
  label: string;
  accountName: string;
  categoryId: string | null;
  fee?: string | null;
  tax?: string | null;
}
interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

/** Transactions is a pure list/categorize view. Adding operations (CSV/PDF/AI) lives
 * on the Import page, reachable from the "Complete my wealth" hub and the link here. */
export function Transactions() {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories'),
  });
  const { data: txs } = useQuery({
    queryKey: ['transactions'],
    queryFn: () => api.get<TxRow[]>('/transactions'),
  });
  const setCategory = useMutation({
    mutationFn: ({ id, categoryId }: { id: string; categoryId: string | null }) =>
      api.patch(`/transactions/${id}`, { categoryId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['categories', 'summary'] });
    },
  });

  const [autoResult, setAutoResult] = useState<string | null>(null);
  const autoCategorize = useMutation<AutoCategorizeResult, Error>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res) => {
      setAutoResult(
        res.categorized > 0
          ? t('transactions.autoResult.categorized', { n: res.categorized })
          : t('transactions.autoResult.none'),
      );
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['categories', 'summary'] });
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('transactions.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('transactions.subtitle')}</p>
      </div>

      {txs && txs.length > 0 ? (
        <Card className="animate-rise overflow-hidden !p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <h3 className="font-display text-lg tracking-tight">{t('transactions.operations')}</h3>
            <div className="flex items-center gap-3">
              {autoResult && <span className="text-xs text-positive">{autoResult}</span>}
              {autoCategorize.isError && (
                <span className="text-xs text-negative">{t('transactions.categorizeError')}</span>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  setAutoResult(null);
                  autoCategorize.mutate();
                }}
                disabled={autoCategorize.isPending}
                title={t('transactions.autoCategorizeTitle')}
              >
                {autoCategorize.isPending
                  ? t('transactions.categorizing')
                  : t('transactions.autoCategorize')}
              </Button>
              <span className="text-xs text-ink-faint">{txs.length}</span>
            </div>
          </div>
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <tbody>
                {txs.map((tx) => (
                  <tr key={tx.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                    <td className="py-2.5 pl-5 tnum text-ink-faint">{tx.date}</td>
                    <td className="py-2.5">
                      {tx.label}
                      <span className="ml-2 text-xs text-ink-faint">{tx.accountName}</span>
                      {(Number(tx.fee ?? 0) !== 0 || Number(tx.tax ?? 0) !== 0) && (
                        <div className="mt-0.5 text-xs text-ink-faint">
                          {Number(tx.fee ?? 0) !== 0 && (
                            <span>{t('transactions.fee', { amount: formatEur(tx.fee!) })}</span>
                          )}
                          {Number(tx.fee ?? 0) !== 0 && Number(tx.tax ?? 0) !== 0 && (
                            <span> · </span>
                          )}
                          {Number(tx.tax ?? 0) !== 0 && (
                            <span>{t('transactions.tax', { amount: formatEur(tx.tax!) })}</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5">
                      <select
                        // The table has no header row, so this control reaches a
                        // screen reader as an unnamed combo box repeated once per
                        // operation: axe reports it critical. Named after the
                        // operation it categorises, which is also what tells the
                        // 189 of them apart when read one after another. Nothing
                        // here is displayed.
                        aria-label={t('transactions.categoryOf', { label: tx.label })}
                        value={tx.categoryId ?? ''}
                        onChange={(e) =>
                          setCategory.mutate({ id: tx.id, categoryId: e.target.value || null })
                        }
                        className="rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-1 text-xs text-ink-soft"
                      >
                        <option value="">{t('transactions.uncategorized')}</option>
                        {(categories ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={`py-2.5 pr-5 text-right tnum ${signClass(Number(tx.amount))}`}>
                      <Money>{formatEur(tx.amount)}</Money>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <p className="text-ink-soft">{t('transactions.empty')}</p>
          </div>
        </Card>
      )}
    </div>
  );
}
