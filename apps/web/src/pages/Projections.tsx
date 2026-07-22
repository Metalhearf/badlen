import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card } from '../components/ui';
import { formatEur } from '../lib/format';

// Small inline checkmark (no dedicated icon in the exported lucide set).
function CheckMark() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
}
interface AnalyticsResponse {
  rate: number;
  milestones: Milestone[];
  series: { date: string; total: number }[];
}

// "50 k€", "1 M€", "1,5 M€".
function formatThreshold(v: number): string {
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${(Number.isInteger(m) ? String(m) : m.toFixed(1)).replace('.', ',')} M€`;
  }
  return `${Math.round(v / 1000)} k€`;
}

// "2021-04" -> "avr. 2021".
function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

export function Projections() {
  const { t } = useTranslation('analytics');
  const [rate, setRate] = useState(5);
  const [seeded, setSeeded] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'projections', rate],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?rate=${rate}`),
  });

  // Picks up the default rate returned by the API on first load.
  useEffect(() => {
    if (data && !seeded) {
      setRate(data.rate);
      setSeeded(true);
    }
  }, [data, seeded]);

  const milestones = data?.milestones ?? [];
  const nextIdx = milestones.findIndex((m) => !m.reached);

  // Forward projection of net worth: compound the latest value at the chosen
  // annual rate. Matches the table's projected dates (same growth model).
  const latestNet = data?.series?.length ? data.series[data.series.length - 1]!.total : 0;
  const projection = useMemo(() => {
    if (latestNet <= 0) return [];
    const startYear = new Date().getFullYear();
    const g = 1 + rate / 100;
    const target = milestones[milestones.length - 1]?.threshold ?? latestNet * 4;
    let horizon = 30;
    if (rate > 0 && target > latestNet) {
      horizon = Math.min(40, Math.ceil(Math.log(target / latestNet) / Math.log(g)) + 2);
    }
    return Array.from({ length: horizon + 1 }, (_, y) => ({
      year: startYear + y,
      value: Math.round(latestNet * g ** y),
    }));
  }, [latestNet, rate, milestones]);
  const endVal = projection.length ? projection[projection.length - 1]!.value : 0;
  const refLines = milestones.filter((m) => m.threshold > latestNet && m.threshold <= endVal);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('projections.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('projections.subtitle')}</p>
      </div>

      {projection.length > 1 && (
        <Card className="animate-rise">
          <h3 className="mb-4 font-display text-lg tracking-tight">{t('projections.curveTitle')}</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={projection} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id="pj" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  minTickGap={32}
                />
                <YAxis
                  width={52}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line-strong)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12,
                  }}
                  formatter={(v: number) => [formatEur(v), t('projections.curveTooltip')]}
                  labelFormatter={(v: number) => String(v)}
                />
                {refLines.map((m) => (
                  <ReferenceLine
                    key={m.threshold}
                    y={m.threshold}
                    stroke="var(--line-strong)"
                    strokeDasharray="3 3"
                    label={{
                      value: formatThreshold(m.threshold),
                      position: 'insideTopRight',
                      fill: 'var(--ink-faint)',
                      fontSize: 10,
                    }}
                  />
                ))}
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill="url(#pj)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-xs text-ink-faint">{t('projections.curveNote')}</p>
        </Card>
      )}

      <Card className="animate-rise">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg tracking-tight">{t('projections.milestones')}</h3>
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            {t('projections.growth')}
            <input
              type="number"
              value={rate}
              min={-100}
              max={1000}
              step={0.5}
              onChange={(e) => setRate(Number(e.target.value))}
              className="w-20 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink focus:border-brand focus:outline-none"
            />
            <span>{t('projections.perYear')}</span>
          </label>
        </div>

        {isLoading && !data ? (
          <p className="py-8 text-sm text-ink-faint">{t('projections.loading')}</p>
        ) : milestones.length === 0 ? (
          <p className="max-w-prose py-8 text-ink-soft">{t('projections.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  <th className="py-2.5 pl-2 text-left font-medium">{t('projections.milestone')}</th>
                  <th className="py-2.5 pr-2 text-right font-medium tnum">
                    {t('projections.ratePerYear', {
                      rate: String(data?.rate ?? rate).replace('.', ','),
                    })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {milestones.map((m, i) => {
                  const isNext = i === nextIdx;
                  return (
                    <tr
                      key={m.threshold}
                      className={`border-b border-line last:border-0 ${
                        isNext ? 'bg-brand-soft' : ''
                      }`}
                    >
                      <td
                        className={`py-3 pl-2 font-medium tnum ${isNext ? 'text-brand' : 'text-ink'}`}
                      >
                        {formatThreshold(m.threshold)}
                      </td>
                      <td className="py-3 pr-2 text-right">
                        {m.reached ? (
                          <span className="inline-flex items-center gap-1.5 tnum text-positive">
                            <CheckMark />
                            {formatMonth(m.reached)}
                          </span>
                        ) : m.projected ? (
                          <span
                            className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                          >
                            {formatMonth(m.projected)}
                          </span>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-3 text-xs text-ink-faint">{t('projections.note')}</p>
      </Card>
    </div>
  );
}
