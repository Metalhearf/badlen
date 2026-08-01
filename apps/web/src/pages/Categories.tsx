import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { api, ApiError } from '../lib/api';
import { Button, Card, Chip, Select, TextField, type SelectOption } from '../components/ui';
import { formatEur } from '../lib/format';
import { Money } from '../lib/privacy';
import { IconTrash, IconPlus } from '../components/icons';

interface SummaryRow {
  categoryId: string | null;
  name: string;
  total: string;
}

interface Category {
  id: string;
  name: string;
  parentId: string | null;
}

interface Rule {
  id: string;
  pattern: string;
  priority: number;
  categoryId: string;
  categoryName: string;
  parentName: string | null;
}

interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

const PALETTE = [
  'var(--c-equities)',
  'var(--c-crypto)',
  'var(--c-cash)',
  'var(--c-real-estate)',
  'var(--c-bonds)',
  'var(--c-other)',
  '#8a6f5c',
  'var(--c-livret)',
  '#8a5c6f',
  '#6f8a5c',
];

/** Top-level categories, each with its resolved children (by parentId). */
function groupCategories(categories: Category[]) {
  const parents = categories.filter((c) => !c.parentId);
  const childrenOf = new Map<string, Category[]>();
  for (const c of categories) {
    if (c.parentId) {
      const list = childrenOf.get(c.parentId) ?? [];
      list.push(c);
      childrenOf.set(c.parentId, list);
    }
  }
  return parents.map((p) => ({ parent: p, children: childrenOf.get(p.id) ?? [] }));
}

// Expense window for the categories breakdown (classic 1/3/6 months, 1/2/5 years).
const CAT_WINDOWS: { key: string; months: number | null }[] = [
  { key: '1m', months: 1 },
  { key: '3m', months: 3 },
  { key: '6m', months: 6 },
  { key: '1y', months: 12 },
  { key: '2y', months: 24 },
  { key: '5y', months: 60 },
  { key: 'all', months: null },
];

