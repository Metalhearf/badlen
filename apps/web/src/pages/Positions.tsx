import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { clsx } from 'clsx';
import {
  Area,
  AreaChart,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PALETTE } from '../lib/assetClasses';
import { api } from '../lib/api';
import { IN_FRONT, TOOLTIP_STYLE } from '../lib/chart';
import { Button, Card, EmptyState, Loading, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import {
  chartNumber,
  formatEur,
  formatNumber,
  formatPct,
  formatPercent,
  signClass,
} from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { dateLocale, readDateFormat, formatDate } from '../lib/prefs';
import { IconArrowUp, IconArrowDown, IconClose } from '../components/icons';
import { HoldingRepairForm } from '../components/HoldingRepairForm';
import { LotsEditor, type PositionLot } from '../components/LotsEditor';
import { PriceAgeMark, PriceFreshnessNote } from '../components/PriceFreshness';
import { PriceRefreshButton } from '../components/PriceRefreshButton';
// The rows this page reads, and the accounts screen reads too: one declaration of
// what /positions answers rather than two that could drift.
import { formatQty, type Movement, type PositionRow, type PositionsData } from '../lib/positions';
import { RecordCard, RecordFact, RecordList, SortMenu } from '../components/recordList';
import { useNarrowerThan } from '../lib/useNarrowerThan';

/** What each of the two tables on this page needs to hold all of its columns. */
const POSITIONS_MIN_WIDTH = 52 * 16;
const MOVEMENTS_MIN_WIDTH = 40 * 16;

interface PositionDetail {
  history: { date: string; value: number }[];
  lots: PositionLot[];
}

type SortKey =
  | 'name'
  | 'kind'
  | 'quantity'
  | 'costBasisUnit'
  | 'price'
  | 'value'
  | 'weight'
  | 'gainAbs'
  | 'gainPct';

function formatWeight(w: number): string {
  return formatPercent(w);
}

// The positions screen, at /positions. It used to be the second tab of a
// /patrimoine hub whose only content was that tab bar; the sidebar carries the
// choice now, so the page keeps the heading and drops the bar.
export function Positions() {
  const { t } = useTranslation('wealth');
  // `?ligne=<id>` opens that line's detail on arrival. Read here rather than in the view
  // below, which the tests render without a router on purpose. The segment is French,
  // like every other user-visible piece of URL in this app.
  const [params] = useSearchParams();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('positions.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('positions.subtitle')}</p>
      </div>
      <PositionsView openLine={params.get('ligne')} />
    </div>
  );
}

// The positions body: summary tiles, the positions table and the expandable
// detail. Kept apart from the page header above so the tests can render the
// figures without reading the address; they still wrap it in a memory router,
// because the book with no line at all answers with a link to the add forms.
export function PositionsView({ openLine }: { openLine?: string | null }) {
  const { t } = useTranslation('wealth');
  const { data, error, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['positions'],
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'value',
    dir: 'desc',
  });
  const [expanded, setExpanded] = useState<string | null>(openLine ?? null);

  // A line asked for by address opens on arrival, and again if the address changes
  // without this component being rebuilt: the accounts screen sends the reader here to
  // correct one line, and landing on a table of sixty would be the same as no link.
  useEffect(() => {
    if (openLine) setExpanded(openLine);
  }, [openLine]);

  // Close the position detail on Escape.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' },
    );

  const sorted = useMemo(() => {
    const rows = data?.positions ?? [];
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      let cmp: number;
      if (sort.key === 'name') cmp = a.name.localeCompare(b.name);
      else if (sort.key === 'kind') cmp = a.kind.localeCompare(b.kind);
      else {
        const av = (a[sort.key] ?? -Infinity) as number;
        const bv = (b[sort.key] ?? -Infinity) as number;
        cmp = av - bv;
      }
      return cmp * dir;
    });
  }, [data, sort]);

  // Which of the two shapes the card has room for. The measurement is on the card
  // and not on the window: from `md` up the sidebar takes 248px of the window, so a
  // 768px one leaves this box narrower than a 700px one does.
  const { ref: tableCardRef, narrow } = useNarrowerThan(POSITIONS_MIN_WIDTH);

  if (isError && !data)
    return <LoadError error={error} onRetry={() => void refetch()} retrying={isFetching} />;
  if (isLoading || !data) return <Loading label={t('loading')} />;

  /* No line and no movement: the three summary tiles were a +0,00 € beside two
     dashes, the table a header carrying a 0,00 € total of nothing, and the
     movements card a paragraph explaining what a movement is to a reader who
     cannot record one yet. Each of those sentences is right in its place, and
     none of them is the answer to a first visit. */
  if (data.positions.length === 0 && data.movements.length === 0) {
    return (
      <EmptyState
        title={t('positions.blank.title')}
        help={t('positions.blank.help')}
        action={
          <Link to="/ajouter">
            <Button>{t('positions.blank.cta')}</Button>
          </Link>
        }
        footnote={t('positions.blank.footnote')}
      />
    );
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
        <SummaryCard
          title={t('positions.summaryUnrealized')}
          value={data.summary.unrealized}
          tone
        />
        <SummaryCard
          title={t('positions.summaryRealized')}
          value={data.summary.realized}
          tone
          // The note carries the reason for the dash: no dated lot on file means the
          // realized gain is unknown, and saying zero would be a claim about sells.
          note={
            data.summary.realized === null
              ? t('positions.summaryRealizedUnknown')
              : t('positions.summaryRealizedNote')
          }
        />
        <SummaryCard title={t('positions.summaryTotal')} value={data.summary.total} tone />
      </div>

      <Card className="animate-rise overflow-hidden !p-0" ref={tableCardRef}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg tracking-tight">{t('positions.tableTitle')}</h2>
            <p className="text-xs text-ink-faint">{t('positions.tableSubtitle')}</p>
            <PriceFreshnessNote pricing={data.pricing} className="mt-1" />
          </div>
          <span className="tnum text-sm font-medium">
            <Money>{formatEur(sorted.reduce((s, p) => s + (p.value ?? 0), 0))}</Money>
          </span>
        </div>

        {sorted.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-faint">{t('positions.empty')}</p>
        ) : narrow ? (
          <>
            {/* The sort the column headers carry, for a list that has none. */}
            <div className="border-b border-line px-5 py-2.5">
              <SortMenu
                options={[
                  { value: 'name' as const, label: t('positions.colName') },
                  { value: 'kind' as const, label: t('positions.colKind') },
                  { value: 'quantity' as const, label: t('positions.colQuantity') },
                  { value: 'costBasisUnit' as const, label: t('positions.colCostBasis') },
                  { value: 'price' as const, label: t('positions.colPrice') },
                  { value: 'value' as const, label: t('positions.colValue') },
                  { value: 'weight' as const, label: t('positions.colWeight') },
                  { value: 'gainAbs' as const, label: t('positions.colGainAbs') },
                  { value: 'gainPct' as const, label: t('positions.colGainPct') },
                ]}
                value={sort.key}
                dir={sort.dir}
                // `toggleSort` on the key already held flips the direction, which is
                // exactly what the two controls each need and neither has to know.
                onChange={(key) => key !== sort.key && toggleSort(key)}
                onToggleDir={() => toggleSort(sort.key)}
              />
            </div>
            <RecordList label={t('positions.tableTitle')}>
              {sorted.map((p) => (
                <PositionCard key={p.id} position={p} onOpen={() => setExpanded(p.id)} />
              ))}
            </RecordList>
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  <SortTh
                    label={t('positions.colName')}
                    col="name"
                    sort={sort}
                    onClick={toggleSort}
                    className="pl-5 text-left"
                  />
                  <SortTh
                    label={t('positions.colKind')}
                    col="kind"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-left"
                  />
                  <SortTh
                    label={t('positions.colQuantity')}
                    col="quantity"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colCostBasis')}
                    col="costBasisUnit"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colPrice')}
                    col="price"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colValue')}
                    col="value"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colWeight')}
                    col="weight"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colGainAbs')}
                    col="gainAbs"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <SortTh
                    label={t('positions.colGainPct')}
                    col="gainPct"
                    sort={sort}
                    onClick={toggleSort}
                    className="text-right"
                  />
                  <th className="py-2.5 pr-5 pl-4 text-right font-medium">
                    {t('positions.colTrend')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => setExpanded(p.id)}
                    className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-2"
                  >
                    <td className="py-3 pl-5">
                      <span className="font-medium">{p.name}</span>
                      {p.ticker && <span className="ml-2 text-xs text-ink-faint">{p.ticker}</span>}
                    </td>
                    <td className="py-3">
                      <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-soft">
                        {t(`positions.kind.${p.kind}`, { defaultValue: p.kind })}
                      </span>
                    </td>
                    <td className="py-3 text-right tnum">{formatQty(p.quantity)}</td>
                    <td className="py-3 text-right tnum">
                      {p.costBasisUnit !== null ? <Money>{formatEur(p.costBasisUnit)}</Money> : '—'}
                    </td>
                    <td className="py-3 text-right tnum">
                      <PositionPrice position={p} />
                    </td>
                    <td className="py-3 text-right tnum font-medium">
                      {p.value !== null ? <Money>{formatEur(p.value)}</Money> : '—'}
                    </td>
                    <td className="py-3 text-right tnum text-ink-soft">{formatWeight(p.weight)}</td>
                    <td
                      className={clsx(
                        'py-3 text-right tnum',
                        p.gainAbs !== null ? signClass(p.gainAbs) : 'text-ink-faint',
                      )}
                    >
                      {p.gainAbs !== null ? (
                        <>
                          {p.gainAbs >= 0 ? '+' : ''}
                          <Money>{formatEur(p.gainAbs)}</Money>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      className={clsx(
                        'py-3 text-right tnum',
                        p.gainPct !== null ? signClass(p.gainPct) : 'text-ink-faint',
                      )}
                    >
                      {p.gainPct !== null ? formatPct(p.gainPct) : '—'}
                    </td>
                    <td className="py-3 pr-5 pl-4">
                      <div className="ml-auto h-8 w-24">
                        <Sparkline data={p.spark} up={(p.gainAbs ?? 0) >= 0} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* The two commentaries, under the table the reader came for and beside each
          other rather than stacked: they are remarks about the figures above, not
          the way in to them, and two full-width cards cost a screen height each.
          Either can be absent (no line at all, no positive gain to tax), so the
          row only splits in two when there really are two. */}
      {(() => {
        const top = [...data.positions].sort((a, b) => b.weight - a.weight)[0] ?? null;
        const fiscal = fiscalEstimate(data.positions);
        if (!top && !fiscal) return null;
        return (
          <div
            className={clsx(
              'grid gap-5 max-md:grid-cols-1',
              top && fiscal ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            {top && <DiversificationCard top={top} />}
            {fiscal && <FiscalCard estimate={fiscal} />}
          </div>
        );
      })()}

      <MovementsCard movements={data.movements} />

      {/* Position detail opens in a modal so it stays fully visible on long lists. */}
      {(() => {
        const sel = sorted.find((p) => p.id === expanded);
        if (!sel) return null;
        return (
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4"
            onClick={() => setExpanded(null)}
          >
            {/* Wider than it was: the lot table under the curve carries seven columns
                and an action per row, and at three columns of width it scrolled
                sideways on a laptop. */}
            <div
              className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-5 flex items-start justify-between gap-3">
                <h2 className="font-display text-lg tracking-tight">
                  {sel.name}
                  {sel.ticker && <span className="ml-2 text-sm text-ink-faint">{sel.ticker}</span>}
                </h2>
                <button
                  type="button"
                  onClick={() => setExpanded(null)}
                  aria-label={t('positions.closeDetail')}
                  className="-mr-1 rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink"
                >
                  <IconClose width={18} height={18} />
                </button>
              </div>
              <PositionDetailPanel
                id={sel.id}
                name={sel.name}
                feesTotal={sel.feesTotal}
                quantity={sel.quantity}
                quantityFromLots={sel.quantityFromLots}
              />
              {/* The rule and the heading are drawn here rather than by the form: the
                  form is the fields alone now, because a dialog opened over a compte
                  frames it in the shape of a dialog. Here it closes a panel that has
                  already shown the curve and the thread of lots, so it is a section of
                  that panel and reads as one. */}
              <section className="mt-6 border-t border-line pt-5">
                <h3 className="font-display text-base tracking-tight">
                  {t('positions.repair.title')}
                </h3>
                <div className="mt-1">
                  <HoldingRepairForm
                    accountId={sel.accountId}
                    holdingId={sel.id}
                    // The declared state is on the row rather than inside `editable`: the
                    // table reads it too, and sending it twice in the payload would be a
                    // second copy to keep in step for nothing.
                    editable={{ ...sel.editable, worthlessAt: sel.worthlessAt }}
                    fromLots={sel.quantityFromLots}
                    heldQuantity={formatQty(sel.quantity)}
                    heldCostBasis={sel.costBasis === null ? '—' : formatEur(sel.costBasis)}
                    heldFees={sel.feesTotal === null ? '—' : formatEur(sel.feesTotal)}
                    onDone={() => setExpanded(null)}
                  />
                </div>
              </section>
            </div>
          </div>
        );
      })()}
    </>
  );
}

/**
 * The last dated orders, under everything else.
 *
 * The list is empty for most readers and that is the state worth designing: no
 * screen in this product writes a Trade, so lots arrive only with the
 * demonstration seed or a restored backup. A blank card would read as a bug, so
 * the empty state says what a movement is, why the reader has none, and where
 * their deposits and withdrawals actually are — those are cash on an account,
 * a different quantity, and mixing the two into one column would invite a sum
 * that means nothing.
 */
function MovementsCard({ movements }: { movements: Movement[] }) {
  const { t } = useTranslation('wealth');
  const { ref, narrow } = useNarrowerThan(MOVEMENTS_MIN_WIDTH);
  return (
    <Card className="animate-rise overflow-hidden !p-0" ref={ref}>
      <div className="border-b border-line px-5 py-4">
        <h2 className="font-display text-lg tracking-tight">{t('positions.movementsTitle')}</h2>
        <p className="text-xs text-ink-faint">{t('positions.movementsSubtitle')}</p>
      </div>

      {movements.length === 0 ? (
        <div className="px-5 py-6">
          <p className="text-sm font-medium">{t('positions.movementsEmpty')}</p>
          <p className="mt-2 max-w-2xl text-sm text-ink-soft">{t('positions.movementsEmptyWhy')}</p>
          <p className="mt-2 max-w-2xl text-sm text-ink-faint">
            {t('positions.movementsEmptyCash')}
          </p>
        </div>
      ) : narrow ? (
        <RecordList label={t('positions.movementsTitle')}>
          {movements.map((m, i) => (
            <RecordCard
              key={`${m.date}-${i}`}
              title={
                <span className="text-sm">
                  <span className="font-medium">
                    {m.name ?? <span className="text-ink-faint">{t('positions.movUnnamed')}</span>}
                  </span>
                  <span
                    className={clsx(
                      'ml-2 rounded-full px-2 py-0.5 text-xs uppercase tracking-wide',
                      m.side === 'sell'
                        ? 'bg-negative/10 text-negative'
                        : 'bg-brand-soft text-brand',
                    )}
                  >
                    {m.side === 'sell' ? t('positions.lotSell') : t('positions.lotBuy')}
                  </span>
                </span>
              }
              amount={
                <RecordFact label={t('positions.movAmount')} className="tnum text-sm font-medium">
                  <Money>{formatEur(m.amount)}</Money>
                </RecordFact>
              }
              meta={
                <>
                  <span className="min-w-0 break-words">
                    <RecordFact label={t('positions.lotDate')} className="tnum">
                      {formatDate(m.date)}
                    </RecordFact>
                    {' · '}
                    <RecordFact label={t('positions.movAccount')}>{m.accountName}</RecordFact>
                  </span>
                  <span>
                    <RecordFact label={t('positions.lotQuantity')} className="tnum">
                      {formatQty(m.quantity)}
                    </RecordFact>
                    {' × '}
                    <RecordFact label={t('positions.lotUnitPrice')} className="tnum">
                      <Money>{formatEur(m.unitPrice)}</Money>
                    </RecordFact>
                  </span>
                </>
              }
            />
          ))}
        </RecordList>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2.5 pl-5 text-left font-medium">{t('positions.lotDate')}</th>
                <th className="py-2.5 text-left font-medium">{t('positions.lotType')}</th>
                {/* The same word the table above uses for the same thing, from the
                    same key: the two lists name one notion. */}
                <th className="py-2.5 text-left font-medium">{t('positions.colName')}</th>
                <th className="py-2.5 text-left font-medium">{t('positions.movAccount')}</th>
                <th className="py-2.5 text-right font-medium">{t('positions.lotQuantity')}</th>
                <th className="py-2.5 text-right font-medium">{t('positions.lotUnitPrice')}</th>
                <th className="py-2.5 pr-5 text-right font-medium">{t('positions.movAmount')}</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m, i) => (
                <tr key={`${m.date}-${i}`} className="border-b border-line last:border-0">
                  <td className="py-3 pl-5 tnum">{formatDate(m.date)}</td>
                  <td className="py-3">
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide',
                        m.side === 'sell'
                          ? 'bg-negative/10 text-negative'
                          : 'bg-brand-soft text-brand',
                      )}
                    >
                      {m.side === 'sell' ? t('positions.lotSell') : t('positions.lotBuy')}
                    </span>
                  </td>
                  <td className="py-3">
                    {m.name ?? <span className="text-ink-faint">{t('positions.movUnnamed')}</span>}
                  </td>
                  <td className="py-3 text-ink-soft">{m.accountName}</td>
                  <td className="py-3 text-right tnum">{formatQty(m.quantity)}</td>
                  <td className="py-3 text-right tnum">
                    <Money>{formatEur(m.unitPrice)}</Money>
                  </td>
                  <td className="py-3 pr-5 text-right tnum font-medium">
                    <Money>{formatEur(m.amount)}</Money>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* The biggest line, as a share of the whole. Reads top to bottom — heading, the
 * figure, then the remark about it — because the card is half the page wide now
 * and a figure set beside a three-line note would drop under it anyway. */
function DiversificationCard({ top }: { top: PositionRow }) {
  const { t } = useTranslation('wealth');
  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('positions.diversTitle')}</h2>
      <p className="mt-4 text-xs uppercase tracking-wider text-ink-faint">
        {t('positions.diversTop')}
      </p>
      <p className="tnum font-display text-2xl tracking-tight">{formatWeight(top.weight)}</p>
      {/* The name of a fund runs long and the column is narrow: let it wrap on a
          word rather than push the card past its track. */}
      <p className="break-words text-xs text-ink-faint">{top.name}</p>
      <p className="mt-4 text-sm text-ink-soft">{t('positions.diversNote')}</p>
    </Card>
  );
}

/**
 * Rough tax on positive unrealized gains, and the incentive to hold to the
 * PEA (5y) / AV (8y) maturity where only social charges remain.
 *
 * Null when no line shows a positive gain: there is no tax to estimate, and the
 * caller needs to know that before it lays the row out, since a lone card in a
 * two-column grid would sit at half width with a hole beside it.
 */
function fiscalEstimate(positions: PositionRow[]): { taxNow: number; taxMatured: number } | null {
  // Since 2026 social charges split by asset: 18.6 % on securities, crypto and
  // the PEA, 17.2 % kept on life insurance. Income tax on gains stays at 12.8 %.
  const IR = 0.128;
  const SOCIAL = 0.186;
  const SOCIAL_AV = 0.172;
  const now = Date.now();
  // Is the wrapper past its tax maturity (PEA 5 years, AV 8 years from opening)?
  const isMatured = (p: PositionRow): boolean => {
    if (p.accountType !== 'pea' && p.accountType !== 'av') return false;
    if (!p.accountOpenedAt) return false;
    const d = new Date(p.accountOpenedAt);
    d.setFullYear(d.getFullYear() + (p.accountType === 'pea' ? 5 : 8));
    return now >= d.getTime();
  };
  let taxNow = 0;
  let taxMatured = 0;
  let any = false;
  for (const p of positions) {
    if (p.gainAbs == null || p.gainAbs <= 0) continue;
    any = true;
    const isWrapper = p.accountType === 'pea' || p.accountType === 'av';
    // A matured wrapper drops the income-tax share and keeps its own social rate.
    const social = p.accountType === 'av' ? SOCIAL_AV : SOCIAL;
    // Today's rate reflects the actual maturity status; "matured" is the target.
    taxNow += p.gainAbs * (isWrapper && isMatured(p) ? social : social + IR);
    taxMatured += p.gainAbs * (isWrapper ? social : social + IR);
  }
  return any ? { taxNow, taxMatured } : null;
}

function FiscalCard({ estimate }: { estimate: { taxNow: number; taxMatured: number } }) {
  const { t } = useTranslation('wealth');
  const { taxNow, taxMatured } = estimate;
  return (
    <Card className="@container animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-lg tracking-tight">{t('positions.fiscalTitle')}</h2>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('positions.fiscalSubtitle')}
        </span>
      </div>
      {/* Three across only when this card really is wide, which is not the same
          question as whether the viewport is. The card sits in a two-column row,
          so at 768px it is 226px wide and `md:` still asked for three tiles: they
          came out 53px each and the third one's info dot sat past the right edge
          of the page. 26rem is the width at which the tiles clear 115px. */}
      <div className="grid grid-cols-1 gap-3 @[26rem]:grid-cols-3">
        {/* The rates the whole card runs on hang off the first figure rather than
            closing the card in grey type: they are what turns a gain into this amount,
            and four lines of tax law under three tiles was the largest thing on the
            block while being the least read. The mark sits on "if sold today" because
            that is the figure the rates are applied to in full; the other two are that
            same arithmetic with the income-tax share removed. */}
        <StatTile
          label={t('positions.fiscalToday')}
          money
          value={formatEur(taxNow)}
          valueClass="text-negative"
          info={t('positions.fiscalNote')}
        />
        <StatTile label={t('positions.fiscalMatured')} money value={formatEur(taxMatured)} />
        <StatTile
          label={t('positions.fiscalSaving')}
          money
          value={formatEur(taxNow - taxMatured)}
          valueClass="text-positive"
          info={t('positions.fiscalSavingInfo')}
        />
      </div>
    </Card>
  );
}

function SummaryCard({
  title,
  value,
  tone,
  note,
}: {
  title: string;
  /** Null when the figure has nothing behind it: shown as a dash, never as a zero. */
  value: number | null;
  tone?: boolean;
  note?: string;
}) {
  return (
    <StatTile
      card
      large
      money={value !== null}
      label={title}
      value={value === null ? '—' : `${tone && value >= 0 ? '+' : ''}${formatEur(value)}`}
      valueClass={tone && value !== null ? signClass(value) : 'text-ink'}
      sub={note}
      subClass="text-ink-faint"
    />
  );
}

/**
 * What a line is quoted at, and the four different things "no figure here" means.
 *
 * Shared by the table and by the record the same line becomes on a narrow screen:
 * the distinction between a price nobody has, a price the reader declared worth
 * nothing and a price quoted in a currency nothing converts is the whole content of
 * this cell, and it is not a distinction to re-derive in a second place.
 */
function PositionPrice({ position: p, roomy }: { position: PositionRow; roomy?: boolean }) {
  const { t } = useTranslation('wealth');
  if (p.price !== null) {
    return (
      <span className="inline-flex items-center justify-end gap-1.5">
        <Money>{formatEur(p.price)}</Money>
        <PriceAgeMark date={p.priceDate} kind={p.kind} />
        {/* Next to the warning that the price is old, because that is where the
            reader is looking when they want a new one. */}
        <PriceRefreshButton holdingId={p.id} roomy={roomy} />
      </span>
    );
  }
  if (p.worthlessAt) {
    // Not a missing price: a declared one. The value beside it shows a real 0
    // rather than a dash, so the line says "worth nothing" where the others say
    // "we do not know".
    return (
      <span
        className="text-ink-soft"
        title={t('freshness.worthlessOn', { date: formatDate(p.worthlessAt) })}
      >
        {t('freshness.worthless')}
      </span>
    );
  }
  if (p.quoteCurrency) {
    // Not the same fact as "no price": this one is known, stored and unusable, and
    // the reader has nothing to retry.
    return (
      <span
        className="text-negative"
        title={t('freshness.quotedIn', { currency: p.quoteCurrency })}
      >
        {t('freshness.quotedIn', { currency: p.quoteCurrency })}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="text-negative" title={t('freshness.noPrice')}>
        {t('freshness.noPrice')}
      </span>
      <PriceRefreshButton holdingId={p.id} roomy={roomy} />
    </span>
  );
}

/**
 * One line, as a record rather than a table row.
 *
 * Ten columns do not fit on a phone and never will, so they are ranked instead of
 * squeezed: the name and what the line is worth on the first line, what it is made
 * of underneath, and the gain where the eye already is, beside the value. The
 * trend keeps its sparkline, at the full width of the record rather than in a
 * 96px column.
 *
 * The whole record opens the detail, which is what the table row does. It is not
 * a `<button>` around everything, because the price already carries one: the name
 * is the button and its `::after` covers the record, so a press anywhere lands on
 * it and the refresh button, raised above that overlay, keeps its own press.
 */
function PositionCard({ position: p, onOpen }: { position: PositionRow; onOpen: () => void }) {
  const { t } = useTranslation('wealth');
  return (
    <RecordCard
      className="relative"
      title={
        <span className="text-sm">
          {/* 44px tall, like every other target in a record: the press that counts is
              the one on the whole card, through the `::after` below, and the measure
              can only see the box of the button itself. */}
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex min-h-11 items-center text-left font-medium after:absolute after:inset-0 after:content-['']"
          >
            {p.name}
          </button>
          {p.ticker && <span className="ml-2 text-xs text-ink-faint">{p.ticker}</span>}
          <span className="ml-2 inline-block rounded-full border border-line px-2 py-0.5 text-xs uppercase tracking-wide text-ink-soft">
            {t(`positions.kind.${p.kind}`, { defaultValue: p.kind })}
          </span>
        </span>
      }
      amount={
        <>
          <RecordFact label={t('positions.colValue')} className="tnum text-sm font-medium">
            {p.value !== null ? <Money>{formatEur(p.value)}</Money> : '—'}
          </RecordFact>
          <RecordFact
            label={t('positions.colGainAbs')}
            className={clsx(
              'mt-0.5 block text-xs tnum',
              p.gainAbs !== null ? signClass(p.gainAbs) : 'text-ink-faint',
            )}
          >
            {p.gainAbs !== null ? (
              <>
                {p.gainAbs >= 0 ? '+' : ''}
                <Money>{formatEur(p.gainAbs)}</Money>
                {p.gainPct !== null && ` ${formatPct(p.gainPct)}`}
              </>
            ) : (
              '—'
            )}
          </RecordFact>
        </>
      }
      meta={
        <>
          <span className="min-w-0 break-words">
            <RecordFact label={t('positions.colQuantity')} className="tnum">
              {formatQty(p.quantity)}
            </RecordFact>
            {' · '}
            <RecordFact label={t('positions.colCostBasis')} className="tnum">
              {p.costBasisUnit !== null ? <Money>{formatEur(p.costBasisUnit)}</Money> : '—'}
            </RecordFact>
          </span>
          <RecordFact label={t('positions.colWeight')} className="tnum">
            {formatWeight(p.weight)}
          </RecordFact>
        </>
      }
    >
      <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-ink-soft">
        {/* Raised above the overlay that makes the record open its detail, so the
            one control inside it keeps its own press. */}
        <RecordFact label={t('positions.colPrice')} className="relative z-10 tnum">
          <PositionPrice position={p} roomy />
        </RecordFact>
        <div className="h-7 w-24 shrink-0">
          <Sparkline data={p.spark} up={(p.gainAbs ?? 0) >= 0} />
        </div>
      </div>
    </RecordCard>
  );
}

// Sortable header cell (local: the positions table has more columns than accounts).
function SortTh({
  label,
  col,
  sort,
  onClick,
  className,
}: {
  label: string;
  col: SortKey;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onClick: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={clsx('py-2.5 font-medium', className)}>
      <button
        onClick={() => onClick(col)}
        className={clsx('inline-flex items-center gap-1 hover:text-ink', active && 'text-ink')}
      >
        {label}
        {active &&
          (sort.dir === 'asc' ? (
            <IconArrowUp width={12} height={12} />
          ) : (
            <IconArrowDown width={12} height={12} />
          ))}
      </button>
    </th>
  );
}

// Mini trend line, no axes.
function Sparkline({ data, up }: { data: number[]; up: boolean }) {
  if (data.length < 2) return <span className="block text-right text-xs text-ink-faint">—</span>;
  const color = up ? 'var(--positive)' : 'var(--negative)';
  const chartData = data.map((value, i) => ({ i, value }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={chartData} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function PositionDetailPanel({
  id,
  name,
  feesTotal,
  quantity,
  quantityFromLots,
}: {
  id: string;
  name: string;
  feesTotal: number | null;
  quantity: number;
  quantityFromLots: boolean;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const { data, isLoading } = useQuery({
    queryKey: ['position', id],
    queryFn: () => api.get<PositionDetail>(`/positions/${id}`),
  });
  const dateFmt = readDateFormat();
  const formatTick = (v: string) =>
    dateFmt === 'locale'
      ? new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: '2-digit' }).format(
          new Date(v),
        )
      : formatDate(v, dateFmt);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('positions.valueOverTime', { name })}
          </p>
          {isLoading || !data ? (
            <p className="text-sm text-ink-faint">{t('loading')}</p>
          ) : data.history.length < 2 ? (
            <p className="text-sm text-ink-faint">{t('positions.notEnoughHistory')}</p>
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.history} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                  <defs>
                    <linearGradient id={`pos-${id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="date"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                    minTickGap={32}
                    tickFormatter={formatTick}
                  />
                  <YAxis
                    width={48}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                    tickFormatter={(v: number) => pf.axis(formatEur(v, { compact: true }))}
                  />
                  <Tooltip
                    cursor={{ stroke: 'var(--line-strong)' }}
                    contentStyle={TOOLTIP_STYLE}
                    labelFormatter={(label) => formatDate(String(label))}
                    formatter={(v) => [
                      pf.amount(formatEur(chartNumber(v))),
                      t('positions.tooltipValue'),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="var(--brand)"
                    strokeWidth={2}
                    fill={`url(#pos-${id})`}
                  />
                  {/* Buy/sell lots, snapped to the nearest point on the curve. */}
                  {data.lots.map((l, i) => {
                    const t0 = new Date(l.date).getTime();
                    const near = data.history.reduce((a, b) =>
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
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* The two figures the line carries beside its curve: what holding it has cost
            in brokerage, and how many lots say what it is made of. The lot table itself
            is below, at the full width of the panel, because it is now a working
            surface with seven columns and an action per row rather than a summary. */}
        <div>
          {feesTotal !== null && feesTotal > 0 && (
            <div className="mb-3 flex items-baseline justify-between rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2">
              <span className="text-xs uppercase tracking-wider text-ink-faint">
                {t('positions.feesTotal')}
              </span>
              <span className="tnum text-sm font-semibold text-negative">
                −<Money>{formatEur(feesTotal)}</Money>
              </span>
            </div>
          )}
          <QuantityNote quantity={quantity} fromLots={quantityFromLots} />
        </div>
      </div>
      {data && (
        <LotsEditor
          holdingId={id}
          lots={data.lots}
          // The switch, said at the moment it is about to happen and not after. A reader
          // typing their first lot has to know it before they save it: the quantity they
          // typed stops being read, the lots answer instead, and the figure they see in
          // every total changes. Only while there is no lot: once the lots decide, the
          // note beside the curve and the repair form both say so already.
          notice={
            quantityFromLots ? null : (
              <p className="mb-3 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 text-xs text-ink-soft">
                {t('positions.lotEdit.firstLotSwitch', { quantity: formatQty(quantity) })}
              </p>
            )
          }
        />
      )}
      <CompositionSection id={id} />
    </div>
  );
}

/**
 * The quantity of the line, and which of the two possible answers it is.
 *
 * Beside the curve rather than only inside the correction form, because it is the figure
 * every other number on the row is computed from: a reader who has just saved their first
 * lot and watched the value of the line move needs the reason in the same glance.
 */
function QuantityNote({ quantity, fromLots }: { quantity: number; fromLots: boolean }) {
  const { t } = useTranslation('wealth');
  return (
    <div className="rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('positions.colQuantity')}
        </span>
        <span className="tnum text-sm font-semibold">{formatQty(quantity)}</span>
      </div>
      <p className="mt-0.5 text-xs text-ink-faint">
        {fromLots ? t('positions.quantityFromLots') : t('positions.quantityStated')}
      </p>
    </div>
  );
}

interface Composition {
  sectors: { key: string; pct: number }[];
  holdings: { name: string; pct: number }[];
  source: string;
  fetchedAt: string;
}

// Sector weightings (donut) + top holdings for an ETF/fund line. Fetched lazily
// from the keyless composition endpoint; renders nothing when unavailable.
function CompositionSection({ id }: { id: string }) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useQuery({
    queryKey: ['position-composition', id],
    queryFn: () => api.get<Composition | null>(`/positions/${id}/composition`),
    staleTime: 60 * 60 * 1000,
  });
  if (isLoading || !data || (data.sectors.length === 0 && data.holdings.length === 0)) return null;

  // Keep the top few sectors; fold the rest into "Autres" (colors never cycle).
  const max = Math.min(6, PALETTE.length - 1);
  const sorted = [...data.sectors].sort((a, b) => b.pct - a.pct);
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
    <div className="border-t border-line pt-5">
      <p className="mb-4 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('positions.composition')}
      </p>

      <div className="flex items-start gap-6 max-sm:flex-col">
        {pie.length > 0 && (
          <div className="h-36 w-36 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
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
                >
                  {pie.map((s) => (
                    <Cell key={s.name} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v, n) => [`${oneDecimal(chartNumber(v))} %`, n]}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Two equal columns: sectors and top holdings, top 6 each. */}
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
                    <span className="tnum shrink-0 text-ink">{oneDecimal(s.pct)} %</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.holdings.length > 0 &&
            (() => {
              const topH = [...data.holdings].sort((a, b) => b.pct - a.pct).slice(0, 6);
              // The rest of the fund spread over its (many) other positions.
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
                        <span className="tnum shrink-0 text-ink">{oneDecimal(h.pct)} %</span>
                      </li>
                    ))}
                    {restH > 0.05 && (
                      <li className="flex items-center justify-between gap-3">
                        <span className="truncate text-ink-faint">
                          {t('positions.sectorOther')}
                        </span>
                        <span className="tnum shrink-0 text-ink-faint">{oneDecimal(restH)} %</span>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })()}
        </div>
      </div>
    </div>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const oneDecimal = (n: number) => formatNumber(n, { decimals: 1 });
