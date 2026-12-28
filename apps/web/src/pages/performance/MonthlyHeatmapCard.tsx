import { useState, type CSSProperties } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Card, Chip, SectionTitle } from '../../components/ui';
import { IconChevronRight } from '../../components/icons';
import { SeriesAssumptionNote } from '../../components/SeriesAssumptionNote';
import { monthTint, oneDecimal, swatchCell, tintCell } from '../../components/analytics/chartKit';
import { formatEur, pctSign } from '../../lib/format';
import { usePrivacyFormat } from '../../lib/privacy';
import { dateFormatter, dateLocale } from '../../lib/preferences';
import type { SeriesAssumption } from '../../lib/provenance';
import type { PerformanceMonthly } from '../../lib/portfolioPerformance';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { useUrlChoice } from '../../lib/urlState';

/**
 * The width under which the calendar of this page stops being a table, measured on the box
 * the table sits in and never on the window, for the reason the hook's own comment gives.
 *
 * It is the width fourteen columns of compact euros actually take: a minimum that lies is a
 * minimum nothing can be decided from, and a table declaring less overflows its own card. A
 * window of 1280px is a little short of it, so at that width it is the list that is drawn.
 */
const MONTHLY_MIN_WIDTH = 60 * 16;

// Diverging tint for euro values, scaled to the dataset's biggest monthly move.
function tintEuro(v: number | null, maxAbs: number): CSSProperties {
  return tintCell(v == null ? null : Math.min(Math.abs(v) / maxAbs, 1), v != null && v >= 0);
}

/**
 * The twelve month names of the grid, read from the locale bundle.
 *
 * Twelve or nothing: a bundle answering a shorter list would head the table with fewer
 * columns than the rows carry cells, so the runtime's own short names take over rather
 * than leaving the calendar without its axis.
 */
function monthLabels(value: unknown): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [];
  if (list.length === 12) return list.map((m) => String(m));
  const fmt = dateFormatter(dateLocale(), { month: 'short', timeZone: 'UTC' });
  return Array.from({ length: 12 }, (_, i) => fmt.format(new Date(Date.UTC(2000, i, 1))));
}

