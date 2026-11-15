import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { PALETTE } from '../../lib/assetClasses';

import { chartNumber, formatNumber, pctSign } from '../../lib/format';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { partsData } from '../../lib/chartData';

/** What GET /positions/:id/composition answers with, when a source has a breakdown. */
interface Composition {
  sectors: { key: string; pct: number }[];
  holdings: { name: string; pct: number }[];
  source: string;
  fetchedAt: string;
}

/**
 * What one line is made of: its sector weightings as a ring, and the securities it holds.
 * Second inside a line's panel, right under its curve, because what a line *is* comes
 * before what was done to it.
 *
 * Fetched lazily from the keyless composition endpoint and drawing nothing at all when no
 * source has a breakdown, which is every coin and most shares. The route answers `null`
 * there, so the two lists are read off the body rather than through it.
 *
 * The same figures the Analyse tab aggregates over a whole account or category, where they
 * are weighted by what each line is worth: two different questions.
 */
export function LineComposition({ holdingId }: { holdingId: string }) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useQuery({
    queryKey: qk.positionComposition(holdingId),
    queryFn: () => api.get<Composition | null>(`/positions/${holdingId}/composition`),
    staleTime: 60 * 60 * 1000,
  });

  const sectors = data?.sectors ?? [];
  const holdings = data?.holdings ?? [];
  if (isLoading || (sectors.length === 0 && holdings.length === 0)) return null;

  // Keep the top few sectors; fold the rest into "Autres" (colours never cycle).
  const max = Math.min(6, PALETTE.length - 1);
  const sorted = [...sectors].sort((a, b) => b.pct - a.pct);
  const shown = sorted.slice(0, max);
  const rest = sorted.slice(max).reduce((s, x) => s + x.pct, 0);
  const pie = [
    ...shown.map((s, i) => ({
      name: t(`positions.sector.${s.key}`, s.key),
      pct: s.pct,
      color: PALETTE[i]!,
    })),
    ...(rest > 0.05
      ? [{ name: t('positions.sectorOther'), pct: round1(rest), color: PALETTE[max]! }]
      : []),
  ];

  return (
    <section className="mb-6 border-t border-line pt-5">
      <h3 className="mb-4 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('positions.composition')}
      </h3>

      <div className="flex items-start gap-6 max-sm:flex-col">
        {pie.length > 0 && (
          <ChartFrame
            className="h-36 w-36 shrink-0"
            name={t('positions.composition')}
            data={partsData(
              pie.map((s) => ({ label: s.name, value: s.pct })),
              [t('positions.sectorsTitle')],
            )}
          >
            <PieChart>
              <Pie
                data={pie}
                dataKey="pct"
                nameKey="name"
                innerRadius={34}
                outerRadius={58}
                paddingAngle={1.5}
                stroke="var(--surface)"
                strokeWidth={2}
                /* The group holding the slices is a tab stop of recharts' own, announced
                   "group" with no name and with no way into the slices from it. The ring
                   is named on the `<svg>` above it. */
                rootTabIndex={-1}
              >
                {pie.map((s) => (
                  <Cell key={s.name} fill={s.color} />
                ))}
              </Pie>
              <Tooltip
                isAnimationActive={false}
                content={<ChartTooltip />}
                formatter={(v, n) => [`${oneDecimal(chartNumber(v))}${pctSign()}`, n]}
              />
            </PieChart>
          </ChartFrame>
        )}

        {/* Two equal columns: sectors and top holdings, six each. */}
        <div className="grid flex-1 grid-cols-2 gap-x-8 gap-y-4 max-sm:grid-cols-1">
          {pie.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('positions.sectorsTitle')}
              </p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {pie.map((s) => (
                  <li key={s.name} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: s.color }}
                      />
                      <span className="truncate text-ink-soft">{s.name}</span>
                    </span>
                    <span className="tnum shrink-0 text-ink">{oneDecimal(s.pct)}&#8239;%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {holdings.length > 0 &&
            (() => {
              const topH = [...holdings].sort((a, b) => b.pct - a.pct).slice(0, 6);
              // The rest of the fund, spread over its (many) other positions.
              const restH = round1(Math.max(0, 100 - topH.reduce((s, h) => s + h.pct, 0)));
              return (
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
                    {t('positions.topHoldings')}
                  </p>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {topH.map((h) => (
                      <li key={h.name} className="flex items-center justify-between gap-3">
                        <span className="truncate text-ink-soft">{h.name}</span>
                        <span className="tnum shrink-0 text-ink">{oneDecimal(h.pct)}&#8239;%</span>
                      </li>
                    ))}
                    {restH > 0.05 && (
                      <li className="flex items-center justify-between gap-3">
                        <span className="truncate text-ink-faint">
                          {t('positions.sectorOther')}
                        </span>
                        <span className="tnum shrink-0 text-ink-faint">
                          {oneDecimal(restH)}&#8239;%
                        </span>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })()}
        </div>
      </div>
    </section>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const oneDecimal = (n: number) => formatNumber(n, { decimals: 1 });
