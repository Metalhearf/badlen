import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../../lib/api';
import { formatEur, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import type { CategoryNode } from '../../../lib/categoryTree';
import type { TxRow } from '../../../lib/movements';
import { IconClose } from '../../icons';
import { Button, DialogShell, LoadMore, useLot } from '../../ui';
import { CategorySelect } from './CategorySelect';

/** One operation the pass would file, as `GET /transactions/auto-categorize/preview` answers it. */
interface Proposal extends TxRow {
  /** null when the category does not exist yet: keeping the proposal creates it. */
  categoryId: string | null;
  categoryName: string;
  matchedBy: 'rule' | 'keyword';
  match: string;
  stamp: string;
  /** Set when the pass refiles under a new rule: where the operation is filed today. */
  fromCategoryName?: string | null;
}

/** What the reader decided for one line; `categoryId` is the proposal's until they change it. */
interface Choice {
  kept: boolean;
  categoryId: string | null;
}

/** The pass that proposes a category for what it recognises, and files only what the reader keeps. */
export function AutoCategorizeButton({
  categories,
  onCategorized,
}: {
  categories: CategoryNode[];
  onCategorized: () => void;
}) {
  const { t } = useTranslation('pages');
  const [result, setResult] = useState<string | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const preview = useMutation<Proposal[], Error>({
    mutationFn: () => api.get<Proposal[]>('/transactions/auto-categorize/preview'),
    onSuccess: (rows) => {
      if (rows.length > 0) setProposals(rows);
      else setResult(t('transactions.autoResult.none'));
    },
  });

  return (
    <>
      {result && (
        <span role="status" className="text-xs text-positive">
          {result}
        </span>
      )}
      {preview.isError && (
        <span role="alert" className="text-xs text-negative">
          {preview.error instanceof ApiError ? preview.error.message : t('common:actionError')}
        </span>
      )}
      <Button
        variant="outline"
        onClick={() => {
          setResult(null);
          preview.mutate();
        }}
        busy={preview.isPending}
        title={t('transactions.autoCategorizeTitle')}
      >
        {t('transactions.autoCategorize')}
      </Button>
      {/* On the body: the card's entrance transform would otherwise hold `fixed` to the card. */}
      {proposals &&
        createPortal(
          <ReviewDialog
            proposals={proposals}
            categories={categories}
            onClose={() => setProposals(null)}
            onApplied={({ categorized, stale }) => {
              setProposals(null);
              setResult(
                [
                  t('transactions.autoResult.categorized', { count: categorized }),
                  stale > 0 && t('transactions.autoResult.stale', { count: stale }),
                ]
                  .filter(Boolean)
                  .join(' · '),
              );
              onCategorized();
            }}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * The review of a pass. With `refile` it is the review of what a new rule would move: the
 * operations are already filed, each line says where from, and the apply asks the server
 * for the same refiling the preview was computed for.
 */
export function ReviewDialog({
  proposals,
  categories,
  refile = false,
  onClose,
  onApplied,
}: {
  proposals: Proposal[];
  categories: CategoryNode[];
  refile?: boolean;
  onClose: () => void;
  onApplied: (res: { categorized: number; stale: number }) => void;
}) {
  const { t } = useTranslation('pages');
  const titleId = useId();
  const copy = refile ? 'transactions.refileReview' : 'transactions.autoReview';
  const lot = useLot(proposals);
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice>>(
    () => new Map(proposals.map((p) => [p.id, { kept: true, categoryId: p.categoryId }])),
  );
  const choose = (id: string, next: Partial<Choice>) =>
    setChoices((prev) => new Map(prev).set(id, { ...prev.get(id)!, ...next }));
  const kept = proposals.filter((p) => choices.get(p.id)!.kept);

  const apply = useMutation<{ categorized: number; stale: number }, Error>({
    mutationFn: () =>
      api.post('/transactions/auto-categorize/apply', {
        ...(refile && { refile: true }),
        choices: kept.map((p) => {
          const categoryId = choices.get(p.id)!.categoryId;
          return categoryId
            ? { id: p.id, stamp: p.stamp, categoryId }
            : { id: p.id, stamp: p.stamp };
        }),
      }),
    onSuccess: onApplied,
  });

  return (
    <DialogShell onClose={onClose} aria-labelledby={titleId}>
      <div className="flex w-full max-w-4xl flex-col overflow-hidden border border-line bg-surface shadow-[var(--shadow-card)] sm:max-h-[85vh] sm:rounded-card">
        <div className="flex items-start justify-between gap-3 border-b border-line py-4 pr-2 pl-5">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg tracking-tight">
              {t(`${copy}.title`)}
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              {t(`${copy}.intro`, { count: proposals.length })}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('common:close')}
            data-dismiss
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconClose width={18} height={18} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <ul className="divide-y divide-line">
            {lot.shown.map((p) => {
              const choice = choices.get(p.id)!;
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:flex-nowrap"
                >
                  {/* The row is the target, not the 13px box. */}
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 accent-[var(--brand)]"
                      checked={choice.kept}
                      onChange={(e) => choose(p.id, { kept: e.target.checked })}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 text-sm font-medium break-words text-ink">
                          {p.label}
                        </span>
                        <span className={`tnum shrink-0 text-sm ${signClass(Number(p.amount))}`}>
                          <Money>{formatEur(p.amount)}</Money>
                        </span>
                      </span>
                      <span className="mt-0.5 block text-xs break-words text-ink-faint">
                        <span className="tnum">{formatDate(p.date)}</span>
                        {' · '}
                        {p.accountName}
                        {' · '}
                        {refile && p.fromCategoryName
                          ? t('transactions.refileReview.from', { name: p.fromCategoryName })
                          : p.matchedBy === 'rule'
                            ? t('transactions.autoReview.byRule', { match: p.match })
                            : t('transactions.autoReview.byKeyword', { match: p.match })}
                      </span>
                    </span>
                  </label>
                  <CategorySelect
                    tx={{ ...p, categoryId: choice.categoryId }}
                    categories={categories}
                    placeholder={p.categoryName}
                    // "Uncategorized" is the same answer as unticking the line.
                    onChange={(categoryId) =>
                      choose(p.id, categoryId ? { categoryId, kept: true } : { kept: false })
                    }
                    className={`min-h-9 w-full py-2 sm:w-64 sm:shrink-0 ${choice.kept ? '' : 'opacity-60'}`}
                  />
                </li>
              );
            })}
          </ul>
          {lot.left > 0 && (
            <LoadMore
              className="border-t border-line px-5 py-3"
              label={t('transactions.autoReview.loadMore', { count: lot.left })}
              onClick={lot.more}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4">
          {apply.isError && (
            <p role="alert" className="w-full text-sm text-negative">
              {apply.error instanceof ApiError ? apply.error.message : t('common:actionError')}
            </p>
          )}
          <p aria-live="polite" className="mr-auto text-sm text-ink-soft">
            {t('transactions.autoReview.kept', { n: kept.length, total: proposals.length })}
          </p>
          <Button variant="outline" onClick={onClose} disabled={apply.isPending}>
            {t('transactions.form.cancel')}
          </Button>
          <Button
            onClick={() => apply.mutate()}
            busy={apply.isPending}
            disabled={kept.length === 0}
          >
            {t(`${copy}.apply`, { count: kept.length })}
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}
