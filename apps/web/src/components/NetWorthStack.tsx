import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { CATEGORY_COLOR, categoryLabel } from '../lib/assetClasses';
import { OutageDot, hasOutagePoint, outageDash, outageSplit } from './OutageMark';
import { TooltipShell } from './analytics/chartKit';
import { formatEur, formatPercent } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { formatDate } from '../lib/prefs';
import { AXIS, eurAxis, LINE_CURSOR } from '../lib/chart';
import { ChartFrame } from './ChartFrame';

/**
 * The wealth curve taken apart: one band per asset category, stacked to the gross
 * wealth, in euros.
 *
 * The same decomposition the allocation drift of /evolution draws in percentages,
 * from the same reading of the same stored points (`assetsByCat` in the API). Kept in
 * euros because this chart sits under the wealth figure and has to keep answering
 * "how much": a share tells the reader that property is three quarters of what they
 * own, and only an amount tells them whether that quarter grew because the rest fell.
 *
 * A debt is not a band. The bands are what is owned, so their top is the gross
 * wealth; the total line drawn over them is the curve the header is set to, and on
 * the net side it runs below the stack by exactly the outstanding debts. That gap is
 * the one honest place a liability can be read on a chart of assets, and the tooltip
 * names it in words rather than leaving it to be measured by eye.
 */

/** A drawn point, with what it was made of when the API could say. */
export interface StackPoint {
  date: string;
  value: number;
  incomplete: boolean;
  /** Gross assets per category, in euros. Absent categories held nothing that day. */
  byCat: Record<string, number>;
}

/** Colour of a band, from the product's palette. Never a hue written here. */
function colorOf(key: string): string {
  return CATEGORY_COLOR[key] ?? 'var(--c-other)';
}

/**
 * The order the bands are laid out in, heaviest at the bottom.
 *
 * Not the domain's display order, which would put the two cash categories under the
 * property that is three quarters of the drawing: the thin bands would then be
 * squeezed between two masses, where a band worth one percent is a line nobody can
 * follow. Sorted by what each category is worth at the last drawn point, so the base
 * is the steadiest part of the stack and the fine bands surface where there is room
 * to see them. Ties keep the domain order, so two equal categories never swap places
 * between two renders.
 */
function stackOrder(categories: string[], points: StackPoint[]): string[] {
  const last = points[points.length - 1]?.byCat ?? {};
  return [...categories].sort((a, b) => (last[b] ?? 0) - (last[a] ?? 0));
}

