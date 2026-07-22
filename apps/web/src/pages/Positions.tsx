import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card, StatTile } from '../components/ui';
import { formatEur, formatPct, signClass } from '../lib/format';
import { readDateFormat, formatDate } from '../lib/prefs';
import { IconArrowUp, IconArrowDown } from '../components/icons';

interface PositionRow {
  id: string;
  name: string;
  ticker: string | null;
  isin: string | null;
  kind: string;
  accountName: string;
  accountType: string;
  accountOpenedAt: string | null;
  quantity: number;
  costBasisUnit: number | null;
  price: number;
  value: number;
  weight: number;
  gainAbs: number | null;
  gainPct: number | null;
  feesTotal: number | null;
  spark: number[];
}
interface PositionsData {
  summary: { unrealized: number; realized: number; total: number };
  positions: PositionRow[];
}
interface PositionDetail {
  history: { date: string; value: number }[];
  lots: { date: string; type: string; quantity: number; unitPrice: number; perfSince: number | null }[];
}

type SortKey = 'name' | 'kind' | 'quantity' | 'costBasisUnit' | 'price' | 'value' | 'weight' | 'gainAbs' | 'gainPct';

// Format a quantity with up to 4 decimals, French style.
function formatQty(q: number): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format(q);
}
function formatWeight(w: number): string {
  return `${w.toFixed(1).replace('.', ',')} %`;
}

