import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart } from 'recharts';
import { windowStart, type TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { LoadError } from './LoadError';
import { Card } from './ui';
import { formatEur, formatPercent } from '../lib/format';
import { PALETTE } from '../lib/assetClasses';
import { Money } from '../lib/privacy';
import { useActiveSegment } from '../lib/useActiveSegment';
import { windowLabelsLong } from '../lib/windows';
import { ChartFrame } from './ChartFrame';
import { GhostBlock, useGhostBlock } from './ghost/GhostPage';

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

/** What names a slice on both sides of the ring. Uncategorised spending has no id. */
const sliceKey = (r: SummaryRow) => r.categoryId ?? 'none';

/**
 * Where the reader's money went, over the window the page is already set to.
 *
 * The window is a prop and the page owns it: a period selector of its own here would be
 * two selectors disagreeing on one screen, and the page offers 24h/7J/1M/3M/YTD/1A/Tout.
 *
 * That hands the ring windows as short as 24h and 7J, where the honest answer is often
 * "not enough happened to divide". Hence the two branches below and the note: a window
 * with nothing in it says so in words, and a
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
  const { active, dim, highlight } = useActiveSegment();

  // The lower bound as an instant, not a day: `24h` is a number of hours before now,
  // and a date-only bound would round it to somewhere between 0 and 24 hours wide.
  const from = useMemo(() => windowStart(new Date(), window)?.toISOString() ?? null, [window]);

  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.categories('summary', window),
    queryFn: () =>
      api.get<SummaryRow[]>(
        `/categories/summary${from ? `?from=${encodeURIComponent(from)}` : ''}`,
      ),
    // The window is a control the reader works, so without this the rows drop to
    // undefined on every chip and the card unmounts back to its loading line.
    placeholderData: keepPreviousData,
  });

  const rows = data ?? [];
  const asGhost = useGhostBlock(isLoading);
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

  // The ring, its legend and its heading drawn from the page's sample answer, at the
  // height they will have, rather than one line of "Chargement…" that becomes a 500px
  // card under a page that is otherwise already there.
  if (asGhost)
    return (
      <GhostBlock label={t('expenses.loading')}>
        <ExpensesDonutCard window={window} className={className} />
      </GhostBlock>
    );

  return (
    <Card className={`@container animate-rise ${className ?? ''}`}>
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
            >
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
                  /* recharts hands the group holding the slices a `tabindex="0"` of its
                     own, on top of the one it puts on the `<svg>`: a second stop on the
                     same drawing, announced "group" with no name, since the reader has
                     no way into the slices from it (they carry `tabindex="-1"`). The
                     ring is named on the `<svg>` above, so this one is only a stop to
                     press `Tab` out of. */
                  rootTabIndex={-1}
                >
                  {slices.map((r, i) => (
                    <Cell
                      key={sliceKey(r)}
                      fill={PALETTE[i]}
                      fillOpacity={dim(sliceKey(r))}
                      {...highlight(sliceKey(r))}
                    />
                  ))}
                </Pie>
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
                {slices.map((r, i) => {
                  const pct = total > 0 ? (Number(r.total) / total) * 100 : 0;
                  return (
                    <li
                      key={sliceKey(r)}
                      {...highlight(sliceKey(r))}
                      // The row keeps its resting position: the padding the
                      // background needs is given back as negative margin, so a card
                      // nobody is pointing at looks exactly as it did. Eight pixels
                      // each side, against a 32px column gap and the card's own 20px,
                      // so the two columns never bleed into one another.
                      className={`-mx-2 flex break-inside-avoid items-center gap-3 rounded px-2 py-1.5 text-sm transition-colors ${
                        active === sliceKey(r) ? 'bg-surface-2' : ''
                      }`}
                      style={{ opacity: dim(sliceKey(r)) }}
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
