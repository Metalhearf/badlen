import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../../lib/api';
import { Button } from '../../ui';

interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

/** The pass that categorises what it recognises, and what it says once it has run. */
export function AutoCategorizeButton({ onCategorized }: { onCategorized: () => void }) {
  const { t } = useTranslation('pages');
  const [result, setResult] = useState<string | null>(null);
  const run = useMutation<AutoCategorizeResult, Error>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res) => {
      setResult(
        res.categorized > 0
          ? t('transactions.autoResult.categorized', { n: res.categorized })
          : t('transactions.autoResult.none'),
      );
      onCategorized();
    },
  });

  return (
    <>
      {result && (
        <span role="status" className="text-xs text-positive">
          {result}
        </span>
      )}
      {run.isError && (
        <span role="alert" className="text-xs text-negative">
          {/* The server's own sentence when it sent one: this pass refuses for reasons it
              can name, and only a dead connection leaves nothing to show. */}
          {run.error instanceof ApiError ? run.error.message : t('common:actionError')}
        </span>
      )}
      <Button
        variant="outline"
        onClick={() => {
          setResult(null);
          run.mutate();
        }}
        disabled={run.isPending}
        title={t('transactions.autoCategorizeTitle')}
      >
        {run.isPending ? t('transactions.categorizing') : t('transactions.autoCategorize')}
      </Button>
    </>
  );
}
