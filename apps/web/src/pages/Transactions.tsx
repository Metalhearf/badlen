import { useMemo, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { Button, Card } from '../components/ui';
import { ImportGuide } from '../components/ImportGuide';
import { formatEur, signClass } from '../lib/format';
import { Money } from '../lib/privacy';

interface AccountRow {
  id: string;
  name: string;
  type: string;
}
interface PreviewItem {
  date: string;
  amount: string;
  currency: string;
  label: string;
  fee?: string;
  tax?: string;
  dedupHash: string;
  isDuplicate: boolean;
}
interface PreviewResult {
  detected?: { delimiter: string; date: string; amount: string; label: string };
  skipped?: number;
  total: number;
  duplicates: number;
  items: PreviewItem[];
}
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

interface PreviewMeta {
  detected?: { delimiter: string; date: string; amount: string; label: string };
  skipped?: number;
  total: number;
  duplicates: number;
}

export function Transactions() {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [csv, setCsv] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  // A PDF/image queued for the AI extractor (base64, sent instead of pasted text).
  const [docFile, setDocFile] = useState<{ name: string; base64: string; mediaType: string } | null>(
    null,
  );
  const [rows, setRows] = useState<Array<{ item: PreviewItem; include: boolean }>>([]);
  const [meta, setMeta] = useState<PreviewMeta | null>(null);
  const [committed, setCommitted] = useState<{ imported: number; skipped: number } | null>(null);

  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const { data: creds } = useQuery({
    queryKey: ['credentials'],
    queryFn: () => api.get<Array<{ provider: string }>>('/credentials'),
  });
  const hasClaudeKey = (creds ?? []).some((c) => c.provider === 'claude');

  function applyPreview(res: PreviewResult) {
    setCommitted(null);
    setMeta({
      detected: res.detected,
      skipped: res.skipped,
      total: res.total,
      duplicates: res.duplicates,
    });
    setRows(res.items.map((item) => ({ item, include: !item.isDuplicate })));
  }

  const preview = useMutation<PreviewResult, Error>({
    mutationFn: () => api.post<PreviewResult>('/import/preview', { accountId, csv }),
    onSuccess: applyPreview,
  });

  const aiPreview = useMutation<PreviewResult, Error>({
    mutationFn: () =>
      api.post<PreviewResult>(
        '/import/ai-preview',
        docFile
          ? { accountId, fileBase64: docFile.base64, mediaType: docFile.mediaType }
          : { accountId, content: csv },
      ),
    onSuccess: applyPreview,
  });

  const commit = useMutation({
    mutationFn: () =>
      api.post<{ imported: number; skipped: number }>('/import/commit', {
        accountId,
        items: rows.filter((r) => r.include).map((r) => r.item),
      }),
    onSuccess: (res) => {
      setCommitted(res);
      setRows([]);
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
    },
  });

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

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isText = file.type === 'text/csv' || file.type === 'text/plain' || /\.(csv|txt)$/i.test(file.name);
    if (isText) {
      setDocFile(null);
      void file.text().then(setCsv);
      return;
    }
    // PDF / image: read as base64 and hand it to the AI extractor.
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result);
      const base64 = res.includes(',') ? res.slice(res.indexOf(',') + 1) : res;
      const mediaType = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
      setCsv('');
      setDocFile({ name: file.name, base64, mediaType });
    };
    reader.readAsDataURL(file);
  }

  const selectedCount = useMemo(() => rows.filter((r) => r.include).length, [rows]);
  // Deterministic CSV preview needs pasted text; the AI can also take a PDF/image.
  const canPreview = Boolean(accountId) && csv.trim().length > 0;
  const canAi = Boolean(accountId) && (csv.trim().length > 0 || docFile !== null);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('transactions.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('transactions.subtitle')}</p>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="mt-2 text-sm text-brand hover:underline"
        >
          {t('import:trigger')}
        </button>
      </div>

      <ImportGuide open={guideOpen} onClose={() => setGuideOpen(false)} />

      <Card className="animate-rise">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('transactions.targetAccount')}
              </span>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="min-w-56 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm"
              >
                <option value="">{t('transactions.choose')}</option>
                {(accounts ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-ink-soft">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('transactions.importFile')}
              </span>
              <input
                type="file"
                accept=".csv,.txt,.pdf,.png,.jpg,.jpeg,.webp"
                onChange={onFile}
                className="text-sm"
              />
            </label>
          </div>

          {docFile ? (
            <div className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-line-strong bg-surface p-3 text-sm">
              <span className="flex-1 truncate">📄 {docFile.name}</span>
              <button
                type="button"
                onClick={() => setDocFile(null)}
                className="text-xs text-ink-faint hover:text-ink"
              >
                {t('transactions.fileRemove')}
              </button>
            </div>
          ) : (
            <textarea
              value={csv}
              onChange={(e) => setCsv(e.target.value)}
              placeholder={t('transactions.csvPlaceholder')}
              spellCheck={false}
              className="h-36 w-full resize-y rounded-[var(--radius-sm)] border border-line-strong bg-surface p-3 font-mono text-xs text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
            />
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => preview.mutate()} disabled={!canPreview || preview.isPending}>
              {preview.isPending ? t('transactions.analyzing') : t('transactions.previewCsv')}
            </Button>
            <Button
              variant="outline"
              onClick={() => aiPreview.mutate()}
              disabled={!canAi || aiPreview.isPending || !hasClaudeKey}
              title={hasClaudeKey ? undefined : t('transactions.aiNeedsKeyTitle')}
            >
              {aiPreview.isPending ? t('transactions.aiExtracting') : t('transactions.analyzeAi')}
            </Button>
            {!hasClaudeKey && (
              <span className="text-xs text-ink-faint">{t('transactions.aiNeedsKey')}</span>
            )}
            {(preview.isError || aiPreview.isError) && (
              <span className="text-sm text-negative">
                {(preview.error ?? aiPreview.error) instanceof ApiError
                  ? (preview.error ?? aiPreview.error)!.message
                  : t('transactions.failed')}
              </span>
            )}
          </div>
        </div>
      </Card>

      {committed && (
        <Card className="animate-rise">
          <p className="text-sm">
            <span className="font-medium text-positive">
              {t('transactions.committed.imported', { n: committed.imported })}
            </span>
            {committed.skipped > 0 && (
              <span className="text-ink-faint">
                {' · '}
                {t('transactions.committed.skipped', { n: committed.skipped })}
              </span>
            )}
          </p>
        </Card>
      )}

      {meta && rows.length > 0 && (
        <Card className="animate-rise overflow-hidden !p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h3 className="font-display text-lg tracking-tight">
              {t('transactions.preview.title', { n: meta.total })}
            </h3>
            <span className="text-xs text-ink-faint">
              {meta.detected
                ? t('transactions.preview.columns', {
                    date: meta.detected.date,
                    label: meta.detected.label,
                    amount: meta.detected.amount,
                  })
                : t('transactions.preview.aiExtraction')}
              {meta.duplicates > 0 &&
                ` · ${t('transactions.preview.duplicates', { n: meta.duplicates })}`}
              {meta.skipped ? ` · ${t('transactions.preview.skipped', { n: meta.skipped })}` : ''}
            </span>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <tbody>
                {rows.map((r, idx) => (
                  <tr
                    key={r.item.dedupHash + idx}
                    className={`border-b border-line last:border-0 ${r.item.isDuplicate ? 'opacity-60' : ''}`}
                  >
                    <td className="py-2.5 pl-5">
                      <input
                        type="checkbox"
                        aria-label={t('transactions.includeTx', { label: r.item.label })}
                        checked={r.include}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, include: e.target.checked } : p,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="py-2.5 tnum text-ink-faint">{r.item.date}</td>
                    <td className="py-2.5">
                      {r.item.label}
                      {r.item.isDuplicate && (
                        <span className="ml-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ink-faint">
                          {t('transactions.duplicate')}
                        </span>
                      )}
                      {(r.item.fee || r.item.tax) && (
                        <div className="mt-0.5 text-xs text-ink-faint">
                          {r.item.fee && (
                            <span>{t('transactions.fee', { amount: formatEur(r.item.fee) })}</span>
                          )}
                          {r.item.fee && r.item.tax && <span> · </span>}
                          {r.item.tax && (
                            <span>{t('transactions.tax', { amount: formatEur(r.item.tax) })}</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-2.5 pr-5 text-right tnum ${signClass(Number(r.item.amount))}`}
                    >
                      <Money>{formatEur(r.item.amount)}</Money>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-line px-5 py-4">
            <span className="text-sm text-ink-soft">
              {t('transactions.selected', { n: selectedCount })}
            </span>
            <Button
              onClick={() => commit.mutate()}
              disabled={selectedCount === 0 || commit.isPending}
            >
              {commit.isPending
                ? t('transactions.importing')
                : t('transactions.import', { n: selectedCount })}
            </Button>
          </div>
        </Card>
      )}

      {txs && txs.length > 0 && (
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
      )}
    </div>
  );
}
