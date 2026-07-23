import { useRef, useState, type DragEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { Button, Card, Select } from '../components/ui';
import { ImportGuide } from '../components/ImportGuide';
import { ACCOUNT_TYPE_LABEL } from '../lib/assetClasses';

interface AccountRow {
  id: string;
  name: string;
  type: string;
}
interface Triage {
  institution: string | null;
  accountType: string | null;
  docKind: string | null;
  periodStart: string | null;
  periodEnd: string | null;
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
  total: number;
  duplicates: number;
  items: PreviewItem[];
}
interface Doc {
  id: string;
  name: string;
  mediaType: string; // '' for text/CSV
  content?: string;
  base64?: string;
  triage?: Triage;
  accountId: string;
  preview?: PreviewResult;
  committed?: { imported: number; skipped: number };
  busy: null | 'extract' | 'commit';
  error?: string;
}

let seq = 0;

function readDoc(file: File): Promise<Doc> {
  const base = (extra: Partial<Doc>): Doc => ({
    id: `d${++seq}`,
    name: file.name,
    mediaType: '',
    accountId: '',
    busy: null,
    ...extra,
  });
  const isText =
    file.type === 'text/csv' || file.type === 'text/plain' || /\.(csv|txt)$/i.test(file.name);
  if (isText) {
    return file.text().then((content) => base({ content }));
  }
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => {
      const res = String(r.result);
      const base64 = res.slice(res.indexOf(',') + 1);
      const mediaType = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
      resolve(base({ base64, mediaType }));
    };
    r.readAsDataURL(file);
  });
}

