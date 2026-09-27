import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { Card } from '../../components/ui';
import { ChartFrame } from '../../components/ChartFrame';
import { LegendItem, Row, TooltipShell } from '../../components/analytics/chartKit';
import { AXIS, BAR_CURSOR, eurAxis, GRID } from '../../lib/chart';
import { formatEur } from '../../lib/format';
import { usePrivacyFormat } from '../../lib/privacy';
import type { PerformanceAnnual } from '../../lib/portfolioPerformance';

export function ContributionsVsGainsCard({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  // Years whose split is unknown are left out rather than drawn as a bar at zero,
  // which would read as a year with no contribution and no market move.
  const rows = annual.flatMap((a) =>
    a.apports === null || a.gainEur === null
      ? []
      : [{ year: a.year, apports: a.apports, gainEur: a.gainEur }],
  );
  if (rows.length === 0) return null;
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('evolution.contrib.title')}</h2>
      <ChartFrame className="h-72" name={t('evolution.contrib.title')}>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid {...GRID} />
          <XAxis dataKey="year" {...AXIS} />
          <YAxis {...eurAxis(pf)} />
          <Tooltip content={<ContribGainTooltip />} cursor={BAR_CURSOR} />
          <Bar dataKey="apports" stackId="cg" fill="var(--c-other)" isAnimationActive={false} />
          <Bar dataKey="gainEur" stackId="cg" radius={[2, 2, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.year} fill={r.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        <LegendItem color="var(--c-other)" label={t('evolution.contrib.netContributions')} />
        <LegendItem color="var(--brand)" label={t('evolution.contrib.gains')} />
      </ul>
    </Card>
  );
}

function ContribGainTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: { apports: number; gainEur: number } }>;
  label?: string | number;
}) {
  const { t } = useTranslation('analytics');
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <TooltipShell title={String(label)}>
      <Row
        color="var(--c-other)"
        label={t('evolution.contrib.netContributions')}
        value={formatEur(p.apports)}
      />
      <Row
        color={p.gainEur >= 0 ? 'var(--positive)' : 'var(--negative)'}
        label={t('evolution.contrib.gains')}
        value={formatEur(p.gainEur)}
      />
    </TooltipShell>
  );
}
