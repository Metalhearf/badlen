import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, BAR_CURSOR } from '../../lib/chart';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, ToolShell } from './toolkit';
import { chartNumber, formatNumber, pctSign } from '../../lib/format';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { seriesData } from '../../lib/chartData';

const RATES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20];
const oneDp = (n: number) => formatNumber(n, { decimals: 1 });

export function RuleOf72() {
  const { t } = useTranslation('tools');
  const [rate, setRate] = usePersistentState('badlen:tools:r72:rate', 7);
  const years = rate > 0 ? 72 / rate : 0;
  const closest = RATES.reduce((a, b) => (Math.abs(b - rate) < Math.abs(a - rate) ? b : a));
  const data = RATES.map((r) => ({
    rate: `${r}${pctSign()}`,
    years: 72 / r,
    active: r === closest,
  }));

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('rule72.field.rate')}
            value={rate}
            onChange={setRate}
            step={0.5}
            min={0.1}
            max={100}
            decimals={1}
            unit="%"
          />
          <div className="rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium text-brand">{t('rule72.doublingIn')}</p>
            <p className="tnum font-display text-5xl tracking-tight text-brand">
              {t('common.yearsLabel', { years: oneDp(years) })}
            </p>
          </div>
          <div className="overflow-hidden rounded-[var(--radius-sm)] border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-ink-faint">
                  <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider">
                    {t('rule72.col.rate')}
                  </th>
                  <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider">
                    {t('rule72.col.doubling')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {RATES.map((r) => (
                  <tr key={r} className={r === closest ? 'bg-surface-2' : ''}>
                    <td className="tnum px-3 py-1.5">{r}&#8239;%</td>
                    <td className="tnum px-3 py-1.5 text-ink-soft">
                      {t('common.yearsLabel', { years: oneDp(72 / r) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      }
      result={
        <>
          <p className="mb-1 text-center text-sm text-ink-faint">{t('rule72.resultTitle')}</p>
          <p className="mb-4 text-center text-xs text-ink-faint">{t('rule72.resultSubtitle')}</p>
          <ChartFrame
            className="h-80"
            name={t('rule72.resultTitle')}
            typedInPage
            data={seriesData(data, { name: t('rule72.field.rate'), label: (d) => d.rate }, [
              {
                name: t('rule72.tooltipLabel'),
                value: (d) => d.years,
                format: (v) => t('common.yearsLabel', { years: oneDp(v) }),
              },
            ])}
          >
            <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
              <XAxis dataKey="rate" {...AXIS} minTickGap={8} />
              <YAxis
                width={44}
                {...AXIS}
                tickFormatter={(v: number) => t('common.yearsLabel', { years: v })}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={BAR_CURSOR}
                content={<ChartTooltip typedInPage />}
                formatter={(v) => [
                  t('common.yearsLabel', { years: oneDp(chartNumber(v)) }),
                  t('rule72.tooltipLabel'),
                ]}
              />
              <Bar dataKey="years" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                {data.map((d) => (
                  <Cell key={d.rate} fill={d.active ? 'var(--brand)' : 'var(--c-other)'} />
                ))}
              </Bar>
            </BarChart>
          </ChartFrame>
        </>
      }
    />
  );
}
