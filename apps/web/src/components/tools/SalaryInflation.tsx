import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS } from '../../lib/chart';
import {
  activeLocale,
  chartNumber,
  formatEur,
  formatPct,
  formatPercent,
  signClass,
} from '../../lib/format';
import { MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { usePersistentState } from '../../lib/usePersistentState';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { IconClose, IconPlus } from '../icons';
import { PRICE_INDEX } from './priceIndex';
import { salaryAgainstPrices, type SalaryLine } from './salaryInflation';
import { MonthField, NumberField, SourceNote, ToolShell } from './toolkit';

/**
 * What a salary still buys, against the consumer price index Insee publishes.
 *
 * The arithmetic is in `salaryInflation.ts`; this file is the screen. Two things about it
 * are deliberate and worth defending, because both are easy to undo by accident.
 *
 * ## The result is four registers, not a paragraph
 *
 * The obvious rendering packs five figures into one sentence -- what the salary was, what
 * it is worth in the euros of the first month, the announced change, the real one and the
 * raise that would close the gap. A reader then has to hold three of them in their head
 * for the fourth to mean anything, and the two figures they came for arrive last.
 *
 * So each figure gets its own register, in the order the questions are asked: how much
 * purchasing power moved, what the first salary would cost today, announced beside real,
 * and the raise that would restore the last one. The comparison runs one way only -- what
 * 2,000 EUR of 2019 costs now -- rather than deflating today's salary into a past the
 * reader has nothing to compare against; that deflated figure stays, on the hover.
 *
 * ## It computes, it does not advise
 *
 * "You should ask for a raise" is advice. "To get back to the purchasing power of January
 * 2022 you would need +13.8 %" is arithmetic, and it is the only one of the two this
 * product makes. Nothing here qualifies the loss, names a market salary, suggests a step
 * to take, or compares the reader to anybody.
 */

/**
 * Two lines, so the chart and the figures are already there when the tool opens, like the
 * seven other simulators. A raise of 10 % over a window prices rose 18.7 % across: the
 * ordinary case, and the one the tool exists for, rather than a loss big enough to read as
 * a stunt or a gain that makes every register say nothing.
 */
const DEFAULT_HISTORY: SalaryLine[] = [
  { month: '2019-04', amount: 2000 },
  { month: '2023-01', amount: 2200 },
];

/** The month a reader may name: today, since a change can predate the published index. */
function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthName(month: string, locale: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, m - 1, 1)));
}