export function Import() {
  const { t } = useTranslation('import');
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [triaging, setTriaging] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const { data: creds } = useQuery({
    queryKey: ['credentials'],
    queryFn: () => api.get<{ provider: string }[]>('/credentials'),
  });
  const hasClaudeKey = (creds ?? []).some((c) => c.provider === 'claude');

  const update = (id: string, patch: Partial<Doc>) =>
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const read = await Promise.all([...files].map(readDoc));
    setDocs((prev) => [...prev, ...read]);
  }

  function matchAccount(triage: Triage): string {
    if (!triage.accountType) return '';
    return (accounts ?? []).find((a) => a.type === triage.accountType)?.id ?? '';
  }

  async function runTriage() {
    const pending = docs.filter((d) => !d.triage);
    if (pending.length === 0) return;
    setTriaging(true);
    try {
      const res = await api.post<{ files: (Triage & { name: string })[] }>('/import/triage', {
        files: pending.map((d) => ({
          name: d.name,
          content: d.content,
          fileBase64: d.base64,
          mediaType: d.mediaType || undefined,
        })),
      });
      setDocs((prev) =>
        prev.map((d) => {
          const r = res.files.find((f) => f.name === d.name && !d.triage);
          if (!r) return d;
          const triage: Triage = {
            institution: r.institution,
            accountType: r.accountType,
            docKind: r.docKind,
            periodStart: r.periodStart,
            periodEnd: r.periodEnd,
          };
          return { ...d, triage, accountId: d.accountId || matchAccount(triage) };
        }),
      );
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'error';
      setDocs((prev) => prev.map((d) => (d.triage ? d : { ...d, error: msg })));
    } finally {
      setTriaging(false);
    }
  }

  async function extract(doc: Doc) {
    if (!doc.accountId) return;
    update(doc.id, { busy: 'extract', error: undefined });
    try {
      const body = doc.base64
        ? { accountId: doc.accountId, fileBase64: doc.base64, mediaType: doc.mediaType }
        : { accountId: doc.accountId, content: doc.content };
      const preview = await api.post<PreviewResult>('/import/ai-preview', body);
      update(doc.id, { preview, busy: null });
    } catch (e) {
      update(doc.id, { busy: null, error: e instanceof ApiError ? e.message : 'error' });
    }
  }

  async function importDoc(doc: Doc) {
    if (!doc.preview) return;
    const items = doc.preview.items.filter((i) => !i.isDuplicate);
    update(doc.id, { busy: 'commit', error: undefined });
    try {
      const committed = await api.post<{ imported: number; skipped: number }>('/import/commit', {
        accountId: doc.accountId,
        items,
      });
      update(doc.id, { committed, busy: null });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
    } catch (e) {
      update(doc.id, { busy: null, error: e instanceof ApiError ? e.message : 'error' });
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    void addFiles(e.dataTransfer.files);
  }

  const pendingTriage = docs.filter((d) => !d.triage).length;
  const accountOptions = [
    { value: '', label: t('page.chooseAccount') },
    ...(accounts ?? []).map((a) => ({
      value: a.id,
      label: `${a.name} (${ACCOUNT_TYPE_LABEL[a.type] ?? a.type})`,
    })),
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('page.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('page.subtitle')}</p>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          className="mt-2 text-sm text-brand hover:underline"
        >
          {t('trigger')}
        </button>
      </div>
      <ImportGuide open={guideOpen} onClose={() => setGuideOpen(false)} />

      {!hasClaudeKey && <p className="text-sm text-ink-faint">{t('page.needKey')}</p>}

      {/* Drop zone */}
      <div
        onClick={() => fileRef.current?.click()}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        className="cursor-pointer rounded-card border border-dashed border-line-strong bg-surface p-8 text-center transition-colors hover:bg-surface-2"
      >
        <p className="text-sm font-medium">{t('page.drop')}</p>
        <p className="mt-1 text-xs text-ink-faint">{t('page.dropHint')}</p>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".csv,.txt,.pdf,.png,.jpg,.jpeg,.webp"
          onChange={(e) => {
            void addFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {docs.length > 0 && (
        <div className="flex items-center gap-3">
          <Button
            onClick={runTriage}
            disabled={triaging || pendingTriage === 0 || !hasClaudeKey}
          >
            {triaging ? t('page.analyzing') : t('page.analyze', { count: pendingTriage })}
          </Button>
          <button
            type="button"
            onClick={() => setDocs([])}
            className="text-sm text-ink-faint hover:text-ink"
          >
            {t('page.clear')}
          </button>
        </div>
      )}

      <div className="flex flex-col gap-4">
        {docs.map((d) => (
          <Card key={d.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-medium">📄 {d.name}</p>
                {d.triage && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
                    <span className="rounded-full bg-surface-2 px-2 py-0.5">
                      {d.triage.institution ?? t('page.unknown')}
                    </span>
                    {d.triage.accountType && (
                      <span className="rounded-full bg-surface-2 px-2 py-0.5">
                        {ACCOUNT_TYPE_LABEL[d.triage.accountType] ?? d.triage.accountType}
                      </span>
                    )}
                    {d.triage.docKind && (
                      <span className="rounded-full bg-surface-2 px-2 py-0.5">
                        {t(`docKind.${d.triage.docKind}`)}
                      </span>
                    )}
                    {d.triage.periodStart && (
                      <span className="text-ink-faint">
                        {t('page.period')}: {d.triage.periodStart}
                        {d.triage.periodEnd ? ` → ${d.triage.periodEnd}` : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDocs((prev) => prev.filter((x) => x.id !== d.id))}
                className="shrink-0 text-xs text-ink-faint hover:text-ink"
              >
                {t('page.remove')}
              </button>
            </div>

            {d.triage && !d.committed && (
              <div className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="text-ink-soft">{t('page.target')}</span>
                  <Select
                    fullWidth
                    value={d.accountId}
                    onChange={(v) => update(d.id, { accountId: v })}
                    options={accountOptions}
                  />
                </label>

                {!d.preview ? (
                  <Button
                    variant="outline"
                    className="self-start"
                    onClick={() => extract(d)}
                    disabled={!d.accountId || d.busy === 'extract'}
                  >
                    {d.busy === 'extract' ? t('page.extracting') : t('page.extract')}
                  </Button>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm text-ink-soft">
                      {t('page.found', {
                        total: d.preview.total,
                        duplicates: d.preview.duplicates,
                      })}
                    </span>
                    <Button
                      className="self-start"
                      onClick={() => importDoc(d)}
                      disabled={d.busy === 'commit'}
                    >
                      {d.busy === 'commit'
                        ? t('page.importing')
                        : t('page.import', { count: d.preview.total - d.preview.duplicates })}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {d.committed && (
              <p className="mt-3 text-sm text-positive">
                {t('page.imported', {
                  imported: d.committed.imported,
                  skipped: d.committed.skipped,
                })}
              </p>
            )}
            {d.error && <p className="mt-3 text-sm text-negative">{d.error}</p>}
          </Card>
        ))}
      </div>
    </div>
  );
}
