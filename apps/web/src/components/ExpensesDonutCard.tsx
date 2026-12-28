import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { keepPreviousData, queryOptions, usePrefetchQuery, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { DonutTooltip, type DonutShare } from './DonutTooltip';
import { LoadError } from './LoadError';
import { Card, ScrollingLegend } from './ui';
import { formatEur, formatPercent } from '../lib/format';
import { SPEND_HUES, spendColor } from '../lib/categoryTree';
import { Money } from '../lib/privacy';
import { useActiveSegment } from '../lib/useActiveSegment';
import { periodBounds, periodKey, periodLabel, type Period } from '../lib/period';
import { ChartFrame } from './ChartFrame';
import { GhostBlock, useGhostBlock } from './ghost/GhostPage';
import { filtersToParams, NO_FILTERS } from '../lib/transactionFilters';
import { ACCOUNTS_OPERATIONS_PATH } from '../lib/wealthAddress';
import { partsData } from '../lib/chartData';

interface SummaryRow {
  categoryId: string | null;
  seedKey: string | null;
  name: string;
  total: string;
  /** Operations behind the amount, which is what says whether the share is a habit. */
  count: number;
}

/**
 * Below this many operations the ring describes purchases rather than habits, and says so
 * in a note under itself. A judgement, not a measurement: what the note prevents is the
 * reading a short window invites, "Logement 100 %" off one rent payment.
 */
const FEW_OPERATIONS = 5;

/** What names a slice on both sides of the ring. Uncategorised spending has no id. */
const sliceKey = (r: SummaryRow) => r.categoryId ?? 'none';

/**
 * A drawn slice: what the arc, the legend row and the hover bubble are all made of.
 *
 * `DonutShare` is the allocation ring's own shape, taken as it is rather than copied:
 * a spending slice knows exactly what it asks for, a name, an amount in euros, and a
 * share of the window's total spending, which is the denominator the ring itself is
 * drawn against. The extras are this card's: the key that pairs an arc with its row,
 * and the hue the two wear.
 */
interface ExpenseShare extends DonutShare {
  key: string;
  color: string;
  /** The operations list narrowed to exactly what this slice sums. */
  href: string;
}

/**
 * The ledger of operations over this period, narrowed to the slices given. Operations are
 * dated by the day, so the first whole day from the ring's starting instant holds the same ones.
 */
function operationsHref(period: Period, slices: string[]): string {
  const { from, to } = periodBounds(period);
  const DAY = 86_400_000;
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
  const filters = {
    ...NO_FILTERS,
    spending: slices.join(','),
    from: day(from && new Date(Math.ceil(from.getTime() / DAY) * DAY)),
    to: day(to),
  };
  return `${ACCOUNTS_OPERATIONS_PATH}?${filtersToParams(filters, new URLSearchParams())}`;
}

const expensesQuery = (period: Period) =>
  queryOptions({
    queryKey: qk.categories('summary', periodKey(period)),
    queryFn: () => {
      // Instants and not days: `1 jour` is a number of hours before now, and a date-only
      // bound would round it to somewhere between 0 and 24 hours wide.
      const { from, to } = periodBounds(period);
      const q = [
        from && `from=${encodeURIComponent(from.toISOString())}`,
        to && `to=${encodeURIComponent(to.toISOString())}`,
      ].filter(Boolean);
      return api.get<SummaryRow[]>(`/categories/summary${q.length ? `?${q.join('&')}` : ''}`);
    },
  });

/** The card's answer, asked by a page beside its own instead of once the card mounts. */
export const usePrefetchExpenses = (period: Period) => usePrefetchQuery(expensesQuery(period));

/**
 * Where the reader's money went, over the period the page is already set to.
 *
 * The period is a prop and the page owns it: a selector of its own would be two controls
 * disagreeing on one screen. That hands the ring periods as short as a day, where the
 * honest answer is often "not enough happened to divide", so a period with nothing in it
 * says so in words and one with a handful of operations draws its ring under a note.
 */
export function ExpensesDonutCard({
  period,
  className,
  compact,
}: {
  period: Period;
  className?: string;
  /**
   * Bars in place of the ring, for the overview's row beside the allocation: two rings side
   * by side read as two halves of one split, where one divides a stock and this a flow.
   */
  compact?: boolean;
}) {
  const { t } = useTranslation('wealth');
  const { active, dim, highlight } = useActiveSegment();

  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    ...expensesQuery(period),
    // The window is a control the reader works, so without this the rows drop to
    // undefined on every chip and the card unmounts back to its loading line.
    placeholderData: keepPreviousData,
  });

  const rows = useMemo(() => data ?? [], [data]);
  const asGhost = useGhostBlock(isLoading);
  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.total), 0), [rows]);
  const operations = useMemo(() => rows.reduce((s, r) => s + r.count, 0), [rows]);

  // Everything past as many slices as there are spending hues folds into one "other" row.
  const folded = useMemo(() => {
    // Fourteen families share eight hues, so two of the rows drawn together can land on
    // one. The smaller takes the first hue this drawing has not used, and every other row
    // keeps the colour it wears on the other screens.
    const apart = (list: typeof rows) => {
      const used = new Set<string>();
      return list.map((r) => {
        let color = spendColor(r);
        if (used.has(color)) color = SPEND_HUES.find((h) => !used.has(h)) ?? color;
        used.add(color);
        return { ...r, color, slices: [sliceKey(r)] };
      });
    };
    if (rows.length <= SPEND_HUES.length) return apart(rows);
    const head = rows.slice(0, SPEND_HUES.length - 1);
    const rest = rows.slice(SPEND_HUES.length - 1);
    return [
      ...apart(head),
      {
        categoryId: '__autres__',
        seedKey: null,
        color: 'var(--ink-faint)',
        slices: rest.map(sliceKey),
        name: t('expenses.others'),
        total: String(rest.reduce((s, r) => s + Number(r.total), 0)),
        count: rest.reduce((s, r) => s + r.count, 0),
      },
    ];
  }, [rows, t]);

  // The shares computed once, for the arcs, the rows and the bubble alike. The legend
  // used to work its own percentage out beside the ring, which is one arithmetic in two
  // places the day a bubble starts printing it: a bubble that disagrees with the list
  // next to it is worse than no bubble.
  const shares = useMemo<ExpenseShare[]>(
    () =>
      folded.map((r) => ({
        key: sliceKey(r),
        label: r.name,
        value: Number(r.total),
        pct: total > 0 ? (Number(r.total) / total) * 100 : 0,
        color: r.color,
        href: operationsHref(period, r.slices),
      })),
    [folded, total, period],
  );

  const largest = Math.max(...shares.map((s) => s.value));

  // The ring, its legend and its heading drawn from the page's sample answer, at the
  // height they will have, rather than one line of "Chargement…" that becomes a 500px
  // card under a page that is otherwise already there.
  if (asGhost)
    return (
      <GhostBlock label={t('expenses.loading')}>
        <ExpensesDonutCard period={period} className={className} compact={compact} />
      </GhostBlock>
    );

  return (
    <Card
      className={`@container animate-rise ${compact ? 'flex flex-col' : ''} ${className ?? ''}`}
    >
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="font-display text-lg tracking-tight">{t('expenses.title')}</h2>
          {/* Which window this ring is of. The selector that drives it sits on the
              card above, so without this line the reader has to remember that the
              two are connected. */}
          <p className="text-xs text-ink-faint">
            {rows.length === 0
              ? periodLabel(period)
              : t('expenses.over', { window: periodLabel(period), count: operations })}
          </p>
        </div>
        {rows.length > 0 && (
          <span className="tnum text-sm font-medium">
            <Money>{formatEur(total)}</Money>
          </span>
        )}
      </div>

      {isError && !data ? (
        /* "Aucune dépense sur la période" is a sentence about a quiet month, and it
           was what a failed request produced. */
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading ? (
        <p className="py-6 text-sm text-ink-faint">{t('expenses.loading')}</p>
      ) : rows.length === 0 ? (
        // Not a ring of one grey slice, and not a 100 % of nothing: a window can
        // simply hold no spending, and 24h holds none most days.
        <p className="py-6 text-sm text-ink-faint">{t('expenses.empty')}</p>
      ) : compact ? (
        <ScrollingLegend>
          <ul>
            {shares.map((s) => (
              <li
                key={s.key}
                {...highlight(s.key)}
                className={`-mx-2 rounded px-2 text-sm transition-colors pointer-coarse:min-h-9 ${
                  active === s.key ? 'bg-surface-2' : ''
                }`}
                style={{ opacity: dim(s.key) }}
              >
                <Link to={s.href} className="block py-1 pointer-coarse:min-h-9">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
                      {s.label}
                    </span>
                    <span className="shrink-0 tnum text-ink-faint">{formatPercent(s.pct, 0)}</span>
                    <span className="w-24 shrink-0 text-right tnum font-medium">
                      <Money>{formatEur(s.value)}</Money>
                    </span>
                  </div>
                  {/* Against the largest share, so the first bar runs the full width. */}
                  <div className="mt-1 h-1 rounded-full bg-surface-2">
                    <div
                      className="h-1 rounded-full"
                      style={{ width: `${(s.value / largest) * 100}%`, background: s.color }}
                    />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {operations < FEW_OPERATIONS && (
            <p className="mt-4 text-xs leading-snug text-ink-faint">
              {t('expenses.fewOperations', { count: operations })}
            </p>
          )}
        </ScrollingLegend>
      ) : (
        <>
          {/* The window this row splits on is the card's own width, not the
              viewport's: this card is drawn full width on the dashboard and half
              width beside another one, so the same viewport gives it two very
              different widths. A ring of 208px beside a legend whose shortest
              readable line is about 325px needs 565px; below that the two stack,
              which is what the phone already did and what a 768px tablet needs
              too. Read against `md:`, the legend was squeezed to 190px there and
              its amounts ran 90px past the right edge of the page. */}
          <div className="flex flex-col items-start gap-8 @[36rem]:flex-row @[36rem]:items-center">
            <ChartFrame
              className="h-52 w-52 shrink-0 self-center @[36rem]:self-auto"
              name={t('expenses.title')}
              data={partsData(
                shares.map((s) => ({ label: s.label, value: s.value })),
                [t('common:chart.category'), t('common:chart.amount')],
                (v) => formatEur(v),
              )}
            >
              <PieChart>
                <Pie
                  data={shares}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={64}
                  outerRadius={96}
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={false}
                  /* recharts hands the group holding the slices a `tabindex="0"` of its
                     own, on top of the one it puts on the `<svg>`: a second stop on the
                     same drawing, announced "group" with no name, since the reader has
                     no way into the slices from it (they carry `tabindex="-1"`). The
                     ring is named on the `<svg>` above, so this one is only a stop to
                     press `Tab` out of. */
                  rootTabIndex={-1}
                >
                  {shares.map((s) => (
                    <Cell
                      key={s.key}
                      fill={s.color}
                      fillOpacity={dim(s.key)}
                      {...highlight(s.key)}
                    />
                  ))}
                </Pie>
                {/* The allocation ring's own bubble, hung on this ring unchanged. Pointing
                    at an arc said nothing at all here, while the ring beside it on the very
                    same page named what the pointer was on; one bubble rather than a second
                    one of its own, or the two would look alike until the day one of them
                    gains a decimal. The share it prints is this card's own, to the tenth
                    where the row under it is rounded to the unit: the bubble is where the
                    full figure is read, the same relation the allocation legend has with
                    its abbreviated amounts. */}
                <Tooltip isAnimationActive={false} content={<DonutTooltip />} />
              </PieChart>
            </ChartFrame>
            {/* Two columns rather than one row of text across a full-width card:
                `columns` fills them top to bottom, so the ranking still reads down
                the page instead of zig-zagging as a grid would make it.

                A CSS column never widens for its contents, so the split has to be
                measured against the legend's own width rather than the viewport's:
                one line needs about 325px, so two of them plus the gap need 672px.
                Under `lg:` this asked for two columns at 1024px, where the legend
                is 448px wide, and the amounts ran 191px past the edge of the page.
                Hence the extra element: a container cannot query itself, so the
                width the columns answer to is this wrapper's. */}
            <div className="@container min-w-0 flex-1 self-stretch">
              <ul className="gap-8 @[42rem]:columns-2">
                {shares.map((s) => (
                  <li
                    key={s.key}
                    {...highlight(s.key)}
                    // The row keeps its resting position: the padding the
                    // background needs is given back as negative margin, so a card
                    // nobody is pointing at looks exactly as it did. Eight pixels
                    // each side, against a 32px column gap and the card's own 20px,
                    // so the two columns never bleed into one another.
                    className={`-mx-2 break-inside-avoid rounded px-2 text-sm transition-colors pointer-coarse:min-h-9 ${
                      active === s.key ? 'bg-surface-2' : ''
                    }`}
                    style={{ opacity: dim(s.key) }}
                  >
                    <Link
                      to={s.href}
                      className="flex items-center gap-3 py-1.5 pointer-coarse:min-h-9"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: s.color }}
                      />
                      <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
                        {s.label}
                      </span>
                      {/* Through the shared formatter, so the share carries the reader's
                        own decimal separator the way every other figure on this page
                        does. To the unit, where the bubble on the arc carries the tenth:
                        this column is one of four on a row that has to hold a category
                        name whole. */}
                      <span className="shrink-0 tnum text-ink-faint">
                        {formatPercent(s.pct, 0)}
                      </span>
                      <span className="w-24 shrink-0 text-right tnum font-medium">
                        <Money>{formatEur(s.value)}</Money>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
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
