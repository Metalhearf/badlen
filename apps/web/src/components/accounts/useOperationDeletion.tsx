import { useCallback, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { invalidateOperation } from '../../lib/invalidate';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';

/** All a deletion asks of a row: what to erase, and what to call it on the way. */
export interface DeletableOperation {
  id: string;
  label: string;
}

/**
 * Deleting one cash flow, asked for and confirmed.
 *
 * Two screens offer the gesture, the ledger of operations and the Mouvements tab of a
 * perimeter, and they offered it twice over: the same pending state, the same error, the
 * same `DELETE /transactions/:id`, the same invalidation and the same confirmation, written
 * out on both sides. A defect corrected on one would have stayed on the other, so the
 * gesture lives here and the two screens only ask for it and mount what it hands back.
 *
 * `facts` is the one thing that differs, and it stays with the caller: the Mouvements tab
 * draws a date and an amount under the name, because a month holds four rows called
 * "Virement" and the name alone does not say which one the reader clicked.
 */
export function useOperationDeletion<T extends DeletableOperation>(facts?: (row: T) => ReactNode) {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const [row, setRow] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/transactions/${id}`),
    onSuccess: () => {
      setRow(null);
      invalidateOperation(qc);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  /** The reader asked for this row to go: the previous failure goes with the question. */
  const request = useCallback((it: T) => {
    setError(null);
    setRow(it);
  }, []);

  return {
    request,
    dialog: row && (
      <ConfirmDeleteDialog
        title={t('transactions.deleteDialog.title')}
        name={row.label}
        facts={facts?.(row)}
        bodySuffix={t('transactions.deleteDialog.bodySuffix')}
        confirmLabel={t('transactions.deleteDialog.confirm')}
        pendingLabel={t('transactions.deleteDialog.deleting')}
        error={error}
        pending={remove.isPending}
        onCancel={() => setRow(null)}
        onConfirm={() => remove.mutate(row.id)}
      />
    ),
  };
}
