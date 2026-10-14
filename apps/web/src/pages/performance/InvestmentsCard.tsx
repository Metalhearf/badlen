import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card, StatTile } from '../../components/ui';
import { LotCoverageNote } from '../../components/LotCoverageNote';
import { SeriesGapNote } from '../../components/PriceFreshness';
import { formatEur, formatNumber, formatPct, signClass } from '../../lib/format';
import { Money } from '../../lib/privacy';
import {
  perfNum2,
  perfPct,
  perfPctSigned,
  type PerformanceAnnual,
  type PerformanceData,
} from '../../lib/portfolioPerformance';

/**
 * The current year's net-worth change and its two drivers, on one line.
 *
 * One line and not a card of its own: the split it states is the last row of « Apports
 * vs gains par année » below, and its four euro figures are the last row of the annual
 * table. On the demonstration account those are 205 653,84 €, 218 669,67 €, +12 381,21 €
 * and +634,62 €, and the table prints the same four in its 2026 row. The variation is that
 * table's last column now, so what this line adds is where it sits: the year under way, at
 * the top of the page rather than at the foot of a seventeen-row table.
 *
 * It sits under the invested-portfolio grid and not inside it: the scope is the whole net
 * worth, not the invested lines, so it names that scope and stands behind its own rule.
 */
function NetWorthBridge({ annual }: { annual: PerformanceAnnual[] }) {
  const { t } = useTranslation('analytics');
  const y = annual.at(-1);
  if (!y) return null;
  // Without the dated lots there is no split: every euro of the rise would be booked as a
  // market gain and the contributions would read zero. The notes above say why.
  if (y.gainEur === null || y.apports === null) return null;
  const gainEur = y.gainEur;
  const variation = y.end - y.start;
  const sign = (n: number) => `${n >= 0 ? '+' : '-'}${formatEur(Math.abs(n))}`;
  const figure = (label: string, value: number, color?: string) => (
    <span className="flex items-center gap-2">
      {color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />}
      <span className="text-ink-soft">{label}</span>
      <span className={clsx('tnum font-medium', signClass(value))}>
        <Money>{sign(value)}</Money>
      </span>
    </span>
  );
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
      <span className="text-xs uppercase tracking-wider text-ink-faint">
        {t('bridge.scope', { year: y.year })}
      </span>
      {figure(t('bridge.variation'), variation)}
      {/* The same two labels and the same two colours as the legend of the yearly chart
          further down, because these are that chart's last bar read out. */}
      {figure(t('evolution.contrib.netContributions'), y.apports, 'var(--c-other)')}
      {figure(
        t('evolution.contrib.gains'),
        gainEur,
        gainEur >= 0 ? 'var(--positive)' : 'var(--negative)',
      )}
    </div>
  );
}

/**
 * Performance metrics for the invested portfolio (stocks and funds), not the
 * global net worth. Compact tile grid, null values shown as a dash.
 */
export function PerformanceInvestmentsCard({ perf }: { perf: PerformanceData | undefined }) {
  const { t } = useTranslation('wealth');

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg tracking-tight">{t('perf.title')}</h2>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('perf.subtitle')}
        </span>
      </div>

      {!perf ? (
        <p className="py-6 text-sm text-ink-faint">{t('perf.loading')}</p>
      ) : (
        <InvestmentsFigures perf={perf} />
      )}
    </Card>
  );
}

/**
 * The tiles and the notes of the card above, once there is an answer to draw them from.
 *
 * A component of its own and not a branch of that card, so the summary is read from an
 * answer the type carries rather than asserted on every tile.
 */
function InvestmentsFigures({ perf }: { perf: PerformanceData }) {
  const { t } = useTranslation('wealth');
  const s = perf.summary;
  const gainClass = s.unrealizedGain != null ? signClass(s.unrealizedGain) : 'text-ink';

  return (
    <>
      <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
        <StatTile
          label={t('perf.invested.label')}
          money={s.contributionsNet != null}
          value={s.contributionsNet != null ? formatEur(s.contributionsNet) : '—'}
          // Where this euro figure came from, on the figure itself, because the four
          // tiles below it are dashes on this path: the amounts typed on the lines
          // answer what went in, and nothing answers when. The note under the grid
          // carries the other half of the sentence.
          sub={s.contributionsSource === 'costBasis' ? t('perf.invested.fromCostBasis') : undefined}
          subClass="text-ink-faint"
          info={t('perf.invested.info')}
        />
        <StatTile
          label={t('perf.investedValue.label')}
          money
          value={formatEur(s.investedValue ?? 0)}
          info={t('perf.investedValue.info')}
        />
        <StatTile
          label={t('perf.unrealizedGain.label')}
          money={s.unrealizedGain != null}
          value={s.unrealizedGain != null ? formatEur(s.unrealizedGain) : '—'}
          valueClass={gainClass}
          sub={s.unrealizedGainPct != null ? formatPct(s.unrealizedGainPct) : undefined}
          info={t('perf.unrealizedGain.info')}
        />
        <StatTile
          label={t('perf.tri.label')}
          value={perfPctSigned(s.tri)}
          valueClass={s.tri != null ? signClass(s.tri) : 'text-ink'}
          info={t('perf.tri.info')}
        />
        <StatTile
          label={t('perf.ttwr.label')}
          value={perfPctSigned(s.ttwr)}
          valueClass={s.ttwr != null ? signClass(s.ttwr) : 'text-ink'}
          info={t('perf.ttwr.info')}
        />
        <StatTile
          label={t('perf.volatility.label')}
          value={perfPct(s.volatility)}
          info={t('perf.volatility.info')}
        />
        <StatTile
          label={t('perf.sharpe.label')}
          value={perfNum2(s.sharpe)}
          info={t('perf.sharpe.info', {
            rate: formatNumber(s.riskFreePct, { maxDecimals: 2 }),
          })}
        />
      </div>
      {perf.note && <p className="mt-4 text-xs text-ink-faint">{perf.note}</p>}
      {/* The returns, the volatility and the Sharpe on this card are all
              chained from the month-end points, so the caveat belongs beside them
              and not under one chart further down. */}
      <SeriesGapNote gap={perf.seriesGap} />
      {/* What the figures above cover, in up to two sentences. Which lines first: a
              line nothing quotes weighs zero in the invested value, so its cost is left
              out with it and the tiles describe the quoted lines only -- said here and
              not by SeriesGapNote, which is about the freshness of the curve's points and
              not about the sign of a plus-value. Then what the dated lots do and do not
              cover: a book with none states its money-in off the amounts typed on its
              lines and leaves the returns blank, a book half covered by lots states
              neither. */}
      <LotCoverageNote
        coverage={perf.lotCoverage}
        contributionsSource={perf.summary.contributionsSource}
      />
      {/* Last, under the rule: the headline figures of the whole net worth, which the
              waterfall card used to carry on its own. Below the invested notes rather than
              between them and their grid, so nothing separates a caveat from what it
              qualifies. */}
      <NetWorthBridge annual={perf.annual} />
    </>
  );
}
