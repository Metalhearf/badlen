import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { round2 } from '@badlen/shared';
import { Area, ComposedChart, Line, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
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
import { Chip, DecimalInput, LinkPill } from '../ui';
import { PRICE_INDEX } from './priceIndex';
import { salaryAgainstPrices, type SalaryLine } from './salaryInflation';
import { MonthField, NumberField, SourceNote, ToolShell } from './toolkit';
import { seriesData, wholeEur } from '../../lib/chartData';

/**
 * What a salary still buys against Insee's consumer price index; the arithmetic is
 * `salaryInflation.ts`. Net/gross and monthly/yearly change the unit only: the factor is
 * applied once, before `salaryAgainstPrices`, whose ratios cancel it. It computes, it does
 * not advise.
 */

/** The tool opens filled, on an ordinary case: a 10 % raise against 18.7 % of inflation. Monthly euros. */
const DEFAULT_HISTORY: SalaryLine[] = [
  { month: '2019-04', amount: 2000 },
  { month: '2023-01', amount: 2200 },
];

/** Which figure of the payslip the reader is typing. It changes words, never a number. */
type Basis = 'net' | 'gross';

/** The unit the amounts are typed and read in. Twelve, or one. */
type Period = 'month' | 'year';

const PERIOD_FACTOR: Record<Period, number> = { month: 1, year: 12 };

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
    'badlen:tools:salary-inflation:history',
    DEFAULT_HISTORY,
  );
  const [basis, setBasis] = usePersistentState<Basis>('badlen:tools:salary-inflation:base', 'net');
  const [period, setPeriod] = usePersistentState<Period>(
    'badlen:tools:salary-inflation:period',
    'month',
  );

  const factor = PERIOD_FACTOR[period];
  const unit = t(`salaryInflation.unit.${basis}.${period}`);

  const lastMonth = PRICE_INDEX.lastMonth;
  // Up to today, past the index's last month: a recent raise is real.
  const maxMonth = [lastMonth, currentMonth()].sort()[1]!;
  const name = (month: string) => monthName(month, locale);

  const read = useMemo(
    () => salaryAgainstPrices(history.map((l) => ({ ...l, amount: l.amount * factor }))),
    [history, factor],
  );
  const pf = usePrivacyFormat();

  /** A stored month's salary, in the unit on screen. Rounded: 2 200 / 12 is not finite. */
  const shown = (amount: number) => round2(amount * factor);
  /** And back. What is kept is always a month, whatever unit the reader typed in. */
  const stored = (typed: number) => Math.max(0, typed) / factor;

  // Framed on the curves, not zero, so the gap is visible; round euro ticks, not compact ones.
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

  // How long the row above lasted and what the change was worth.
  const gapNote = (index: number): string | null => {
    const previous = sorted[index - 1];
    const line = sorted[index];
    if (!previous || !line || previous.amount <= 0) return null;
    const step = (line.amount - previous.amount) * factor;
    const values = {
      amount: `${step > 0 ? '+' : ''}${formatEur(step, { decimals: 0 })}`,
      pct: formatPct((line.amount / previous.amount - 1) * 100),
    };
    const months = monthsBetween(previous.month, line.month);
    return months <= 0
      ? t('salaryInflation.history.gapSameMonth', values)
      : t('salaryInflation.history.gap', { ...values, duration: elapsed(months, locale) });
  };

  return (
    <ToolShell
      inputs={
        <>
          <div className="flex flex-wrap gap-2">
            <div
              role="group"
              aria-label={t('salaryInflation.basis.label')}
              className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
            >
              {(['net', 'gross'] as const).map((key) => (
                <Chip
                  key={key}
                  active={basis === key}
                  aria-pressed={basis === key}
                  onClick={() => setBasis(key)}
                >
                  {t(`salaryInflation.basis.${key}`)}
                </Chip>
              ))}
            </div>
            <div
              role="group"
              aria-label={t('salaryInflation.period.label')}
              className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
            >
              {(['month', 'year'] as const).map((key) => (
                <Chip
                  key={key}
                  active={period === key}
                  aria-pressed={period === key}
                  onClick={() => setPeriod(key)}
                >
                  {t(`salaryInflation.period.${key}`)}
                </Chip>
              ))}
            </div>
          </div>

          <NumberField
            label={t(`salaryInflation.field.current.${basis}.${period}`)}
            value={shown(current?.amount ?? 0)}
            onChange={(v) =>
              current && setLine(sorted.length - 1, { month: current.month, amount: stored(v) })
            }
            step={50 * factor}
            unit="€"
          />
          <div className="-mt-3 flex flex-col gap-1">
            <p className="text-xs text-ink-faint">{t('salaryInflation.field.currentHint')}</p>
            {/* No carried figure; `self-start` keeps the pill from stretching in the flex column. */}
            {basis === 'gross' && (
              <LinkPill to="/outils/salaire-brut-net" className="self-start">
                {t('salaryInflation.field.toNetSalary')}
              </LinkPill>
            )}
          </div>

          <div>
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('salaryInflation.history.title')}
            </span>
            {/* Short month names and a 10rem wrap basis keep one line a row in a 315px column. */}
            <div className="flex flex-col divide-y divide-line">
              {sorted.map((line, i) => {
                const gap = gapNote(i);
                return (
                  <div key={i} className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0">
                    {gap && (
                      <p className="text-xs text-ink-faint">
                        <MoneyText>{gap}</MoneyText>
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MonthField
                        label={t('salaryInflation.history.month', { rank: i + 1 })}
                        labelHidden
                        inline
                        value={line.month}
                        onChange={(month) => setLine(i, { month, amount: line.amount })}
                        min={PRICE_INDEX.firstMonth}
                        max={maxMonth}
                      />
                      <label className="field-border flex min-w-0 flex-[1_1_6rem] items-center gap-1 rounded-[var(--radius-sm)] border bg-surface px-2.5 py-2">
                        <span className="sr-only">
                          {t('salaryInflation.history.amount', { rank: i + 1, unit })}
                        </span>
                        <DecimalInput
                          value={shown(line.amount)}
                          onValue={(v) => setLine(i, { month: line.month, amount: stored(v ?? 0) })}
                          className="tnum w-full min-w-0 bg-transparent text-sm text-ink pointer-coarse:min-h-9"
                        />
                        <span className="shrink-0 text-sm text-ink-soft">€</span>
                      </label>
                      <button
                        type="button"
                        aria-label={t('salaryInflation.history.remove', {
                          month: name(line.month),
                        })}
                        disabled={sorted.length <= 1}
                        onClick={() => setHistory(sorted.filter((_, j) => j !== i))}
                        className="flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1.5 text-ink-faint hover:text-ink disabled:opacity-40 pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                      >
                        <IconClose width={15} height={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                setHistory([...sorted, { month: maxMonth, amount: current?.amount ?? 2000 }])
              }
              className="mt-3 inline-flex items-center gap-1.5 text-sm text-brand hover:underline pointer-coarse:min-h-9"
            >
              <IconPlus width={14} height={14} />
              {t('salaryInflation.history.add')}
            </button>

            <p className="mt-3 text-xs text-ink-faint">
              {t('salaryInflation.history.bounds', { month: name(lastMonth) })}
            </p>
            <button
              type="button"
              onClick={() => setHistory(DEFAULT_HISTORY)}
              className="mt-2 text-xs text-ink-soft underline hover:text-ink pointer-coarse:min-h-9"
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
                    unit,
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
              data={seriesData(
                read.series,
                { name: t('common:chart.month'), label: (p) => name(p.month), day: (p) => p.month },
                [
                  {
                    name: t('salaryInflation.chart.nominal'),
                    value: (p) => p.nominal,
                    format: wholeEur,
                    relative: true,
                  },
                  {
                    name: t('salaryInflation.chart.indexed'),
                    value: (p) => p.indexed,
                    format: wholeEur,
                    relative: true,
                  },
                ],
              )}
            >
              <ComposedChart data={read.series} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="month"
                  {...AXIS}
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
                {/* Steps: a diagonal would draw months never paid. */}
                <Line
                  type="stepAfter"
                  dataKey="nominal"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                {/* Marks, not handles: the row beside them is where a salary is edited. */}
                {sorted.map((line) =>
                  line.month >= read.from &&
                  line.month <= read.series[read.series.length - 1]!.month ? (
                    <ReferenceDot
                      key={line.month}
                      x={line.month}
                      y={shown(line.amount)}
                      r={3.5}
                      fill="var(--brand)"
                      stroke="var(--surface)"
                      strokeWidth={1.5}
                    />
                  ) : null,
                )}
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

/** Whole months from one `YYYY-MM` to another, which is the step this tool counts in. */
function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm);
}

/** "3 ans et 9 mois", through `Intl` rather than plural families in the locales. */
function elapsed(months: number, locale: string): string {
  const spell = (value: number, unit: 'year' | 'month') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years > 0) parts.push(spell(years, 'year'));
  if (rest > 0) parts.push(spell(rest, 'month'));
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts);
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

/** First, middle and last: five collide at 1024. */
function ticks(months: string[]): string[] {
  if (months.length <= 3) return months;
  return [0, (months.length - 1) / 2, months.length - 1].map((i) => months[Math.round(i)]!);
}
