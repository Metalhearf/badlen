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
import { Chip, LinkPill } from '../ui';
import { PRICE_INDEX } from './priceIndex';
import { salaryAgainstPrices, type SalaryLine } from './salaryInflation';
import { MonthField, NumberField, SourceNote, ToolShell } from './toolkit';

/**
 * What a salary still buys, against the consumer price index Insee publishes.
 *
 * The arithmetic is in `salaryInflation.ts`; this file is the screen. Three things about
 * it are deliberate and worth defending, because all three are easy to undo by accident.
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
 * ## The two buttons change the unit and nothing else
 *
 * Net against gross, and monthly against yearly. Neither moves a single percentage:
 * inflation is a ratio of two published index values, and a ratio does not care which
 * figure it multiplies, so a gross and a net lose purchasing power at exactly the same
 * rate; twelve times a salary varies exactly as the salary does, so every ratio the
 * module computes has its factor of twelve on both sides.
 *
 * The screen used to say that under the buttons, in three lines. It no longer does, and
 * the property is not what was removed: a reader pressing "Annuel" is converting a figure
 * they know, not asking whether the arithmetic survives it, and a paragraph answering an
 * unasked question is the most expensive thing on a 315px column. The guarantee is held
 * below, where it is made, and by `SalaryInflation.test.tsx`, which presses all four
 * combinations and compares every percentage on screen.
 *
 * They exist because a reader types what they know, and plenty of people know their gross
 * -- it is what their contract says -- or their yearly figure rather than their monthly
 * one. Without the buttons the tool asks for a conversion before it asks its question.
 *
 * The period is applied in one place, `salaryAgainstPrices(history scaled by the factor)`,
 * rather than by scaling the twenty figures that come out of it. That is what makes "no
 * percentage moves" a property of the arithmetic instead of a claim about twenty call
 * sites: every ratio in there divides two amounts that were both multiplied by twelve.
 * What is stored stays a month's salary whatever unit it was typed in, so a reader who
 * flips the button finds their own history, converted, and not a different one.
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
 *
 * In euros a month, which is what `history` always holds: see the module docblock.
 */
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
    'badlen:outils:salaire-inflation:historique',
    DEFAULT_HISTORY,
  );
  const [basis, setBasis] = usePersistentState<Basis>(
    'badlen:outils:salaire-inflation:base',
    'net',
  );
  const [period, setPeriod] = usePersistentState<Period>(
    'badlen:outils:salaire-inflation:periode',
    'month',
  );

  const factor = PERIOD_FACTOR[period];
  const unit = t(`salaryInflation.unit.${basis}.${period}`);

  const lastMonth = PRICE_INDEX.lastMonth;
  // A change made in the weeks the index has not caught up with is a real change, so the
  // field reaches today. What it cannot do is reach past it, or before the series starts.
  const maxMonth = [lastMonth, currentMonth()].sort()[1]!;
  const name = (month: string) => monthName(month, locale);

  /**
   * The whole read, computed in the unit on screen. One multiplication, at the only place
   * where it cannot make a percentage drift: `salaryAgainstPrices` divides amounts by
   * amounts, so a factor carried by all of them cancels in every ratio it forms.
   */
  const read = useMemo(
    () => salaryAgainstPrices(history.map((l) => ({ ...l, amount: l.amount * factor }))),
    [history, factor],
  );
  const pf = usePrivacyFormat();

  /** A stored month's salary, in the unit on screen. Rounded: 2 200 / 12 is not finite. */
  const shown = (amount: number) => round2(amount * factor);
  /** And back. What is kept is always a month, whatever unit the reader typed in. */
  const stored = (typed: number) => Math.max(0, typed) / factor;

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

  /**
   * What the row above cost in time and in euros: the two facts a stack of rows hides and
   * a time axis shows. See the layout note on the rows themselves for why the history is
   * read as a chronology here rather than typed as one.
   */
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
          {/* The two buttons and nothing under them. A note used to say that the four
              combinations give one set of percentages; the property is still true and
              still held where it is made -- see the module docblock -- but a reader is
              not asking that question, and the field directly below already says which
              unit is on and points back up at these. */}
          <div className="flex flex-wrap gap-2">
            <div
              role="group"
              aria-label={t('salaryInflation.basis.label')}
              className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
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
              className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5"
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
            {/* A way out and no carried figure, and only on the gross: the reader who
                pressed it is the one the calculator next door was written for, and a
                figure that travels between two simulators is a figure whose origin the
                reader can no longer see. The two tools share no store to carry one in
                either.

                `LinkPill` is the house affordance for a door out of the page, the same
                one the Learn area draws its cross references with.

                `self-start` is not decoration: the column around it is a `flex flex-col`,
                whose items stretch by default, and a stretched pill is a full-width bar
                rather than a button. With it the pill is 164px wide wherever it is drawn.
                The narrowest this column gets is 198px, at a 1024px window: the shell is
                still two columns there (`max-lg:` turns at 1024) and the app's sidebar is
                already out, which is a tighter box than the phone's 292px. Measured from
                390 to 1600px of window: one line, never stretched, never overflowing. */}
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
            {/* One line a row, where the line is wide enough to hold one.

                It took two until the month was named in full. This column is 315px at a
                1024px window -- the window less the 248px rail, less the page's own
                px-6, less the card's border, halved, less the panel's p-6 -- and
                "septembre" asked 215px of it, so the amount went to a line of its own
                and four salaries filled the panel before the reader had finished typing.
                Named short ("sept.") and in a `dense` list, the month asks 90px and the
                year 76, which leaves 108 for the amount and 27 for the cross: a salary
                is 47px of column where it was 101, and the two the tool opens on are
                115px where they were 225.

                `flex-wrap` and a 10rem basis under the month rather than a breakpoint,
                for the reason the account panel's own rows give: this box is the window
                less about 500px, so a width query asks the wrong question. The row folds
                back to the two lines it had when it can no longer hold "sept." beside an
                amount -- under about 295px of row, or 312 under a finger, which is a
                phone, where the panel is the whole window and the fold costs nothing.

                The line between rows is what turns the stack into a chronology: how long
                the salary above lasted and what the change was worth. That is the reading
                a timeline would give, in the one shape that survives 315px -- a
                proportional axis in this column would have to spend width it does not
                have, and would make entry worse to make reading better. The time axis the
                reader can measure against is the chart's, where each typed salary is now
                marked. */}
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
                        <input
                          type="number"
                          value={shown(line.amount)}
                          step={50 * factor}
                          min={0}
                          onChange={(e) =>
                            setLine(i, {
                              month: line.month,
                              amount: stored(Number(e.target.value)),
                            })
                          }
                          className="no-spinner tnum w-full min-w-0 bg-transparent text-sm text-ink pointer-coarse:min-h-11"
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
                        className="flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1.5 text-ink-faint hover:text-ink disabled:opacity-40 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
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
              className="mt-3 inline-flex items-center gap-1.5 text-sm text-brand hover:underline pointer-coarse:min-h-11"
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
                {/* Each salary the reader typed, on the axis that already carries the time.
                    A step in the brand line says a change happened; the mark says it was
                    one of theirs, and it is the only thing that shows the first one, which
                    opens the history and so steps off nothing. Marks and not handles: the
                    row beside them is where it is edited, and a mark that moved a salary
                    would be a second way to enter the same figure, on 16 pixels of target. */}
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

/**
 * How long a salary lasted, in the reader's own language: "3 ans et 9 mois".
 *
 * `Intl` and not three plural families per language in the locale files: it conjugates
 * each unit and joins the pair the way the language joins a pair, which is the whole of
 * the problem, and it is the same route the month names on this screen already take.
 */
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