export function SalaryInflation() {
  const { t } = useTranslation('tools');
  const locale = activeLocale();
  const [history, setHistory] = usePersistentState<SalaryLine[]>(
    'badlen:outils:salaire-inflation:historique',
    DEFAULT_HISTORY,
  );

  const lastMonth = PRICE_INDEX.lastMonth;
  // A change made in the weeks the index has not caught up with is a real change, so the
  // field reaches today. What it cannot do is reach past it, or before the series starts.
  const maxMonth = [lastMonth, currentMonth()].sort()[1]!;
  const name = (month: string) => monthName(month, locale);

  const read = useMemo(() => salaryAgainstPrices(history), [history]);
  const pf = usePrivacyFormat();

  /**
   * The chart is framed on its own two curves and not anchored at zero. What it is drawn
   * to show is the gap between a salary and what prices asked of it, and on a scale that
   * starts at zero a gap of a few hundred euros is a hairline at the top of an empty box:
   * the whole statement collapses into the last tenth of the height.
   *
   * Full euros on the ticks, and not the compact "2,4 k" the other simulators use: this
   * axis spans a few hundred euros, where compact notation keeps one decimal of its own
   * unit and graduates 1 902, 2 060, 2 218 as "1,9 k", "2,1 k", "2,2 k", steps that read
   * as uneven because the rounding is. Round graduations instead, which is what
   * `niceScale` is for: recharts cuts a domain into equal parts, so the only way to get
   * round numbers out of it is to hand it a round domain and the ticks to go with it.
   */
  const scale = useMemo(() => {
    if (!read) return undefined;
    const values = read.series.flatMap((p) =>
      p.indexed === null ? [p.nominal] : [p.nominal, p.indexed],
    );
    return niceScale(Math.min(...values), Math.max(...values));
  }, [read]);

  // The lines in the order they are drawn and read, whatever order they were typed in.
  const sorted = [...history].sort((a, b) => a.month.localeCompare(b.month));
  const current = sorted[sorted.length - 1];
  const setLine = (index: number, line: SalaryLine) =>
    setHistory(sorted.map((l, i) => (i === index ? line : l)));

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('salaryInflation.field.current')}
            value={current?.amount ?? 0}
            onChange={(v) =>
              current && setLine(sorted.length - 1, { month: current.month, amount: v })
            }
            step={50}
            unit="€"
          />
          <p className="-mt-3 text-xs text-ink-faint">{t('salaryInflation.field.currentHint')}</p>

          <div>
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('salaryInflation.history.title')}
            </span>
            {/* Two lines a row, at every width. Side by side, a month name, a year and an
                amount share about 320px in this column and "septembre" is the first thing
                to go; and the column has room to spare below, which is the cheapest thing
                in the layout to spend. */}
            <div className="flex flex-col divide-y divide-line">
              {sorted.map((line, i) => (
                <div key={i} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                  <MonthField
                    label={t('salaryInflation.history.month', { rank: i + 1 })}
                    labelHidden
                    value={line.month}
                    onChange={(month) => setLine(i, { month, amount: line.amount })}
                    min={PRICE_INDEX.firstMonth}
                    max={maxMonth}
                  />
                  <div className="flex items-center gap-2">
                    <label className="field-border flex min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-2">
                      <span className="sr-only">
                        {t('salaryInflation.history.amount', { rank: i + 1 })}
                      </span>
                      <input
                        type="number"
                        value={line.amount}
                        step={50}
                        min={0}
                        onChange={(e) =>
                          setLine(i, {
                            month: line.month,
                            amount: Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="no-spinner tnum w-full bg-transparent text-sm text-ink pointer-coarse:min-h-11"
                      />
                      <span className="shrink-0 text-sm text-ink-soft">€</span>
                    </label>
                    <button
                      type="button"
                      aria-label={t('salaryInflation.history.remove', { month: name(line.month) })}
                      disabled={sorted.length <= 1}
                      onClick={() => setHistory(sorted.filter((_, j) => j !== i))}
                      className="flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-2 text-ink-faint hover:text-ink disabled:opacity-40 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    >
                      <IconClose width={15} height={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setHistory([...sorted, { month: maxMonth, amount: current?.amount ?? 2000 }])
              }
              className="mt-3 inline-flex items-center gap-1.5 text-sm text-brand hover:underline pointer-coarse:min-h-11"
            >
              <IconPlus width={14} height={14} />
              {t('salaryInflation.history.add')}
            </button>

            <p className="mt-3 text-xs text-ink-faint">
              {t('salaryInflation.history.bounds', { month: name(lastMonth) })}
            </p>
            <p className="mt-2 text-xs text-ink-faint">{t('salaryInflation.history.privacy')}</p>
            <button
              type="button"
              onClick={() => setHistory(DEFAULT_HISTORY)}
              className="mt-2 text-xs text-ink-soft underline hover:text-ink pointer-coarse:min-h-11"
            >
              {t('salaryInflation.history.clear')}
            </button>
          </div>
        </>
      }
      result={
        read === null ? (
          <p className="my-auto text-center text-sm text-ink-faint">
            {t('salaryInflation.empty', { month: name(lastMonth) })}
          </p>
        ) : (
          <MoneyText>
            {/* 1. One figure, and what it is a figure of. */}
            <div className="text-center">
              <p className="text-sm text-ink-soft">
                {t(
                  `salaryInflation.${read.lastChange === null ? 'unchanged' : 'changed'}.${
                    read.realChangePct < 0 ? 'lost' : 'gained'
                  }`,
                )}
              </p>
              <p
                className={`tnum font-display text-5xl tracking-tight ${signClass(read.realChangePct)}`}
              >
                {formatPercent(Math.abs(read.realChangePct))}
              </p>
              <p className="text-sm text-ink-soft">
                {t('salaryInflation.ofPurchasingPower', { month: name(read.from) })}
              </p>
            </div>

            {/* 2. The comparison, and it runs one way: what the first salary costs now. */}
            <p className="mt-5 text-center text-sm text-ink">
              {t('salaryInflation.comparison', {
                from: formatEur(read.fromAmount, { decimals: 0 }),
                month: name(read.from),
                indexed: formatEur(read.indexedFromAmount, { decimals: 0 }),
                until: name(read.until),
                current: formatEur(read.currentAmount, { decimals: 0 }),
              })}
            </p>
            <p className="mt-1 text-center text-xs text-ink-faint">
              {t('salaryInflation.deflated', {
                current: formatEur(read.currentAmount, { decimals: 0 }),
                until: name(read.until),
                deflated: formatEur(read.deflatedCurrent, { decimals: 0 }),
                month: name(read.from),
              })}
            </p>

            {/* 3. Announced beside real: a comparison drawn as one, not told as a sentence. */}
            {read.lastChange !== null && (
              <div className="mt-5 grid grid-cols-2 border-y border-line py-3 text-center">
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-faint">
                    {t('salaryInflation.announced')}
                  </p>
                  <p className="tnum font-display text-2xl tracking-tight text-ink">
                    {formatPct(read.nominalChangePct)}
                  </p>
                </div>
                <div className="border-l border-line">
                  <p className="text-xs uppercase tracking-wider text-ink-faint">
                    {t('salaryInflation.real')}
                  </p>
                  <p
                    className={`tnum font-display text-2xl tracking-tight ${signClass(read.realChangePct)}`}
                  >
                    {formatPct(read.realChangePct)}
                  </p>
                </div>
              </div>
            )}

            {/* 4. The arithmetic that was asked for: a condition, never a course of action. */}
            <p className="mt-5 text-center text-sm text-ink">
              {read.realChangePct < 0
                ? t('salaryInflation.catchUp', {
                    month: name(read.catchUpFrom),
                    pct: formatPct(read.catchUpPct),
                    amount: formatEur(read.catchUpAmount, { decimals: 0 }),
                  })
                : t('salaryInflation.ahead', {
                    month: name(read.from),
                    prices: formatPct(read.pricesChangePct),
                    salary: formatPct(read.nominalChangePct),
                  })}
            </p>

            {read.pending.length > 0 && (
              <p className="mt-3 text-center text-xs text-ink-faint">
                {t('salaryInflation.pending', {
                  months: read.pending.map(name).join(', '),
                  until: name(read.until),
                  count: read.pending.length,
                })}
              </p>
            )}

            <ChartFrame
              className="mt-5 h-72"
              name={t('salaryInflation.chart.name', {
                from: name(read.from),
                until: name(read.until),
              })}
            >
              <ComposedChart data={read.series} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="month"
                  {...AXIS}
                  // Years, not months: a seven-year history is eighty-five labels, and the
                  // reading wanted here is where in the decade a step fell.
                  tickFormatter={(m: string) => m.slice(0, 4)}
                  ticks={ticks(read.series.map((p) => p.month))}
                />
                <YAxis
                  {...AXIS}
                  width={64}
                  domain={scale!.domain}
                  ticks={scale!.ticks}
                  tickFormatter={(v: number) => pf.axis(formatEur(v, { decimals: 0 }))}
                />
                <Tooltip
                  isAnimationActive={false}
                  content={<ChartTooltip typedInPage />}
                  labelFormatter={(m) => name(String(m))}
                  formatter={(v, key) => {
                    if (key !== 'nominal' && key !== 'indexed') return null;
                    return [
                      formatEur(chartNumber(v), { decimals: 0 }),
                      key === 'nominal'
                        ? t('salaryInflation.chart.nominal')
                        : t('salaryInflation.chart.indexed'),
                    ];
                  }}
                />
                {/* The two bands are the answer the chart gives before a figure is read:
                    what the salary bought above what prices asked, and what it lost. */}
                <Area
                  type="stepAfter"
                  dataKey="gain"
                  stroke="none"
                  fill="var(--positive)"
                  fillOpacity={0.16}
                  isAnimationActive={false}
                  activeDot={false}
                />
                <Area
                  type="stepAfter"
                  dataKey="loss"
                  stroke="none"
                  fill="var(--negative)"
                  fillOpacity={0.16}
                  isAnimationActive={false}
                  activeDot={false}
                />
                <Line
                  type="monotone"
                  dataKey="indexed"
                  stroke="var(--ink-faint)"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                {/* A salary moves in steps and never on a slope: joining two salaries with
                    a diagonal would draw months that were never paid. */}
                <Line
                  type="stepAfter"
                  dataKey="nominal"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ChartFrame>

            <SourceNote
              text={`${t('salaryInflation.source.text')} ${t('salaryInflation.source.stops', {
                month: name(read.until),
              })}`}
              detail={t('salaryInflation.source.detail', {
                series: PRICE_INDEX.seriesId,
                updated: PRICE_INDEX.publishedAt,
              })}
            />
          </MoneyText>
        )
      }
    />
  );
}

/**
 * A euro scale a reader can read off: round graduations around the two curves, with a
 * step of 1, 2 or 5 times a power of ten, and four or five of them.
 */
function niceScale(low: number, high: number): { domain: [number, number]; ticks: number[] } {
  const span = high - low || high || 1;
  const magnitude = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => span / s <= 5) ?? magnitude * 10;
  const floor = Math.max(0, Math.floor((low - step / 2) / step) * step);
  const ceil = Math.ceil((high + step / 2) / step) * step;
  const ticks = [];
  for (let v = floor; v <= ceil + 1e-9; v += step) ticks.push(Math.round(v));
  return { domain: [floor, ceil], ticks };
}

/**
 * Three labels on the month axis: the first, the middle and the last.
 *
 * Five fit at 1280 and collide at 1024, where this panel is the window less about 525px
 * and then halved; the other simulators graduate their own axis in three for the same
 * reason.
 */
function ticks(months: string[]): string[] {
  if (months.length <= 3) return months;
  return [0, (months.length - 1) / 2, months.length - 1].map((i) => months[Math.round(i)]!);
}
