import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, SectionTitle } from '../../components/ui';
import { ChartFrame } from '../../components/ChartFrame';
import { LegendItem, Row, TooltipShell } from '../../components/analytics/chartKit';
import { AXIS, BAR_CURSOR, eurAxis, GRID } from '../../lib/chart';
import { formatEur } from '../../lib/format';
import { usePrivacyFormat } from '../../lib/privacy';
import type { PerformanceAnnual } from '../../lib/portfolioPerformance';
import { seriesData, wholeEur } from '../../lib/chartData';

/**
 * Four things have to be told apart here (money paid in, money taken out, a market gain,
 * a market loss) and the app owns one pair of hues.
 *
 * So the hue answers *which series*, and never the sign: `--c-other` for the contributions,
 * `--positive` and `--negative` for the market. That pair is polarity, read as good and bad
 * everywhere else, and lending it to the contributions would call a withdrawal a loss.
 * Selling to buy a flat is not a loss, and a year drawn red would say it was.
 *
 * What takes value away is hatched instead, in both series alike: one rule rather than the
 * two the card used to apply. The chart was readable through colour alone before, which is
 * no cue for a reader who cannot separate the two hues; the hatch and the zero line survive
 * that reader and a greyscale print, the way `OutageMark` does.
 */
const OUT_HATCH = 'cg-hatch-out';
const LOSS_HATCH = 'cg-hatch-loss';
const hatchFill = (id: string) => `url(#${id})`;
// The same hatch as a CSS ground, for the legend swatches and the hover bubble's dots.
const hatchSwatch = (color: string) =>
  `repeating-linear-gradient(45deg, ${color} 0 2px, var(--surface) 2px 4px)`;
const OUT_SWATCH = hatchSwatch('var(--c-other)');
const LOSS_SWATCH = hatchSwatch('var(--negative)');

/** The stripes, tiled over a ground of the series' own hue. */
function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern
      id={id}
      patternUnits="userSpaceOnUse"
      width="6"
      height="6"
      patternTransform="rotate(45)"
    >
      <rect width="6" height="6" fill={color} />
      <rect width="3" height="6" fill="var(--surface)" />
    </pattern>
  );
}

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
  const shown = {
    deposit: rows.some((r) => r.apports >= 0),
    withdrawal: rows.some((r) => r.apports < 0),
    gain: rows.some((r) => r.gainEur >= 0),
    loss: rows.some((r) => r.gainEur < 0),
  };
  return (
    <Card className="animate-rise">
      <SectionTitle
        className="mb-4"
        title={t('evolution.contrib.title')}
        info={t('evolution.contrib.info')}
      />
      <ChartFrame
        className="h-72"
        name={t('evolution.contrib.title')}
        data={seriesData(rows, { name: t('common:chart.year'), label: (r) => String(r.year) }, [
          { name: t('evolution.contrib.deposit'), value: (r) => r.apports, format: wholeEur },
          { name: t('evolution.contrib.gain'), value: (r) => r.gainEur, format: wholeEur },
        ])}
      >
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <Hatch id={OUT_HATCH} color="var(--c-other)" />
            <Hatch id={LOSS_HATCH} color="var(--negative)" />
          </defs>
          <CartesianGrid {...GRID} />
          {/* The grid draws every tick alike, so nothing told the two sides of zero apart
              until this line did. */}
          <ReferenceLine y={0} stroke="var(--line-strong)" />
          <XAxis dataKey="year" {...AXIS} />
          <YAxis {...eurAxis(pf)} />
          <Tooltip isAnimationActive={false} content={<ContribGainTooltip />} cursor={BAR_CURSOR} />
          <Bar dataKey="apports" stackId="cg" isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.year} fill={r.apports < 0 ? hatchFill(OUT_HATCH) : 'var(--c-other)'} />
            ))}
          </Bar>
          <Bar dataKey="gainEur" stackId="cg" radius={[2, 2, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell
                key={r.year}
                fill={r.gainEur >= 0 ? 'var(--positive)' : hatchFill(LOSS_HATCH)}
              />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>
      {/* Four fills, so four entries, each carrying the fill its own bars carry. The card
          announced one swatch in `--brand` for a series it draws in two other variables:
          the same colour today, and silently apart the day either of them moves. */}
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
        {shown.deposit && (
          <LegendItem color="var(--c-other)" label={t('evolution.contrib.deposit')} />
        )}
        {shown.withdrawal && (
          <LegendItem color={OUT_SWATCH} label={t('evolution.contrib.withdrawal')} />
        )}
        {shown.gain && <LegendItem color="var(--positive)" label={t('evolution.contrib.gain')} />}
        {shown.loss && <LegendItem color={LOSS_SWATCH} label={t('evolution.contrib.loss')} />}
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
  const out = p.apports < 0;
  const loss = p.gainEur < 0;
  return (
    <TooltipShell title={String(label)}>
      <Row
        color={out ? OUT_SWATCH : 'var(--c-other)'}
        label={t(out ? 'evolution.contrib.withdrawal' : 'evolution.contrib.deposit')}
        value={formatEur(p.apports)}
      />
      <Row
        color={loss ? LOSS_SWATCH : 'var(--positive)'}
        label={t(loss ? 'evolution.contrib.loss' : 'evolution.contrib.gain')}
        value={formatEur(p.gainEur)}
      />
    </TooltipShell>
  );
}