// The positions body: summary tiles, the positions table and the expandable
// detail. Rendered without a page header so it can live as a tab of Patrimoine.
export function PositionsView() {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useQuery({
    queryKey: ['positions'],
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'value',
    dir: 'desc',
  });
  const [expanded, setExpanded] = useState<string | null>(null);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }));

  const sorted = useMemo(() => {
    const rows = data?.positions ?? [];
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'name') cmp = a.name.localeCompare(b.name);
      else if (sort.key === 'kind') cmp = a.kind.localeCompare(b.kind);
      else {
        const av = (a[sort.key] ?? -Infinity) as number;
        const bv = (b[sort.key] ?? -Infinity) as number;
        cmp = av - bv;
      }
      return cmp * dir;
    });
  }, [data, sort]);

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  return (
    <>
      <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
            <SummaryCard title={t('positions.summaryUnrealized')} value={data.summary.unrealized} tone />
            <SummaryCard
              title={t('positions.summaryRealized')}
              value={data.summary.realized}
              tone
              note={t('positions.summaryRealizedNote')}
            />
            <SummaryCard title={t('positions.summaryTotal')} value={data.summary.total} tone />
          </div>

          {(() => {
            const top = [...data.positions].sort((a, b) => b.weight - a.weight)[0];
            if (!top) return null;
            return (
              <Card className="animate-rise">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-prose">
                    <h3 className="font-display text-lg tracking-tight">
                      {t('positions.diversTitle')}
                    </h3>
                    <p className="mt-1 text-sm text-ink-soft">{t('positions.diversNote')}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs uppercase tracking-wider text-ink-faint">
                      {t('positions.diversTop')}
                    </p>
                    <p className="tnum font-display text-2xl tracking-tight">
                      {formatWeight(top.weight)}
                    </p>
                    <p className="text-xs text-ink-faint">{top.name}</p>
                  </div>
                </div>
              </Card>
            );
          })()}

          <FiscalCard positions={data.positions} />

          <Card className="animate-rise overflow-hidden !p-0">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h3 className="font-display text-lg tracking-tight">{t('positions.tableTitle')}</h3>
                <p className="text-xs text-ink-faint">{t('positions.tableSubtitle')}</p>
              </div>
              <span className="tnum text-sm font-medium">
                {formatEur(sorted.reduce((s, p) => s + p.value, 0))}
              </span>
            </div>

            {sorted.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink-faint">{t('positions.empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                      <SortTh label={t('positions.colName')} col="name" sort={sort} onClick={toggleSort} className="pl-5 text-left" />
                      <SortTh label={t('positions.colKind')} col="kind" sort={sort} onClick={toggleSort} className="text-left" />
                      <SortTh label={t('positions.colQuantity')} col="quantity" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colCostBasis')} col="costBasisUnit" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colPrice')} col="price" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colValue')} col="value" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colWeight')} col="weight" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colGainAbs')} col="gainAbs" sort={sort} onClick={toggleSort} className="text-right" />
                      <SortTh label={t('positions.colGainPct')} col="gainPct" sort={sort} onClick={toggleSort} className="text-right" />
                      <th className="py-2.5 pr-5 pl-4 text-right font-medium">{t('positions.colTrend')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((p) => (
                      <Fragment key={p.id}>
                        <tr
                          onClick={() => setExpanded((e) => (e === p.id ? null : p.id))}
                          className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-2"
                        >
                          <td className="py-3 pl-5">
                            <span className="font-medium">{p.name}</span>
                            {p.ticker && <span className="ml-2 text-xs text-ink-faint">{p.ticker}</span>}
                          </td>
                          <td className="py-3">
                            <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-soft">
                              {t(`positions.kind.${p.kind}`, { defaultValue: p.kind })}
                            </span>
                          </td>
                          <td className="py-3 text-right tnum">{formatQty(p.quantity)}</td>
                          <td className="py-3 text-right tnum">
                            {p.costBasisUnit !== null ? formatEur(p.costBasisUnit) : '—'}
                          </td>
                          <td className="py-3 text-right tnum">{formatEur(p.price)}</td>
                          <td className="py-3 text-right tnum font-medium">{formatEur(p.value)}</td>
                          <td className="py-3 text-right tnum text-ink-soft">{formatWeight(p.weight)}</td>
                          <td className={clsx('py-3 text-right tnum', p.gainAbs !== null ? signClass(p.gainAbs) : 'text-ink-faint')}>
                            {p.gainAbs !== null ? `${p.gainAbs >= 0 ? '+' : ''}${formatEur(p.gainAbs)}` : '—'}
                          </td>
                          <td className={clsx('py-3 text-right tnum', p.gainPct !== null ? signClass(p.gainPct) : 'text-ink-faint')}>
                            {p.gainPct !== null ? formatPct(p.gainPct) : '—'}
                          </td>
                          <td className="py-3 pr-5 pl-4">
                            <div className="ml-auto h-8 w-24">
                              <Sparkline data={p.spark} up={(p.gainAbs ?? 0) >= 0} />
                            </div>
                          </td>
                        </tr>
                        {expanded === p.id && (
                          <tr className="border-b border-line bg-surface-2/40">
                            <td colSpan={10} className="px-5 py-5">
                              <PositionDetailPanel id={p.id} name={p.name} feesTotal={p.feesTotal} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
    </>
  );
}

/* Rough tax on positive unrealized gains, and the incentive to hold to the
 * PEA (5y) / AV (8y) maturity where only social charges remain. */
function FiscalCard({ positions }: { positions: PositionRow[] }) {
  const { t } = useTranslation('wealth');
  const PFU = 0.3;
  const SOCIAL = 0.172;
  const now = Date.now();
  // Is the wrapper past its tax maturity (PEA 5 years, AV 8 years from opening)?
  const isMatured = (p: PositionRow): boolean => {
    if (p.accountType !== 'pea' && p.accountType !== 'av') return false;
    if (!p.accountOpenedAt) return false;
    const d = new Date(p.accountOpenedAt);
    d.setFullYear(d.getFullYear() + (p.accountType === 'pea' ? 5 : 8));
    return now >= d.getTime();
  };
  let taxNow = 0;
  let taxMatured = 0;
  let any = false;
  for (const p of positions) {
    if (p.gainAbs == null || p.gainAbs <= 0) continue;
    any = true;
    const isWrapper = p.accountType === 'pea' || p.accountType === 'av';
    // Today's rate reflects the actual maturity status; "matured" is the target.
    taxNow += p.gainAbs * (isWrapper && isMatured(p) ? SOCIAL : PFU);
    taxMatured += p.gainAbs * (isWrapper ? SOCIAL : PFU);
  }
  if (!any) return null;
  return (
    <Card className="animate-rise">
      <div className="mb-4 flex items-baseline justify-between">
        <h3 className="font-display text-lg tracking-tight">{t('positions.fiscalTitle')}</h3>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('positions.fiscalSubtitle')}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <StatTile label={t('positions.fiscalToday')} value={formatEur(taxNow)} valueClass="text-negative" />
        <StatTile label={t('positions.fiscalMatured')} value={formatEur(taxMatured)} />
        <StatTile
          label={t('positions.fiscalSaving')}
          value={formatEur(taxNow - taxMatured)}
          valueClass="text-positive"
          info={t('positions.fiscalSavingInfo')}
        />
      </div>
      <p className="mt-4 text-xs text-ink-faint">{t('positions.fiscalNote')}</p>
    </Card>
  );
}

function SummaryCard({
  title,
  value,
  tone,
  note,
}: {
  title: string;
  value: number;
  tone?: boolean;
  note?: string;
}) {
  return (
    <StatTile
      card
      large
      label={title}
      value={`${tone && value >= 0 ? '+' : ''}${formatEur(value)}`}
      valueClass={tone ? signClass(value) : 'text-ink'}
      sub={note}
      subClass="text-ink-faint"
    />
  );
}

// Sortable header cell (local: the positions table has more columns than accounts).
function SortTh({
  label,
  col,
  sort,
  onClick,
  className,
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onClick: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={clsx('py-2.5 font-medium', className)}>
      <button
        onClick={() => onClick(col)}
        className={clsx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}
      >
        {label}
        {active &&
          (sort.dir === 'asc' ? (
            <IconArrowUp width={12} height={12} />
          ) : (
            <IconArrowDown width={12} height={12} />
          ))}
      </button>
    </th>
  );
}

// Mini trend line, no axes.
function Sparkline({ data, up }: { data: number[]; up: boolean }) {
  if (data.length < 2) return <span className="block text-right text-xs text-ink-faint">—</span>;
  const color = up ? 'var(--positive)' : 'var(--negative)';
  const chartData = data.map((value, i) => ({ i, value }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
        <Line type="monotone" dataKey="value" stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function PositionDetailPanel({
  id,
  name,
  feesTotal,
}: {
  id: string;
  name: string;
  feesTotal: number | null;
}) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useQuery({
    queryKey: ['position', id],
    queryFn: () => api.get<PositionDetail>(`/positions/${id}`),
  });
  const dateFmt = readDateFormat();
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(new Date(v))
      : formatDate(v, dateFmt);

  return (
    <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('positions.valueOverTime', { name })}
        </p>
        {isLoading || !data ? (
          <p className="text-sm text-ink-faint">{t('loading')}</p>
        ) : data.history.length < 2 ? (
          <p className="text-sm text-ink-faint">{t('positions.notEnoughHistory')}</p>
        ) : (
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.history} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id={`pos-${id}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  minTickGap={32}
                  tickFormatter={formatTick}
                />
                <YAxis
                  width={48}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--line-strong)' }}
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line-strong)',
                    borderRadius: 8,
                    fontSize: 13,
                    color: 'var(--ink)',
                  }}
                  labelFormatter={(label) => formatDate(String(label))}
                  formatter={(v: number) => [formatEur(v), t('positions.tooltipValue')]}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill={`url(#pos-${id})`}
                />
                {/* Buy/sell lots, snapped to the nearest point on the curve. */}
                {data.lots.map((l, i) => {
                  const t0 = new Date(l.date).getTime();
                  const near = data.history.reduce((a, b) =>
                    Math.abs(new Date(b.date).getTime() - t0) < Math.abs(new Date(a.date).getTime() - t0) ? b : a,
                  );
                  return (
                    <ReferenceDot
                      key={`${l.date}-${i}`}
                      x={near.date}
                      y={near.value}
                      r={3}
                      fill={l.type === 'sell' ? 'var(--negative)' : 'var(--brand)'}
                      stroke="var(--surface)"
                      strokeWidth={1.5}
                      isFront
                    />
                  );
                })}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {data && (
      <div>
        {feesTotal !== null && feesTotal > 0 && (
          <div className="mb-3 flex items-baseline justify-between rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2">
            <span className="text-xs uppercase tracking-wider text-ink-faint">
              {t('positions.feesTotal')}
            </span>
            <span className="tnum text-sm font-medium">{formatEur(feesTotal)}</span>
          </div>
        )}
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('positions.lotsTitle')} {data.lots.length > 0 && `(${data.lots.length})`}
        </p>
        {data.lots.length === 0 ? (
          <div className="rounded-[var(--radius-sm)] border border-dashed border-line px-4 py-6 text-sm text-ink-faint">
            {t('positions.lotsEmpty')}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-line">
            <table className="w-full min-w-[26rem] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  <th className="py-2 pl-3 text-left font-medium">{t('positions.lotDate')}</th>
                  <th className="py-2 text-left font-medium">{t('positions.lotType')}</th>
                  <th className="py-2 text-right font-medium">{t('positions.lotQuantity')}</th>
                  <th className="py-2 text-right font-medium">{t('positions.lotUnitPrice')}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t('positions.lotPerfSince')}</th>
                </tr>
              </thead>
              <tbody>
                {data.lots.map((l, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    <td className="py-2 pl-3 tnum">{formatDate(l.date)}</td>
                    <td className="py-2">
                      <span
                        className={clsx(
                          'rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide',
                          l.type === 'sell'
                            ? 'bg-negative/10 text-negative'
                            : 'bg-brand-soft text-brand',
                        )}
                      >
                        {l.type === 'sell' ? t('positions.lotSell') : t('positions.lotBuy')}
                      </span>
                    </td>
                    <td className="py-2 text-right tnum">{formatQty(l.quantity)}</td>
                    <td className="py-2 text-right tnum">{formatEur(l.unitPrice)}</td>
                    <td className={clsx('py-2 pr-3 text-right tnum', l.perfSince !== null ? signClass(l.perfSince) : 'text-ink-faint')}>
                      {l.perfSince !== null ? formatPct(l.perfSince) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
