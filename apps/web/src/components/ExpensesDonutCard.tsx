import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { windowStart, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { Card } from './ui';
import { formatEur, formatPercent } from '../lib/format';
import { PALETTE } from '../lib/assetClasses';
import { Money } from '../lib/privacy';
import { windowLabelsLong } from '../lib/windows';

interface SummaryRow {
  categoryId: string | null;
  name: string;
  total: string;
  /** Operations behind the amount, which is what says whether the share is a habit. */
  count: number;
}

/**
 * Below this many operations the ring describes purchases rather than habits, and
 * says so in a note under itself.
 *
 * The number is a judgement, not a measurement: four operations is a plausible week
 * and an implausible year, and no threshold tells those apart. What the note has to
 * prevent is the reading a short window invites, "Logement 100 %" off one rent
 * payment, so it fires where the ring is at its most confident and least informed.
 */
const FEW_OPERATIONS = 5;

/**
 * Where the reader's money went, over the window the page is already set to.
 *
 * This card used to be the top third of a `/categories` page and carried a second
 * period selector of its own, offering 1M/3M/6M/1A/2A/5A/Tout beside a page already
 * offering 24h/7J/1M/3M/YTD/1A/Tout. Two selectors disagreeing on one screen is what
 * removing it settles: the window is a prop, the page owns it, and 2A and 5A are
 * gone with the selector that held them.
 *
 * That trade hands the ring two windows it had never been asked to draw, 24h and 7J,
 * where the honest answer is often "not enough happened to divide". Hence the two
 * branches below and the note: a window with nothing in it says so in words, and a
 * window with a handful of operations draws its ring but refuses to let it pass for
 * a description of the reader's spending.
 */
export function ExpensesDonutCard({
  window,
  className,
}: {
  window: TimeWindow;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const windowLabel = windowLabelsLong()[window];

  // The lower bound as an instant, not a day: `24h` is a number of hours before now,
  // and a date-only bound would round it to somewhere between 0 and 24 hours wide.
  const from = useMemo(() => windowStart(new Date(), window)?.toISOString() ?? null, [window]);

  const { data, isLoading } = useQuery({
    queryKey: ['categories', 'summary', window],
    queryFn: () =>
      api.get<SummaryRow[]>(
        `/categories/summary${from ? `?from=${encodeURIComponent(from)}` : ''}`,
      ),
    // The window is a control the reader works, so without this the rows drop to
    // undefined on every chip and the card unmounts back to its loading line.
    placeholderData: keepPreviousData,
  });

  const rows = data ?? [];
  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.total), 0), [rows]);
  const operations = useMemo(() => rows.reduce((s, r) => s + r.count, 0), [rows]);

  // Everything past the top slices folds into one "other" row, so the ring and its
  // legend never reuse a colour: the palette is a list, not a cycle.
  const slices = useMemo(() => {
    if (rows.length <= PALETTE.length) return rows;
    const head = rows.slice(0, PALETTE.length - 1);
    const rest = rows.slice(PALETTE.length - 1);
    return [
      ...head,
      {
        categoryId: '__autres__',
        name: t('expenses.others'),
        total: String(rest.reduce((s, r) => s + Number(r.total), 0)),
        count: rest.reduce((s, r) => s + r.count, 0),
      },
    ];
  }, [rows, t]);

  return (
    <Card className={`animate-rise ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="font-display text-lg tracking-tight">{t('expenses.title')}</h2>
          {/* Which window this ring is of. The selector that drives it sits on the
              card above, so without this line the reader has to remember that the
              two are connected. */}
          <p className="text-xs text-ink-faint">
            {rows.length === 0
              ? windowLabel
              : t('expenses.over', { window: windowLabel, count: operations })}
          </p>
        </div>
        {rows.length > 0 && (
          <span className="tnum text-sm font-medium">
            <Money>{formatEur(total)}</Money>
          </span>
        )}
      </div>

      {isLoading ? (
        <p className="py-6 text-sm text-ink-faint">{t('expenses.loading')}</p>
      ) : rows.length === 0 ? (
        // Not a ring of one grey slice, and not a 100 % of nothing: a window can
        // simply hold no spending, and 24h holds none most days.
        <p className="py-6 text-sm text-ink-faint">{t('expenses.empty')}</p>
      ) : (
        <>
          <div className="flex items-center gap-8 max-md:flex-col max-md:items-start">
            <div className="h-52 w-52 shrink-0 max-md:self-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey={(r: SummaryRow) => Number(r.total)}
                    nameKey="name"
                    innerRadius={64}
                    outerRadius={96}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {slices.map((r, i) => (
                      <Cell key={r.categoryId ?? 'none'} fill={PALETTE[i]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            {/* Two columns rather than one row of text across a full-width card:
                `columns` fills them top to bottom, so the ranking still reads down
                the page instead of zig-zagging as a grid would make it. */}
            <ul className="flex-1 self-stretch gap-8 lg:columns-2">
              {slices.map((r, i) => {
                const pct = total > 0 ? (Number(r.total) / total) * 100 : 0;
                return (
                  <li
                    key={r.categoryId ?? 'none'}
                    className="flex break-inside-avoid items-center gap-3 py-1.5 text-sm"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: PALETTE[i] }}
                    />
                    <span className="min-w-0 flex-1 truncate text-ink-soft" title={r.name}>
                      {r.name}
                    </span>
                    {/* Through the shared formatter, so the share carries the
                        reader's own decimal separator the way every other figure
                        on this page does. */}
                    <span className="shrink-0 tnum text-ink-faint">{formatPercent(pct, 0)}</span>
                    <span className="w-24 shrink-0 text-right tnum font-medium">
                      <Money>{formatEur(r.total)}</Money>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          {operations < FEW_OPERATIONS && (
            <p className="mt-4 text-xs leading-snug text-ink-faint">
              {t('expenses.fewOperations', { count: operations })}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