export function NetWorthStack({
  points,
  categories,
  gradientId,
  chartHeightClass,
  formatTick,
  /** True when the curve above is the net worth, so the gap to the stack is the debts. */
  net,
  /** Gross wealth at the last drawn point: what the legend takes its shares of. */
  latestGross,
}: {
  points: StackPoint[];
  categories: string[];
  gradientId: string;
  chartHeightClass: string;
  formatTick: (v: string) => string;
  net: boolean;
  latestGross: number;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const order = useMemo(() => stackOrder(categories, points), [categories, points]);
  /**
   * The band the pointer is resting on in the legend, dimmed away from everywhere
   * else. Four of six bands can be a couple of pixels thick on a real portfolio, and
   * "which one is the crowdlending" is then a question the eye cannot answer.
   *
   * Decoration and nothing else, on purpose: it carries no figure and reveals no
   * value, so a thumb with no hover and a reader on the keyboard lose nothing by
   * never triggering it. Every amount it could have shown is already printed on the
   * very row that triggers it.
   */
  const [focus, setFocus] = useState<string | null>(null);
  // The total line is split the same way the plain curve is: the stretches between
  // two complete points, and the stretches that touch a point taken while a source
  // was down. Same mark, same meaning, on both views of one curve.
  const rows = useMemo(() => outageSplit(points, (p) => p.value), [points]);
  const marked = hasOutagePoint(points);

  return (
    <>
      <ChartFrame className={chartHeightClass} name={t('netWorth.view.stack')}>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            {/* One gradient per band rather than one flat fill: the fill runs from
                the band's own top edge to its own bottom edge (the gradient box is
                the band, not the chart), so each ribbon is lit along the line that
                bounds it and the boundary between two neighbours reads as an edge
                instead of a change of tint.

                The line is what is read, and the fill only says which side of it a
                band is on. That is why the stops are this low: in a stack every
                boundary already *is* a band's own stroke, so a fill dense enough to
                be a surface does not draw the frontiers, it drowns them. Measured
                over the twenty-four palettes on the seeded portfolio's six bands,
                the stroke against what sits immediately above it was under 3:1 on
                108 of 144 frontiers when the band was filled from 0.9 down to 0.55
                — one of them at 1.00:1, a boundary that was not there at all — and
                on 20 of 144 with the values below, and not one of the 144 reads worse
                than it did. So no palette asks for stops of its own.

                The middle stop is what makes it a glow under the line rather than a
                wash. A straight ramp between the same two ends still sits near a
                sixth of the hue halfway down, which on the property that is three
                quarters of the drawing is a filled surface five hundred pixels tall;
                bending it here spends the colour in the first third of the band and
                leaves the rest to the card. And because the gradient box is the band,
                that first third is measured on the band: a sliver a few pixels thick
                is lit over the whole of itself and keeps the share of hue a mass gets
                only just beneath its line. */}
            {order.map((key) => (
              <linearGradient key={key} id={`${gradientId}-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colorOf(key)} stopOpacity={0.32} />
                <stop offset="30%" stopColor={colorOf(key)} stopOpacity={0.1} />
                <stop offset="100%" stopColor={colorOf(key)} stopOpacity={0.015} />
              </linearGradient>
            ))}
          </defs>
          <XAxis dataKey="date" {...AXIS} minTickGap={40} tickFormatter={formatTick} />
          <YAxis {...eurAxis(pf)} />
          <Tooltip cursor={LINE_CURSOR} content={<StackTooltip order={order} net={net} />} />
          {order.map((key) => (
            <Area
              key={key}
              type="monotone"
              dataKey={(row: StackPoint) => row.byCat[key] ?? 0}
              name={key}
              stackId="nw"
              stroke={colorOf(key)}
              strokeWidth={1.5}
              fill={`url(#${gradientId}-${key})`}
              fillOpacity={focus && focus !== key ? 0.18 : 1}
              strokeOpacity={focus && focus !== key ? 0.3 : 1}
              className="[transition:fill-opacity_180ms,stroke-opacity_180ms] motion-reduce:transition-none"
              isAnimationActive={false}
            />
          ))}
          {/* The curve the header is set to, over the bands it is made of. On the
              gross side it rides the top of the stack and says so; on the net side
              it runs below it, and the distance between the two is the debts. */}
          <Line
            type="monotone"
            dataKey="solidValue"
            stroke="var(--ink)"
            strokeWidth={1.5}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="outageValue"
            stroke="var(--ink)"
            strokeWidth={2}
            strokeDasharray={outageDash}
            dot={<OutageDot stroke="var(--ink)" />}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartFrame>
      <StackLegend
        order={order}
        points={points}
        latestGross={latestGross}
        marked={marked}
        onFocus={setFocus}
      />
    </>
  );
}

/**
 * What each band is worth, and what share of the whole it is, at the latest drawn
 * point.
 *
 * This is the legend and it is also the phone's tooltip. A thumb has no hover, and a
 * stack whose bands can only be read by pointing at them is a picture on a phone; so
 * the figures the pointer would reveal at any date are printed here for the one date
 * that needs no choosing, the most recent. Nothing is folded away and no band is
 * merged into an "others" that the tooltip would then contradict: the same categories
 * are drawn, listed and named at every width, and what changes is only how many of
 * them fit on a line.
 */
function StackLegend({
  order,
  points,
  latestGross,
  marked,
  onFocus,
}: {
  order: string[];
  points: StackPoint[];
  latestGross: number;
  marked: boolean;
  onFocus: (key: string | null) => void;
}) {
  const { t } = useTranslation('wealth');
  const last = points[points.length - 1]?.byCat ?? {};
  return (
    <>
      {/* auto-fit over the card's own width, not a viewport breakpoint: this card is
          the whole page on a phone and seven tenths of it beside the allocation ring,
          so the same viewport gives the legend two very different widths. */}
      {/* 16rem is what the longest of these rows measures with its label written out
          in full ("Comptes courants", a share and an amount), so a column is never
          narrow enough to cut a category name down to "Comptes c...". A card 990px
          wide fits three of them, a phone one. */}
      <ul className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-x-5 gap-y-1.5 text-sm">
        {order.map((key) => {
          const value = last[key] ?? 0;
          return (
            <li
              key={key}
              className="flex items-center gap-2"
              onMouseEnter={() => onFocus(key)}
              onMouseLeave={() => onFocus(null)}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: colorOf(key) }}
              />
              <span className="min-w-0 flex-1 truncate text-ink-soft">{categoryLabel(key)}</span>
              <span className="tnum shrink-0 text-xs text-ink-faint">
                {latestGross > 0 ? formatPercent((value / latestGross) * 100, 1) : '—'}
              </span>
              <span className="tnum shrink-0 text-ink">
                <Money>{formatEur(value, { decimals: 0 })}</Money>
              </span>
            </li>
          );
        })}
      </ul>
      {marked && <p className="mt-2 text-xs text-ink-faint">{t('netWorth.stack.outageOnTotal')}</p>}
    </>
  );
}

/**
 * What every band is worth on the day under the pointer, largest first, with the
 * total the header is showing and, when they part company, the debts between them.
 *
 * Ordered by that day's own figures rather than by the stack's order: the question a
 * reader asks of a date is what the wealth was mostly made of then, and a list frozen
 * in today's order answers it for today. Categories worth nothing that day are left
 * out, because a row of zeros is a row that has to be read before it can be skipped.
 */
function StackTooltip({
  active,
  payload,
  label,
  order,
  net,
}: {
  active?: boolean;
  payload?: Array<{ payload: StackPoint }>;
  label?: string;
  order: string[];
  net: boolean;
}) {
  const { t } = useTranslation('wealth');
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload;
  const gross = order.reduce((acc, key) => acc + (row.byCat[key] ?? 0), 0);
  const debts = gross - row.value;
  const shown = order
    .filter((key) => (row.byCat[key] ?? 0) > 0)
    .sort((a, b) => (row.byCat[b] ?? 0) - (row.byCat[a] ?? 0));
  return (
    <TooltipShell title={formatDate(String(label))}>
      <div className="mb-1 flex items-center gap-3 border-b border-line pb-1">
        <span className="flex-1 font-medium text-ink">
          {net ? t('netWorth.net') : t('netWorth.gross')}
        </span>
        <span className="tnum font-medium text-ink">
          <Money>{formatEur(row.value)}</Money>
        </span>
      </div>
      {shown.map((key) => (
        <div key={key} className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(key) }} />
          <span className="flex-1 text-ink-soft">{categoryLabel(key)}</span>
          <span className="tnum text-ink-faint">
            {gross > 0 ? formatPercent(((row.byCat[key] ?? 0) / gross) * 100, 1) : '—'}
          </span>
          <span className="tnum text-ink">
            <Money>{formatEur(row.byCat[key] ?? 0, { decimals: 0 })}</Money>
          </span>
        </div>
      ))}
      {/* Only when the two curves part company, which is only on the net side and
          only where there is a debt: a permanent row reading "0" would teach the
          reader to stop looking at the one place a liability shows up here. */}
      {debts > 0.5 && (
        <div className="mt-1 flex items-center gap-2 border-t border-line pt-1">
          <span className="flex-1 text-ink-soft">{t('netWorth.stack.debts')}</span>
          <span className="tnum text-ink">
            <Money>{formatEur(-debts, { decimals: 0 })}</Money>
          </span>
        </div>
      )}
      {row.incomplete && (
        <p className="mt-1 max-w-56 text-ink-soft">{t('freshness.outagePoint')}</p>
      )}
    </TooltipShell>
  );
}