export function MonthlyHeatmapCard({
  monthly,
  monthlyNet,
  assumption,
}: {
  monthly: PerformanceMonthly[];
  monthlyNet: PerformanceMonthly[];
  // Only the euro mode below is concerned: the percentage mode shows the chained
  // returns, which are withheld altogether unless every invested line carries lots.
  assumption: SeriesAssumption | null;
}) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const [mode, setMode] = useUrlChoice('mesure', { net: 'net', invested: 'investi' }, 'net');
  const months = monthLabels(t('evolution.monthly.months', { returnObjects: true }));
  const rows = mode === 'net' ? monthlyNet : monthly;
  // Net mode shows euros (tint scaled to the biggest monthly move); invested
  // mode shows percentages (tint capped in monthTint).
  const maxAbs =
    mode === 'net'
      ? Math.max(
          ...rows.flatMap((r) => r.values.filter((v): v is number => v != null).map(Math.abs)),
          1,
        )
      : 1;
  const tint = (v: number | null) => (mode === 'net' ? tintEuro(v, maxAbs) : monthTint(v));
  // A band against its own year's biggest month: against the whole history, the early years
  // of a growing net worth were blank on a dark ground. The total beside it keeps the common scale.
  const swatch = (v: number | null, values: (number | null)[]) => {
    const scale =
      mode === 'net'
        ? Math.max(...values.filter((x): x is number => x != null).map(Math.abs), 1)
        : 8;
    return swatchCell(v == null ? null : Math.min(Math.abs(v) / scale, 1), v != null && v >= 0);
  };
  const fmt = (v: number | null) =>
    v == null
      ? ''
      : mode === 'net'
        ? pf.hidden
          ? '•••'
          : formatEur(v, { compact: true })
        : `${oneDecimal(v)}${pctSign()}`;
  // Which of the two shapes there is room for. Measured on the box the grid lives in and
  // not on the card around it: this card carries `p-5`, so its content has 40px less than
  // it does, and comparing the outer figure left the table 18px over its scroller at
  // 1280px — a hidden column, arrived at by measuring the wrong box.
  const { ref: gridRef, narrow } = useNarrowerThan(MONTHLY_MIN_WIDTH);
  // The phone's bands: the newest year starts open, so the shape of a month is shown once.
  const [open, setOpen] = useState(() => new Set(rows.slice(-1).map((r) => r.year)));
  const toggle = (year: number) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(year)) next.add(year);
      return next;
    });
  return (
    <Card className="animate-rise overflow-hidden">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('evolution.monthly.title')} info={t('evolution.monthly.info')} />
        {/* The two chips were "Patrimoine" and "Investi": two nouns side by side in one
            selector, which reads as the same data in two units. They are not. They swap
            the scope (the whole net worth against the invested portfolio alone), the
            unit, and the method, which is why the same reader who wrote this page asked
            why one grid goes back to 2010 and the other does not. Each chip now names
            its scope and carries its unit, and the group says what is being chosen, so
            the answer is on the control rather than only in the note underneath. */}
        <div
          className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
          role="group"
          aria-label={t('evolution.monthly.modeLabel')}
        >
          <Chip active={mode === 'net'} onClick={() => setMode('net')}>
            {t('evolution.monthly.modeNet')}
          </Chip>
          <Chip active={mode === 'invested'} onClick={() => setMode('invested')}>
            {t('evolution.monthly.modeInvested')}
          </Chip>
        </div>
      </div>
      <div ref={gridRef}>
        {narrow ? (
          /* Twelve columns of euros do not fit a phone. Each year folds to a band of its
             twelve tints and its total, newest first, and a tap opens its months in three
             columns: seventeen open years were 7 000px of page. */
          <ul aria-label={t('evolution.monthly.title')} className="flex flex-col">
            {[...rows].reverse().map((row) => {
              const isOpen = open.has(row.year);
              return (
                <li key={row.year} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggle(row.year)}
                    className="flex w-full items-center gap-3 py-2 text-left pointer-coarse:min-h-11"
                  >
                    <span className="w-10 shrink-0 text-sm font-medium">{row.year}</span>
                    <span className="grid flex-1 grid-cols-12 gap-0.5" aria-hidden>
                      {row.values.map((v, i) => (
                        <span key={i} className="h-4 rounded-[2px]" style={swatch(v, row.values)} />
                      ))}
                    </span>
                    <span
                      className="min-w-[4.75rem] shrink-0 whitespace-nowrap rounded-[var(--radius-sm)] px-2 py-0.5 text-right text-sm font-medium tnum text-ink"
                      style={tint(row.annual)}
                    >
                      <span className="sr-only">{t('evolution.monthly.annualTotal')} </span>
                      {fmt(row.annual)}
                    </span>
                    <IconChevronRight
                      width={16}
                      height={16}
                      className={clsx(
                        'shrink-0 text-ink-faint transition-transform',
                        isOpen && 'rotate-90',
                      )}
                      aria-hidden
                    />
                  </button>
                  {isOpen && (
                    <div className="grid grid-cols-3 gap-1 pb-3 text-xs">
                      {row.values.map((v, i) => (
                        <div
                          key={`${row.year}-${i}`}
                          className="rounded-[var(--radius-sm)] px-2 py-1.5"
                          style={tint(v)}
                        >
                          {/* `--ink` and not `--ink-faint` for the month: this is the one
                            label in the app on a tinted ground, and `--ink-faint` has no
                            contrast left for a tint. It stays quieter by weight instead. */}
                          <span className="block font-normal text-ink">{months[i]}</span>
                          <span className="block tnum font-medium text-ink">{fmt(v)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] border-separate border-spacing-1 text-center text-xs tnum">
              <thead>
                <tr className="text-ink-faint">
                  <th className="px-2 py-1 text-left font-medium uppercase tracking-wider">
                    {t('evolution.monthly.year')}
                  </th>
                  {months.map((m) => (
                    <th key={m} className="px-1 py-1 font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="px-2 py-1 font-medium uppercase tracking-wider">
                    {t('evolution.monthly.year')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.year}>
                    <td className="px-2 py-1 text-left font-medium text-ink-soft">{row.year}</td>
                    {row.values.map((v, i) => (
                      <td
                        key={`${row.year}-${i}`}
                        className="rounded-[var(--radius-sm)] px-1 py-1.5 text-ink"
                        style={tint(v)}
                      >
                        {fmt(v)}
                      </td>
                    ))}
                    <td
                      className="rounded-[var(--radius-sm)] px-2 py-1.5 font-medium text-ink"
                      style={tint(row.annual)}
                    >
                      {fmt(row.annual)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-ink-faint">
        <span>{t('evolution.monthly.scaleNeg')}</span>
        <span
          className="h-2.5 w-24 rounded-full"
          style={{
            background:
              'linear-gradient(90deg, var(--negative), var(--surface-2), var(--positive))',
          }}
        />
        <span>{t('evolution.monthly.scalePos')}</span>
        <span className="ml-3">
          {mode === 'net' ? t('evolution.monthly.noteNet') : t('evolution.monthly.note')}
        </span>
      </div>
      {/* The euro mode is the one drawn over the whole stored history, rebuilt part
          included; the percentage mode shows the chained returns, which are already
          withheld when the dated lots do not cover the invested lines. */}
      {mode === 'net' && <SeriesAssumptionNote assumption={assumption} />}
    </Card>
  );
}
