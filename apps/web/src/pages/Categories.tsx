import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { api } from '../lib/api';
import { Card } from '../components/ui';
import { formatEur } from '../lib/format';

interface SummaryRow {
  categoryId: string | null;
  name: string;
  total: string;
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

export function Categories() {
  const { data, isLoading } = useQuery({
    queryKey: ['categories', 'summary'],
    queryFn: () => api.get<SummaryRow[]>('/categories/summary'),
  });

  const total = useMemo(() => (data ?? []).reduce((s, r) => s + Number(r.total), 0), [data]);

  if (isLoading) return <p className="text-sm text-ink-faint">Chargement…</p>;

  const rows = data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Catégories</h2>
        <p className="mt-1 text-sm text-ink-soft">Répartition de vos dépenses par catégorie.</p>
      </div>

      {rows.length === 0 ? (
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
                    data={rows}
                    dataKey={(r: SummaryRow) => Number(r.total)}
                    nameKey="name"
                    innerRadius={64}
                    outerRadius={96}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {rows.map((r, i) => (
                      <Cell key={r.categoryId ?? 'none'} fill={PALETTE[i % PALETTE.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex-1 space-y-2.5 self-stretch">
              {rows.map((r, i) => {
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
    </div>
  );
}
