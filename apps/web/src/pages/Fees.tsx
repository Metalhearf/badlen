import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { TOOLTIP_STYLE } from '../lib/chart';
import { categoryLabel } from '../lib/assetClasses';
import { Button, Card, EmptyState, StatTile, Loading } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { InfoDot } from '../components/HoverCard';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { Money } from '../lib/privacy';

interface FeesData {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  pctOfInvested: number;
  avgTer: number | null;
  projected: { years: number; amount: number; ter: number };
  byAccount: { accountId: string; name: string; category: string; fees: number }[];
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    // Null when the line has no known price: neither its value nor the annual
    // cost its TER stands for can be stated.
    value: number | null;
    annualCost: number | null;
  }[];
}

const num2 = (n: number) => formatNumber(n, { decimals: 2 });

export function Fees() {
  const { t } = useTranslation('fees');
  const { data, error, isError, isFetching, refetch } = useQuery({
    queryKey: ['fees'],
    queryFn: () => api.get<FeesData>('/fees'),
  });

  // The error is asked about before the absence of data, because with the API down
  // both are true and only one of them is worth saying: this page sat on "Chargement
  // des frais…" for as long as the reader was willing to watch it.
  if (isError && !data)
    return <LoadError error={error} onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data) return <Loading label={t('loading')} />;

  /* Nothing declared and nothing to declare it on: no fee, no operation, no fund line
     and no invested value. Three large tiles reading 0,00 €, 0,00 % and a twenty-year
     projection of 0,00 € are three claims about a portfolio that does not exist. */
  const blank =
    data.totalPaid === 0 &&
    data.byAccount.length === 0 &&
    data.byYear.length === 0 &&
    data.funds.length === 0 &&
    data.investedValue === 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      {blank && (
        <EmptyState
          title={t('blank.title')}
          help={t('blank.help')}
          action={
            <Link to="/ajouter/titres">
              <Button>{t('blank.cta')}</Button>
            </Link>
          }
          footnote={t('blank.footnote')}
        />
      )}

      {!blank && (
        <>
          <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
            <StatTile
              card
              large
              money
              label={t('kpi.total')}
              value={formatEur(data.totalPaid)}
              sub={t('kpi.totalNote')}
              subClass="text-ink-faint"
            />
            <StatTile card large label={t('kpi.pct')} value={`${num2(data.pctOfInvested)} %`} />
            <StatTile
              card
              large
              money
              info={t('kpi.projectedInfo')}
              label={t('kpi.projected', { years: data.projected.years })}
              value={formatEur(data.projected.amount)}
              sub={
                data.avgTer != null
                  ? t('kpi.projectedNote', { ter: num2(data.projected.ter) })
                  : t('kpi.projectedNoteDefault', { ter: num2(data.projected.ter) })
              }
              subClass="text-ink-faint"
            />
          </div>

          <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
            <Card className="animate-rise">
              <h2 className="mb-4 font-display text-lg tracking-tight">{t('byAccount.title')}</h2>
              {data.byAccount.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byAccount.empty')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                      <th className="py-2 text-left font-medium">{t('byAccount.account')}</th>
                      <th className="py-2 text-right font-medium">{t('byAccount.fees')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byAccount.map((a) => (
                      <tr key={a.accountId} className="border-b border-line last:border-0">
                        <td className="py-2.5">
                          <span className="font-medium">{a.name}</span>
                          <span className="ml-2 text-xs text-ink-faint">
                            {categoryLabel(a.category)}
                          </span>
                        </td>
                        <td className="py-2.5 text-right tnum text-negative">
                          <Money>{formatEur(a.fees)}</Money>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card className="animate-rise">
              <h2 className="mb-4 font-display text-lg tracking-tight">{t('byYear.title')}</h2>
              {data.byYear.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byYear.empty')}</p>
              ) : (
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.byYear} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                      <XAxis
                        dataKey="year"
                        tick={{ fontSize: 11, fill: 'var(--ink-faint)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: 'var(--ink-faint)' }}
                        axisLine={false}
                        tickLine={false}
                        width={44}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        formatter={(v) => formatEur(chartNumber(v))}
                        cursor={{ fill: 'var(--surface-2)' }}
                      />
                      <Bar dataKey="fees" radius={[4, 4, 0, 0]}>
                        {data.byYear.map((d) => (
                          <Cell key={d.year} fill="var(--negative)" />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          <Card className="animate-rise">
            <div className="mb-1 flex items-baseline justify-between">
              <h2 className="font-display text-lg tracking-tight">{t('funds.title')}</h2>
              <span className="text-xs uppercase tracking-wider text-ink-faint">
                {t('funds.subtitle')}
              </span>
            </div>
            <p className="mb-4 text-xs text-ink-faint">{t('funds.hint')}</p>
            {data.funds.length === 0 ? (
              <p className="py-4 text-sm text-ink-faint">{t('funds.empty')}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                    <th className="py-2 text-left font-medium">{t('funds.name')}</th>
                    <th className="py-2 text-right font-medium">{t('funds.value')}</th>
                    <th className="py-2 text-right font-medium">
                      <span className="inline-flex items-center gap-1">
                        {t('funds.terCol')}
                        <InfoDot
                          text={t('funds.terInfo')}
                          title={t('funds.terCol')}
                          align="right"
                        />
                      </span>
                    </th>
                    <th className="py-2 text-right font-medium">{t('funds.annualCost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.funds.map((f) => (
                    <FundRow key={f.holdingId} fund={f} />
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-4 text-xs text-ink-faint">{t('note')}</p>
          </Card>
        </>
      )}
    </div>
  );
}

function FundRow({ fund }: { fund: FeesData['funds'][number] }) {
  const { t } = useTranslation('fees');
  const qc = useQueryClient();
  const [ter, setTer] = useState(fund.ter != null ? String(fund.ter) : '');
  const mut = useMutation({
    // The line's own route, the one that repairs any of its fields. The TER used to have
    // a route of its own and was the only thing a held line would let anybody change.
    mutationFn: (value: string | null) =>
      api.patch(`/accounts/${fund.accountId}/holdings/${fund.holdingId}`, { ter: value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fees'] }),
  });
  const commit = () => {
    const raw = ter.trim().replace(',', '.');
    // The shape the API accepts: a percentage from 0 to 100, four decimals. Sent as the
    // string that was typed, so the value that lands in the column is the one read here.
    if (raw !== '' && !/^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/.test(raw)) return;
    const next = raw === '' ? null : raw;
    if (next === (fund.ter != null ? String(fund.ter) : null)) return;
    mut.mutate(next);
  };
  return (
    <tr className="border-b border-line last:border-0">
      <td className="py-2.5">
        <span className="font-medium">{fund.name}</span>
        <span className="ml-2 text-xs text-ink-faint">{fund.accountName}</span>
      </td>
      <td className="py-2.5 text-right tnum">
        {fund.value !== null ? <Money>{formatEur(fund.value)}</Money> : '—'}
      </td>
      <td className="py-2.5 text-right">
        <input
          value={ter}
          onChange={(e) => setTer(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          inputMode="decimal"
          placeholder={t('funds.terPlaceholder')}
          className="w-16 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2 py-1 text-right text-sm tnum text-ink focus:border-brand focus:outline-none"
        />
      </td>
      <td className="py-2.5 text-right tnum text-ink-soft">
        {fund.annualCost != null ? <Money>{formatEur(fund.annualCost)}</Money> : '—'}
      </td>
    </tr>
  );
}
