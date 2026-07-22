import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { api, ApiError } from '../lib/api';
import { Button, Card, Select, TextField, type SelectOption } from '../components/ui';
import { formatEur } from '../lib/format';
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
  '#5c7a8a',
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

export function Categories() {
  const qc = useQueryClient();

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['categories', 'summary'],
    queryFn: () => api.get<SummaryRow[]>('/categories/summary'),
  });
  const { data: categories, isLoading: catLoading } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories'),
  });
  const { data: rules, isLoading: rulesLoading } = useQuery({
    queryKey: ['categories', 'rules'],
    queryFn: () => api.get<Rule[]>('/categories/rules'),
  });

  const [toast, setToast] = useState<string | null>(null);

  const autoCategorize = useMutation<AutoCategorizeResult, Error>({
    mutationFn: () => api.post<AutoCategorizeResult>('/transactions/auto-categorize', {}),
    onSuccess: (res) => {
      setToast(
        res.categorized > 0
          ? `${res.categorized.toLocaleString('fr-FR')} opérations recatégorisées`
          : 'Aucune opération à recatégoriser',
      );
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['categories', 'summary'] });
    },
    onError: (e) => setToast(e instanceof ApiError ? e.message : 'Échec de la recatégorisation'),
  });

  const total = useMemo(
    () => (summary ?? []).reduce((s, r) => s + Number(r.total), 0),
    [summary],
  );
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
        <h2 className="font-display text-3xl tracking-tight">Catégories</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Répartition de vos dépenses, organisation en sous-catégories et règles de tri
          personnelles.
        </p>
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-[var(--radius-sm)] border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-soft">
          <span>{toast}</span>
          <button
            onClick={() => setToast(null)}
            className="text-ink-faint hover:text-ink"
            aria-label="Fermer"
          >
            ×
          </button>
        </div>
      )}

      {/* Dépenses (donut) */}
      {summaryLoading ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">Chargement…</p>
        </Card>
      ) : summaryRows.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">
            Aucune dépense catégorisée. Importez des transactions et assignez-leur une catégorie
            depuis la page Transactions.
          </p>
        </Card>
      ) : (
        <Card className="animate-rise">
          <div className="mb-4 flex items-baseline justify-between">
            <h3 className="font-display text-lg tracking-tight">Dépenses</h3>
            <span className="tnum text-sm font-medium">{formatEur(total)}</span>
          </div>
          <div className="flex items-center gap-8 max-md:flex-col max-md:items-start">
            <div className="h-52 w-52 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={summaryRows}
                    dataKey={(r: SummaryRow) => Number(r.total)}
                    nameKey="name"
                    innerRadius={64}
                    outerRadius={96}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {summaryRows.map((r, i) => (
                      <Cell key={r.categoryId ?? 'none'} fill={PALETTE[i % PALETTE.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex-1 space-y-2.5 self-stretch">
              {summaryRows.map((r, i) => {
                const pct = total > 0 ? (Number(r.total) / total) * 100 : 0;
                return (
                  <li key={r.categoryId ?? 'none'} className="flex items-center gap-3 text-sm">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: PALETTE[i % PALETTE.length] }}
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

      {/* Organisation des catégories */}
      <CategoriesCard grouped={grouped} loading={catLoading} onToast={setToast} />

      {/* Règles de catégorisation */}
      <RulesCard
        rules={rules ?? []}
        loading={rulesLoading}
        catOptions={catOptions}
        onToast={setToast}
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
  onToast: (msg: string) => void;
}) {
  const qc = useQueryClient();
  const [addingFor, setAddingFor] = useState<string | null>(null);

  const addSub = useMutation({
    mutationFn: ({ name, parentId }: { name: string; parentId: string }) =>
      api.post('/categories', { name, parentId }),
    onSuccess: () => {
      setAddingFor(null);
      onToast('Sous-catégorie ajoutée');
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (e) => onToast(e instanceof ApiError ? e.message : 'Échec de l’ajout'),
  });

  return (
    <Card className="animate-rise">
      <div className="mb-4">
        <h3 className="font-display text-lg tracking-tight">Organisation</h3>
        <p className="text-xs text-ink-faint">
          Regroupez vos catégories en sous-catégories pour affiner le suivi.
        </p>
      </div>
      {loading ? (
        <p className="py-6 text-sm text-ink-faint">Chargement…</p>
      ) : grouped.length === 0 ? (
        <p className="py-6 text-sm text-ink-faint">Aucune catégorie pour le moment.</p>
      ) : (
        <ul className="divide-y divide-line">
          {grouped.map(({ parent, children }) => (
            <li key={parent.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{parent.name}</span>
                <button
                  onClick={() => setAddingFor(addingFor === parent.id ? null : parent.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft hover:text-ink"
                >
                  <IconPlus width={13} height={13} />
                  sous-catégorie
                </button>
              </div>
              {children.length > 0 && (
                <ul className="mt-2 space-y-1 border-l border-line pl-4">
                  {children.map((c) => (
                    <li key={c.id} className="text-sm text-ink-soft">
                      {c.name}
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
                    label="Nom de la sous-catégorie"
                    placeholder="Ex. Restaurants"
                    className="w-56"
                    autoFocus
                    required
                  />
                  <Button type="submit" disabled={addSub.isPending}>
                    {addSub.isPending ? '…' : 'Ajouter'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setAddingFor(null)}>
                    Annuler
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
  onToast: (msg: string) => void;
  onRecategorize: () => void;
  recategorizing: boolean;
}) {
  const qc = useQueryClient();
  const [categoryId, setCategoryId] = useState('');

  const invalidateRules = () => qc.invalidateQueries({ queryKey: ['categories', 'rules'] });

  const addRule = useMutation({
    mutationFn: (body: { pattern: string; categoryId: string; priority?: number }) =>
      api.post<Rule>('/categories/rules', body),
    onSuccess: () => {
      void invalidateRules();
      onToast('Règle ajoutée');
      // Re-run categorization so the user sees the rule take effect immediately.
      onRecategorize();
    },
    onError: (e) => onToast(e instanceof ApiError ? e.message : 'Échec de l’ajout de la règle'),
  });

  const deleteRule = useMutation({
    mutationFn: (id: string) => api.del(`/categories/rules/${id}`),
    onSuccess: () => {
      void invalidateRules();
    },
    onError: (e) => onToast(e instanceof ApiError ? e.message : 'Échec de la suppression'),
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
          <h3 className="font-display text-lg tracking-tight">Règles de catégorisation</h3>
          <p className="text-xs text-ink-faint">
            Personnelles, stockées localement (jamais livrées) et appliquées avant les mots-clés
            intégrés.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={onRecategorize}
          disabled={recategorizing}
          className="shrink-0"
        >
          {recategorizing ? 'Recatégorisation…' : 'Recatégoriser'}
        </Button>
      </div>

      {loading ? (
        <p className="py-6 text-sm text-ink-faint">Chargement…</p>
      ) : rules.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">
          Aucune règle. Ajoutez-en une ci-dessous pour trier automatiquement vos opérations.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2.5 text-left font-medium">Mot-clé</th>
                <th className="py-2.5 text-left font-medium">Catégorie</th>
                <th className="py-2.5 text-right font-medium">Priorité</th>
                <th className="py-2.5 pl-4 text-right font-medium">Action</th>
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
                      aria-label="Supprimer la règle"
                      title="Supprimer la règle"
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
          label="Mot-clé"
          placeholder="Ex. CARREFOUR"
          className="w-48"
          required
        />
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            Catégorie
          </span>
          <Select
            value={selectedCat}
            onChange={setCategoryId}
            options={catOptions}
            ariaLabel="Catégorie de la règle"
          />
        </label>
        <TextField
          id="rule-priority"
          name="priority"
          type="number"
          step="1"
          label="Priorité"
          placeholder="0"
          className="w-24"
        />
        <Button type="submit" disabled={addRule.isPending || catOptions.length === 0}>
          {addRule.isPending ? 'Ajout…' : 'Ajouter'}
        </Button>
      </form>
    </Card>
  );
}