export function Categories() {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const [win, setWin] = useState('1y');

  const fromISO = useMemo(() => {
    const months = CAT_WINDOWS.find((w) => w.key === win)?.months ?? null;
    if (months === null) return null;
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, now.getUTCDate()))
      .toISOString()
      .slice(0, 10);
  }, [win]);

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['categories', 'summary', win],
    queryFn: () => api.get<SummaryRow[]>(`/categories/summary${fromISO ? `?from=${fromISO}` : ''}`),
  });
  const { data: categories, isLoading: catLoading } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories'),
  });
  const { data: rules, isLoading: rulesLoading } = useQuery({
    queryKey: ['categories', 'rules'],
    queryFn: () => api.get<Rule[]>('/categories/rules'),
  });

  /**
   * The one banner this page answers with, for its six mutations alike. It carries
   * whether it is a refusal: a plain `div` announces nothing, so the 409 that says a
   * category already bears that name was seen by the eye only. A failure speaks as
   * `alert` (interrupting), a success as `status` (polite).
   */
  const [toast, setToast] = useState<{ text: string; failed: boolean } | null>(null);
  const notify = useCallback(
    (text: string, failed = false) => setToast({ text, failed }),
    [setToast],
  );

  const autoCategorize = useMutation<AutoCategorizeResult, Error>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res) => {
      notify(
        res.categorized > 0
          ? t('categories.toast.recategorized', { n: res.categorized })
          : t('categories.toast.recategorizeNone'),
      );
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['categories', 'summary'] });
    },
    onError: (e) =>
      notify(e instanceof ApiError ? e.message : t('categories.toast.recategorizeFailed'), true),
  });

  const total = useMemo(() => (summary ?? []).reduce((s, r) => s + Number(r.total), 0), [summary]);
  // Fold everything past the top slices into a single "other" row so the donut and
  // legend never reuse a colour (the palette is not cycled).
  const donutRows = useMemo(() => {
    const rows = [...(summary ?? [])].sort((a, b) => Number(b.total) - Number(a.total));
    if (rows.length <= PALETTE.length) return rows;
    const head = rows.slice(0, PALETTE.length - 1);
    const rest = rows.slice(PALETTE.length - 1).reduce((s, r) => s + Number(r.total), 0);
    return [
      ...head,
      { categoryId: '__autres__', name: t('categories.othersLabel'), total: String(rest) },
    ];
  }, [summary, t]);
  const grouped = useMemo(() => groupCategories(categories ?? []), [categories]);
  const catOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = [];
    for (const { parent, children } of grouped) {
      opts.push({ value: parent.id, label: parent.name });
      for (const child of children) {
        opts.push({ value: child.id, label: `${parent.name} > ${child.name}` });
      }
    }
    return opts;
  }, [grouped]);

  const summaryRows = summary ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('categories.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('categories.subtitle')}</p>
      </div>

      {toast && (
        <div
          role={toast.failed ? 'alert' : 'status'}
          className={clsx(
            'flex items-center justify-between rounded-[var(--radius-sm)] border px-4 py-2.5 text-sm',
            toast.failed
              ? 'border-negative/40 bg-negative/5 text-negative'
              : 'border-line bg-surface-2 text-ink-soft',
          )}
        >
          <span>{toast.text}</span>
          <button
            onClick={() => setToast(null)}
            className="text-ink-faint hover:text-ink"
            aria-label={t('categories.close')}
          >
            ×
          </button>
        </div>
      )}

      {/* Expenses (donut) */}
      {summaryLoading ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">{t('categories.loading')}</p>
        </Card>
      ) : summaryRows.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">{t('categories.emptySummary')}</p>
        </Card>
      ) : (
        <Card className="animate-rise">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-lg tracking-tight">{t('categories.expenses')}</h2>
            <span className="tnum text-sm font-medium">
              <Money>{formatEur(total)}</Money>
            </span>
          </div>
          <div className="mb-4 flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1 self-start">
            {CAT_WINDOWS.map((w) => (
              <Chip key={w.key} active={w.key === win} onClick={() => setWin(w.key)}>
                {t(`categories.window.${w.key}`)}
              </Chip>
            ))}
          </div>
          <div className="flex items-center gap-8 max-md:flex-col max-md:items-start">
            <div className="h-52 w-52 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutRows}
                    dataKey={(r: SummaryRow) => Number(r.total)}
                    nameKey="name"
                    innerRadius={64}
                    outerRadius={96}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {donutRows.map((r, i) => (
                      <Cell key={r.categoryId ?? 'none'} fill={PALETTE[i]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex-1 space-y-2.5 self-stretch">
              {donutRows.map((r, i) => {
                const pct = total > 0 ? (Number(r.total) / total) * 100 : 0;
                return (
                  <li key={r.categoryId ?? 'none'} className="flex items-center gap-3 text-sm">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: PALETTE[i] }}
                    />
                    <span className="flex-1 text-ink-soft">{r.name}</span>
                    <span className="tnum text-ink-faint">{pct.toFixed(0)}&nbsp;%</span>
                    <span className="w-24 text-right tnum font-medium">{formatEur(r.total)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>
      )}

      {/* Category organisation */}
      <CategoriesCard grouped={grouped} loading={catLoading} onToast={notify} />

      {/* Categorisation rules */}
      <RulesCard
        rules={rules ?? []}
        loading={rulesLoading}
        catOptions={catOptions}
        onToast={notify}
        onRecategorize={() => autoCategorize.mutate()}
        recategorizing={autoCategorize.isPending}
      />
    </div>
  );
}

function CategoriesCard({
  grouped,
  loading,
  onToast,
}: {
  grouped: ReturnType<typeof groupCategories>;
  loading: boolean;
  onToast: (msg: string, failed?: boolean) => void;
}) {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  // Renaming is the only way to repair a category: deleting one detaches every
  // operation it carried, so a mistyped name used to cost the categorisation work
  // done under it.
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.patch(`/categories/${id}`, { name }),
    onSuccess: () => {
      setRenaming(null);
      onToast(t('categories.toast.renamed'));
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (e) =>
      onToast(e instanceof ApiError ? e.message : t('categories.toast.renameFailed'), true),
  });

  /**
   * A category's name, or the field that repairs it. A function rather than a nested
   * component: a component declared here would be a fresh type on every render of the
   * card, and the field would lose what was being typed into it whenever the list
   * refetched.
   */
  const nameOrRenameForm = (category: Category) =>
    renaming === category.id ? (
      <form
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get('name')).trim();
          if (name) rename.mutate({ id: category.id, name });
        }}
        className="flex items-end gap-2"
      >
        <TextField
          id={`rename-${category.id}`}
          name="name"
          label={t('categories.rename.label')}
          defaultValue={category.name}
          className="w-56"
          autoFocus
          required
        />
        <Button type="submit" disabled={rename.isPending}>
          {rename.isPending ? '…' : t('categories.rename.save')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
          {t('categories.cancel')}
        </Button>
      </form>
    ) : (
      <button
        type="button"
        onClick={() => setRenaming(category.id)}
        title={t('categories.rename.title')}
        className="rounded-[var(--radius-sm)] px-1 text-left hover:bg-surface-2"
      >
        {category.name}
      </button>
    );

  const addSub = useMutation({
    mutationFn: ({ name, parentId }: { name: string; parentId: string }) =>
      api.post('/categories', { name, parentId }),
    onSuccess: () => {
      setAddingFor(null);
      onToast(t('categories.toast.subAdded'));
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (e) =>
      onToast(e instanceof ApiError ? e.message : t('categories.toast.addFailed'), true),
  });

  return (
    <Card className="animate-rise">
      <div className="mb-4">
        <h2 className="font-display text-lg tracking-tight">
          {t('categories.organisation.title')}
        </h2>
        <p className="text-xs text-ink-faint">{t('categories.organisation.desc')}</p>
      </div>
      {loading ? (
        <p className="py-6 text-sm text-ink-faint">{t('categories.loading')}</p>
      ) : grouped.length === 0 ? (
        <p className="py-6 text-sm text-ink-faint">{t('categories.organisation.empty')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {grouped.map(({ parent, children }) => (
            <li key={parent.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{nameOrRenameForm(parent)}</span>
                <button
                  onClick={() => setAddingFor(addingFor === parent.id ? null : parent.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft hover:text-ink"
                >
                  <IconPlus width={13} height={13} />
                  {t('categories.subcategory')}
                </button>
              </div>
              {children.length > 0 && (
                <ul className="mt-2 space-y-1 border-l border-line pl-4">
                  {children.map((c) => (
                    <li key={c.id} className="text-sm text-ink-soft">
                      {nameOrRenameForm(c)}
                    </li>
                  ))}
                </ul>
              )}
              {addingFor === parent.id && (
                <form
                  onSubmit={(e: FormEvent<HTMLFormElement>) => {
                    e.preventDefault();
                    const name = String(new FormData(e.currentTarget).get('name')).trim();
                    if (name) addSub.mutate({ name, parentId: parent.id });
                  }}
                  className="mt-3 flex items-end gap-2 border-l border-line pl-4"
                >
                  <TextField
                    id={`sub-${parent.id}`}
                    name="name"
                    label={t('categories.subName.label')}
                    placeholder={t('categories.subName.placeholder')}
                    className="w-56"
                    autoFocus
                    required
                  />
                  <Button type="submit" disabled={addSub.isPending}>
                    {addSub.isPending ? '…' : t('categories.add')}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setAddingFor(null)}>
                    {t('categories.cancel')}
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RulesCard({
  rules,
  loading,
  catOptions,
  onToast,
  onRecategorize,
  recategorizing,
}: {
  rules: Rule[];
  loading: boolean;
  catOptions: SelectOption<string>[];
  onToast: (msg: string, failed?: boolean) => void;
  onRecategorize: () => void;
  recategorizing: boolean;
}) {
  const { t } = useTranslation('pages');
  const qc = useQueryClient();
  const [categoryId, setCategoryId] = useState('');

  const invalidateRules = () => qc.invalidateQueries({ queryKey: ['categories', 'rules'] });

  const addRule = useMutation({
    mutationFn: (body: { pattern: string; categoryId: string; priority?: number }) =>
      api.post<Rule>('/categories/rules', body),
    onSuccess: () => {
      void invalidateRules();
      onToast(t('categories.toast.ruleAdded'));
      // Re-run categorization so the user sees the rule take effect immediately.
      onRecategorize();
    },
    onError: (e) =>
      onToast(e instanceof ApiError ? e.message : t('categories.toast.ruleAddFailed'), true),
  });

  const deleteRule = useMutation({
    mutationFn: (id: string) => api.del(`/categories/rules/${id}`),
    onSuccess: () => {
      void invalidateRules();
    },
    onError: (e) =>
      onToast(e instanceof ApiError ? e.message : t('categories.toast.deleteFailed'), true),
  });

  const selectedCat = categoryId || catOptions[0]?.value || '';

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pattern = String(f.get('pattern')).trim();
    const priorityRaw = Number(f.get('priority'));
    if (!pattern || !selectedCat) return;
    addRule.mutate({
      pattern,
      categoryId: selectedCat,
      priority: Number.isNaN(priorityRaw) || priorityRaw === 0 ? undefined : priorityRaw,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <div>
          <h2 className="font-display text-lg tracking-tight">{t('categories.rules.title')}</h2>
          <p className="text-xs text-ink-faint">{t('categories.rules.desc')}</p>
        </div>
        <Button
          variant="outline"
          onClick={onRecategorize}
          disabled={recategorizing}
          className="shrink-0"
        >
          {recategorizing ? t('categories.recategorizing') : t('categories.recategorize')}
        </Button>
      </div>

      {loading ? (
        <p className="py-6 text-sm text-ink-faint">{t('categories.loading')}</p>
      ) : rules.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t('categories.rules.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2.5 text-left font-medium">{t('categories.table.keyword')}</th>
                <th className="py-2.5 text-left font-medium">{t('categories.table.category')}</th>
                <th className="py-2.5 text-right font-medium">{t('categories.table.priority')}</th>
                <th className="py-2.5 pl-4 text-right font-medium">
                  {t('categories.table.action')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="py-3 font-medium">{r.pattern}</td>
                  <td className="py-3 text-ink-soft">
                    {r.parentName ? `${r.parentName} / ${r.categoryName}` : r.categoryName}
                  </td>
                  <td className="py-3 text-right tnum text-ink-faint">{r.priority}</td>
                  <td className="py-3 pl-4 text-right">
                    <button
                      onClick={() => deleteRule.mutate(r.id)}
                      disabled={deleteRule.isPending}
                      aria-label={t('categories.deleteRule')}
                      title={t('categories.deleteRule')}
                      className="rounded p-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-negative disabled:opacity-40"
                    >
                      <IconTrash width={16} height={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form
        onSubmit={submit}
        className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5"
      >
        <TextField
          id="rule-pattern"
          name="pattern"
          label={t('categories.keyword.label')}
          placeholder={t('categories.keyword.placeholder')}
          className="w-48"
          required
        />
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('categories.table.category')}
          </span>
          <Select
            value={selectedCat}
            onChange={setCategoryId}
            options={catOptions}
            ariaLabel={t('categories.ruleCategory.aria')}
          />
        </label>
        <TextField
          id="rule-priority"
          name="priority"
          type="number"
          step="1"
          label={t('categories.table.priority')}
          placeholder="0"
          className="w-24"
        />
        <Button type="submit" disabled={addRule.isPending || catOptions.length === 0}>
          {addRule.isPending ? t('categories.adding') : t('categories.add')}
        </Button>
      </form>
    </Card>
  );
}
