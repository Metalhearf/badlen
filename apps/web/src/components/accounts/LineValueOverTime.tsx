import { useTranslation } from 'react-i18next';
import { Area, AreaChart, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, eurAxis, eurTooltip, IN_FRONT, LINE_CURSOR } from '../../lib/chart';
import { dateLocale, formatDate, readDateFormat } from '../../lib/prefs';
import { usePrivacyFormat } from '../../lib/privacy';
import type { PositionDetail } from '../../lib/positions';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';

/**
 * What one line has been worth, with its buys and its sells marked on the curve.
 *
 * The first thing inside a line's panel, and now one of two: the panel is a reading of the
 * line and this is what a reader opens one to look at. It is drawn wherever the lines are
 * listed -- an account's own Lignes tab, and the overview of every line at once.
 *
 * No quantity sits beside it, and that absence is deliberate: the row the panel was opened
 * from prints it under the name of the line, and the form behind the pencil on that same
 * row carries it as a field or as a derived figure. A number repeated a third time is a
 * number three places can disagree about.
 *
 * `detail` is the answer the panel already asked for, passed in rather than fetched again.
 * Two of the nine fields of a lot are read from it and no more: the day, for where the mark
 * goes, and the side, for its colour.
 */
export function LineValueOverTime({
  name,
  detail,
  loading,
}: {
  name: string;
  detail: PositionDetail | null;
  loading: boolean;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const dateFmt = readDateFormat();
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: '2-digit' }).format(
          new Date(v),
        )
      : formatDate(v, dateFmt);

  return (
    <section className="mb-6">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('positions.valueOverTime', { name })}
      </h3>
      {loading || !detail ? (
        <p className="text-sm text-ink-faint">{t('loading')}</p>
      ) : detail.history.length < 2 ? (
        <p className="text-sm text-ink-faint">{t('positions.notEnoughHistory')}</p>
      ) : (
        <ChartFrame className="h-48" name={t('positions.valueOverTime', { name })}>
          <AreaChart data={detail.history} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="line-value" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="date" {...AXIS} minTickGap={32} tickFormatter={formatTick} />
            <YAxis {...eurAxis(pf)} />
            <Tooltip
              cursor={LINE_CURSOR}
              content={<ChartTooltip />}
              labelFormatter={(label) => formatDate(String(label))}
              formatter={eurTooltip(pf, t('positions.tooltipValue'))}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke="var(--brand)"
              strokeWidth={2}
              fill="url(#line-value)"
            />
            {/* Buy and sell orders, snapped to the nearest point on the curve. */}
            {detail.lots.map((l, i) => {
              const t0 = new Date(l.date).getTime();
              const near = detail.history.reduce((a, b) =>
                Math.abs(new Date(b.date).getTime() - t0) <
                Math.abs(new Date(a.date).getTime() - t0)
                  ? b
                  : a,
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
                  {...IN_FRONT}
                />
              );
            })}
          </AreaChart>
        </ChartFrame>
      )}
    </section>
  );
}
