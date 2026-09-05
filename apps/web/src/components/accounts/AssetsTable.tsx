import { Fragment, useId, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { compareAmounts, progressRatio } from '@badlen/shared';
import { formatEur, formatPct, formatPercent } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { usePersistentState } from '../../lib/usePersistentState';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { Card, Switch } from '../ui';
import { RecordCard, RecordFact, RecordList, SortMenu } from '../recordList';
import type { ListedThing } from './categories';
import { CategoryRing } from './CategoryRing';
import { Sparkline } from './Sparkline';
import { IconCaretUp, IconEdit } from '../icons';
import { RowIconButton } from '../rowActions';
import { AssetSearch, FilterChip } from './AssetFilters';
import {
  choicesOf,
  groupAssets,
  selectAssets,
  totalsOf,
  type AssetRow,
  type AssetSort,
  type AssetSortKey,
  type AssetTotals,
} from './assets';

/**
 * The first tab of a perimeter, at both levels of the accounts screen.
 *
 * Named for what it lists and so named twice: Comptes over a category, Lignes over an
 * account. `holds` below carries that same distinction into the total and into the
 * sentence a fruitless search gets.
 *
 * What a reader asks of a list of assets is not "how much is each one worth" but "which
 * of these carries my money, and which of them is working". Four columns answer that:
 * the share, so the list can be read as a whole; the value; what each one has gained
 * since it was bought; and what it has done since January. The first says where the
 * money is, the last two say what it did there.
 *
 * **The share is a ring, everywhere it is drawn.** A share drawn a third way, after the
 * segmented bar of the category cards and this ring, would be a third visual language on
 * one screen: the ring is `CategoryRing` at 16px and without its centre figure, so the
 * mark a reader learns on one screen means the same thing on the other. It is a length
 * beside a written percentage rather than instead of one, which is what keeps a 0.4 % row
 * readable at all.
 *
 * **A percentage is never averaged.** The pill on a group header and on the Total row is
 * the sum of the gains over the sum of the capital they were made on, from `invested` in
 * `computeWindowChange`. Averaging the rows' percentages would give a 800 € line the same
 * say as a 100 000 € one, and this screen would then disagree with the Performance tab
 * one click away.
 *
 * **A column nobody can fill is not drawn.** A category of passbooks has no gain and no
 * return, and a column of dashes across it would read as a portfolio that earned nothing.
 * What the perimeter carries decides which columns exist, and the width the table asks
 * for before it becomes a list of records is the sum of the ones actually drawn -- so four
 * columns keep their table where six cannot, which is the same bargain the Transactions
 * tab strikes. The switch that groups by type is the same rule applied to a control: see
 * `canGroup` below.
 *
 * **A row of held lines carries two doors, and they answer two questions.** The name opens
 * what the line has been worth and what it is made of; the pencil beside it opens the seven
 * figures somebody declared about it, which is the only place in the product that corrects
 * or deletes a line (`LineRepairDialog`). Both are on the row because both are about the
 * row, and a reader is one reach from the figure they came to fix.
 *
 * **Beside the name, and not in a column of its own.** A column is what every other list of
 * this app gives a row action, and it was written that way first: 4rem of it, added to the
 * sum above, took the account's own Lignes tab past its threshold at 1280px and turned the
 * table into a list of records on an ordinary laptop. Measured, not supposed -- that tab has
 * 750px of card beside the sidebar and the category rail, against 736 the six columns ask
 * for. So the pencil shares the cell of the name, which is the one column here that answers
 * a squeeze by wrapping rather than by clipping: a fund whose name runs long takes a second
 * line, and not one amount moves.
 */
export function AssetsTable({
  rows,
  label,
  holds,
  storageKey,
  withInstitution = true,
  institutionLabel,
  emptyLabel,
  valueNote,
  onOpenRow,
  onRepairRow,
  footer,
}: {
  rows: AssetRow[];
  /** Names the list for a reader who hears it rather than sees it. */
  label: string;
  /**
   * What the rows are, in the one word the product uses for that thing: the total says
   * "3 comptes" over a category and "1 ligne" over an account, and a search that finds
   * nothing says which of the two it found none of. It comes from `categories.ts`, next
   * to the tab names, because it is the same decision made once.
   */
  holds: ListedThing;
  /** Where the grouping switch and the folded groups are remembered. */
  storageKey: string;
  /** False where every row is held in the same place, which is inside one account. */
  withInstitution?: boolean;
  /**
   * What that filter is called, when "Établissement" is not what it lists. The overview
   * of every line puts the account holding each one in the same slot, and a filter over
   * four account names headed "Établissement" names something else.
   */
  institutionLabel?: string;
  emptyLabel: string;
  /** What qualifies a row's figure: how old the price is, when the balance was stated. */
  valueNote?: (row: AssetRow) => ReactNode;
  /**
   * What pressing the name of a row does, where a row opens something instead of leading
   * somewhere: a held line opens its own panel on this very tab. Absent leaves the name a
   * link, or plain text on a row that has neither.
   */
  onOpenRow?: (row: AssetRow) => void;
  /**
   * What the pencil beside a name corrects, where a row carries something to correct: a
   * held line has seven figures somebody declared. Absent on a list of accounts, which are
   * led to and corrected on their own sheet. A row held in a closed account keeps its name
   * and loses its pencil, decided here rather than by each caller: a control that does
   * nothing is worse than no control, and the flag saying so is already on the row.
   */
  onRepairRow?: (row: AssetRow) => void;
  /** What the card ends on, if anything: the way to add a line, on an account. */
  footer?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const headingId = useId();

  const [groupPref, setGroupPref] = usePersistentState(`${storageKey}:grouped`, false);
  const [folded, setFolded] = usePersistentState<Record<string, boolean>>(
    `${storageKey}:folded`,
    {},
  );
  const [filter, setFilter] = usePersistentState(`${storageKey}:filter`, {
    types: [] as string[],
    institutions: [] as string[],
    search: '',
  });
  const [sort, setSort] = usePersistentState<AssetSort>(`${storageKey}:sort`, {
    key: 'value',
    dir: 'desc',
  });

  const shown = useMemo(() => selectAssets(rows, filter, sort), [rows, filter, sort]);
  const typeChoices = useMemo(
    () => countedChoices(rows, (row) => ({ key: row.typeKey, label: row.typeLabel })),
    [rows],
  );
  const institutionChoices = useMemo(() => {
    if (!withInstitution) return [];
    return countedChoices(rows, (row) =>
      row.institution ? { key: row.institution, label: row.institution } : null,
    );
  }, [rows, withInstitution]);

  /**
   * Whether grouping by type is a question worth asking here, and therefore whether the
   * switch exists at all.
   *
   * Derived from the rows and not from what the perimeter is called: a category of
   * comptes courants and a PEA holding nothing but ETF both carry one type, and one
   * group header over the whole list tells the reader something they can already see.
   * A category that gains its first assurance vie gets the switch back on the same
   * render, and no list of the categories that deserve one has to be kept in step.
   *
   * On `rows` and not on the filtered ones, so narrowing the list down to one type does
   * not take away the control that is showing the reader the types.
   */
  const canGroup = typeChoices.length > 1;
  const grouped = canGroup && groupPref;

  // The totals of what is on screen and not of everything the perimeter holds. A heading
  // claiming a figure its own rows do not add up to is a defect; a reader who has
  // narrowed the list down is asking what the narrowed list is worth.
  const totals = useMemo(() => totalsOf(shown), [shown]);
  const groups = useMemo(
    () => (grouped ? groupAssets(shown, (key) => labelOfType(shown, key)) : []),
    [grouped, shown],
  );

  /**
   * Which money columns this perimeter has anything to put in, and therefore how much
   * width the table asks for. The type column goes when the grouping is on: the group
   * header above the rows already names it, and repeating it on every row of a fold is
   * how a table earns a column that says the same word forty times.
   */
  const columns = useMemo(
    () => ({
      type: !grouped,
      gain: rows.some((it) => it.gainAbs !== null),
      ytd: rows.some((it) => it.ytdAbs !== null),
      trend: rows.some((it) => it.spark !== null),
    }),
    [grouped, rows],
  );
  const minWidth =
    COLUMN_REM.name +
    COLUMN_REM.share +
    COLUMN_REM.value +
    (columns.type ? COLUMN_REM.type : 0) +
    (columns.gain ? COLUMN_REM.gain : 0) +
    (columns.ytd ? COLUMN_REM.ytd : 0) +
    (columns.trend ? COLUMN_REM.trend : 0);

  // Measured on the card and not on the window: the sidebar takes 248px of the window
  // from `md` up, so a 768px window leaves this box narrower than a 767px one does.
  const { ref: cardRef, narrow } = useNarrowerThan(minWidth * 16);

  const sortOptions = [
    { value: 'value' as const, label: t('accounts.assets.colValue') },
    { value: 'name' as const, label: t('accounts.assets.colName') },
    { value: 'type' as const, label: t('accounts.assets.colType') },
    ...(columns.gain ? [{ value: 'gain' as const, label: t('accounts.assets.colGain') }] : []),
    ...(columns.ytd ? [{ value: 'ytd' as const, label: t('accounts.assets.colYtd') }] : []),
  ];

  const foldToggle = (key: string) => () =>
    setFolded((prev) => ({ ...prev, [key]: !(prev[key] ?? false) }));

  return (
    <div className="flex flex-col gap-3">
      {/* Wrapping, and every control on it sized for a thumb: at 358px of card the four
          of them cannot sit on one line, and the one that would be squeezed is the
          search box, which is the only one a reader types into. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <FilterChip
          label={t('accounts.assets.colType')}
          choices={typeChoices}
          selected={filter.types}
          onChange={(types) => setFilter((it) => ({ ...it, types }))}
        />
        <FilterChip
          label={institutionLabel ?? t('accounts.assets.filterInstitution')}
          choices={institutionChoices}
          selected={filter.institutions}
          onChange={(institutions) => setFilter((it) => ({ ...it, institutions }))}
        />
        {/* The search takes the whole width of a phone rather than a share of it: beside
            two chips and a switch it came out a 44px circle with no room for a word, and
            "Grouper par type" was cut off the right edge of the bar. From `sm` up the
            four of them fit on one line and it goes back to sharing. */}
        <AssetSearch
          value={filter.search}
          onChange={(search) => setFilter((it) => ({ ...it, search }))}
        />
        {canGroup && (
          <span className="flex w-full items-center justify-end gap-2 sm:ml-auto sm:w-auto">
            <span id={headingId} className="text-xs text-ink-soft">
              {t('accounts.assets.groupByType')}
            </span>
            <Switch checked={grouped} onChange={setGroupPref} labelledBy={headingId} />
          </span>
        )}
      </div>

      <Card className="animate-rise overflow-hidden !p-0" ref={cardRef}>
        {shown.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">
            {rows.length === 0 ? emptyLabel : t(holds.noMatchKey)}
          </p>
        ) : narrow ? (
          <>
            <div className="border-b border-line px-5 py-2.5">
              <SortMenu
                options={sortOptions}
                value={sort.key}
                dir={sort.dir}
                onChange={(key) => setSort((it) => ({ ...it, key }))}
                onToggleDir={() =>
                  setSort((it) => ({ ...it, dir: it.dir === 'asc' ? 'desc' : 'asc' }))
                }
              />
            </div>
            <TotalRecord totals={totals} holds={holds} />
            <RecordList label={label}>
              {grouped
                ? groups.map((group) => (
                    <Fragment key={group.key}>
                      <GroupRecord
                        label={group.label}
                        totals={group.totals}
                        holds={holds}
                        open={!(folded[group.key] ?? false)}
                        onToggle={foldToggle(group.key)}
                      />
                      {!(folded[group.key] ?? false) &&
                        group.rows.map((row) => (
                          <AssetRecord
                            key={row.id}
                            row={row}
                            total={totals.value}
                            indented
                            note={valueNote?.(row)}
                            onOpen={onOpenRow}
                            onRepair={onRepairRow}
                          />
                        ))}
                    </Fragment>
                  ))
                : shown.map((row) => (
                    <AssetRecord
                      key={row.id}
                      row={row}
                      total={totals.value}
                      note={valueNote?.(row)}
                      onOpen={onOpenRow}
                      onRepair={onRepairRow}
                    />
                  ))}
            </RecordList>
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: `${minWidth}rem` }}>
              <caption className="sr-only">{label}</caption>
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  {/* No width asked for on any column, and that is deliberate: `w-full`
                      on this one reads as "give this column the whole table", and the
                      browser obliges by pushing the last money column past the right
                      edge of the card -- an amount half off screen inside a box that
                      scrolls, which is the exact defect this shape exists to prevent.
                      The automatic algorithm sizes each column on its own figures. */}
                  <ColumnHead
                    label={t('accounts.assets.colName')}
                    col="name"
                    sort={sort}
                    onSort={setSort}
                    className="pl-5 text-left"
                  />
                  {columns.type && (
                    <ColumnHead
                      label={t('accounts.assets.colType')}
                      col="type"
                      sort={sort}
                      onSort={setSort}
                      className="pl-3 text-left"
                    />
                  )}
                  <th className="py-2.5 pl-3 text-left font-medium">
                    {t('accounts.assets.colShare')}
                  </th>
                  <ColumnHead
                    label={t('accounts.assets.colValue')}
                    col="value"
                    sort={sort}
                    onSort={setSort}
                    className="pl-3 text-right"
                  />
                  {columns.gain && (
                    <ColumnHead
                      label={t('accounts.assets.colGain')}
                      col="gain"
                      sort={sort}
                      onSort={setSort}
                      className={clsx('pl-3 text-right', !columns.ytd && 'pr-5')}
                    />
                  )}
                  {columns.ytd && (
                    <ColumnHead
                      label={t('accounts.assets.colYtd')}
                      col="ytd"
                      sort={sort}
                      onSort={setSort}
                      className={clsx('pl-3 text-right', !columns.trend && 'pr-5')}
                    />
                  )}
                  {/* Not sortable, and it is the one column that could not be: a curve
                      is not a figure to order forty rows by, and the two columns beside
                      it -- the gain and the year -- are the numbers that curve is about. */}
                  {columns.trend && (
                    <th className="py-2.5 pr-5 pl-4 text-right font-medium">
                      {t('positions.colTrend')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                <TotalRow totals={totals} columns={columns} holds={holds} />
                {grouped
                  ? groups.map((group) => {
                      const open = !(folded[group.key] ?? false);
                      return (
                        <Fragment key={group.key}>
                          <GroupRow
                            label={group.label}
                            totals={group.totals}
                            share={progressRatio(group.totals.value, totals.value)}
                            color={group.rows[0]?.color ?? 'var(--brand)'}
                            columns={columns}
                            holds={holds}
                            open={open}
                            onToggle={foldToggle(group.key)}
                          />
                          {open &&
                            group.rows.map((row) => (
                              <AssetTableRow
                                key={row.id}
                                row={row}
                                total={totals.value}
                                columns={columns}
                                indented
                                note={valueNote?.(row)}
                                onOpen={onOpenRow}
                                onRepair={onRepairRow}
                              />
                            ))}
                        </Fragment>
                      );
                    })
                  : shown.map((row) => (
                      <AssetTableRow
                        key={row.id}
                        row={row}
                        total={totals.value}
                        columns={columns}
                        note={valueNote?.(row)}
                        onOpen={onOpenRow}
                        onRepair={onRepairRow}
                      />
                    ))}
              </tbody>
            </table>
          </div>
        )}
        {footer}
      </Card>
    </div>
  );
}

/** Which optional columns are drawn. */
interface Columns {
  type: boolean;
  gain: boolean;
  ytd: boolean;
  trend: boolean;
}

/**
 * The width each column asks for, in rem, and so the width under which this stops being a
 * table at all. A fixed minimum would be wrong at both ends: sized for six columns, a
 * category of passbooks drawing four would fall to the record list on a laptop it has
 * room on; sized for four, a category of investment accounts would keep a table whose
 * last column sits past the right edge of the card, which is the defect this whole shape
 * exists to prevent.
 */
const COLUMN_REM = { name: 11.5, type: 7.5, share: 6, value: 7, gain: 6.5, ytd: 6.5, trend: 7.5 };

/** A sortable column header. The share has none: it is the value column in another unit. */
function ColumnHead({
  label,
  col,
  sort,
  onSort,
  className,
}: {
  label: string;
  col: AssetSortKey;
  sort: AssetSort;
  onSort: (next: (prev: AssetSort) => AssetSort) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={clsx('py-2.5 font-medium', className)} aria-sort={ariaSort(sort, col)}>
      <button
        type="button"
        onClick={() =>
          onSort((prev) =>
            prev.key === col
              ? { key: col, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
              : { key: col, dir: 'desc' },
          )
        }
        // `uppercase` again on the button: a browser drops the row's text-transform on a
        // form control, and five headers in sentence case beside one in capitals is a
        // header row that reads as a mistake.
        className={clsx(
          'inline-flex items-center gap-1 uppercase hover:text-ink',
          // A header is 16px of capitals: the whole sort control is the words, and a
          // thumb has nothing else to aim at. The floor goes on the button rather than
          // on the cell, since the cell is not what takes the tap.
          'pointer-coarse:min-h-11 pointer-coarse:min-w-11',
          active && 'text-ink',
        )}
      >
        {label}
        {active && (
          <IconCaretUp
            width={12}
            height={12}
            aria-hidden
            className={clsx('transition-transform', sort.dir === 'desc' && 'rotate-180')}
          />
        )}
      </button>
    </th>
  );
}

function ariaSort(sort: AssetSort, col: AssetSortKey): 'ascending' | 'descending' | 'none' {
  if (sort.key !== col) return 'none';
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}

/**
 * The Total, above the rows rather than under them.
 *
 * At the top because it is the figure the tab is opened for, and because a list of forty
 * lines would otherwise put it below the fold on the screen that needs it most. It counts
 * the rows on screen, which is what makes it move when a filter does.
 */
function TotalRow({
  totals,
  columns,
  holds,
}: {
  totals: AssetTotals;
  columns: Columns;
  holds: ListedThing;
}) {
  const { t } = useTranslation('wealth');
  return (
    <tr className="border-b border-line bg-surface-2">
      <th scope="row" className="py-3 pl-5 text-left font-medium">
        {t('accounts.assets.total')}
        <CountBadge count={totals.count} holds={holds} />
      </th>
      {columns.type && <td />}
      <td />
      <td
        className={clsx(
          'py-3 pl-3 text-right tnum font-medium',
          !columns.gain && !columns.ytd && 'pr-5',
        )}
      >
        <Money>{formatEur(totals.value)}</Money>
      </td>
      {columns.gain && (
        <td className={clsx('py-3 pl-3 text-right', !columns.ytd && 'pr-5')}>
          <MoveCell abs={totals.gainAbs} pct={totals.gainPct} />
        </td>
      )}
      {columns.ytd && (
        <td className={clsx('py-3 pl-3 text-right', !columns.trend && 'pr-5')}>
          <MoveCell abs={totals.ytdAbs} pct={totals.ytdPct} />
        </td>
      )}
      {/* No curve over a set of lines: the total is a sum of values and the trends are
          each about one of them. An empty cell rather than no cell, so the row keeps
          the shape of the header above it. */}
      {columns.trend && <td className="pr-5" />}
    </tr>
  );
}

/** The same total, for the shape that has no columns to spread it across. */
function TotalRecord({ totals, holds }: { totals: AssetTotals; holds: ListedThing }) {
  const { t } = useTranslation('wealth');
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-surface-2 px-5 py-3">
      <p className="text-sm font-medium">
        {t('accounts.assets.total')}
        <CountBadge count={totals.count} holds={holds} />
      </p>
      <p className="flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1">
        <span className="tnum text-sm font-medium">
          <Money>{formatEur(totals.value)}</Money>
        </span>
        <MoveFact label={t('accounts.assets.colGain')} abs={totals.gainAbs} pct={totals.gainPct} />
        <MoveFact label={t('accounts.assets.colYtd')} abs={totals.ytdAbs} pct={totals.ytdPct} />
      </p>
    </div>
  );
}

/**
 * How many of them a total answers for, beside the word Total.
 *
 * Named by the caller and never by this file, which is the whole of the fix: the badge
 * used to say "actifs" whatever it was over, so a category of three comptes was totalled
 * as "3 actifs" and, worse, two dettes as "2 actifs" -- on the one screen whose own note
 * reads "Une dette n'est pas un actif".
 */
function CountBadge({ count, holds }: { count: number; holds: ListedThing }) {
  const { t } = useTranslation('wealth');
  return (
    <span className="ml-2 rounded-full bg-surface px-2 py-0.5 align-middle text-[11px] max-md:text-xs font-normal tnum text-ink-faint">
      {t(holds.countKey, { count })}
    </span>
  );
}

/**
 * One type of asset, heading the rows it folds away, carrying their totals.
 *
 * The whole header is the click target and it is a real `<button>`, so the fold is
 * reachable by keyboard and announced as expanded or collapsed. Folded, it still says
 * everything it said open: that is the point of a fold on a screen of money, and a group
 * that lost its figures when it closed would be a group nobody closes.
 */
function GroupRow({
  label,
  totals,
  share,
  color,
  columns,
  holds,
  open,
  onToggle,
}: {
  label: string;
  totals: AssetTotals;
  share: number | null;
  color: string;
  columns: Columns;
  holds: ListedThing;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    <tr className="border-b border-line">
      <th scope="rowgroup" colSpan={columns.type ? 2 : 1} className="p-0 text-left font-medium">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={t('accounts.assets.foldGroup', { label })}
          className="flex w-full items-center gap-2 py-3 pl-5 hover:bg-surface-2"
        >
          <IconCaretUp
            width={13}
            height={13}
            aria-hidden
            className={clsx('shrink-0 text-ink-faint transition-transform', !open && 'rotate-180')}
          />
          <span className="min-w-0 break-words">{label}</span>
          <CountBadge count={totals.count} holds={holds} />
        </button>
      </th>
      <td className="py-3 pl-3">
        <ShareCell ratio={share} color={color} />
      </td>
      <td
        className={clsx(
          'py-3 pl-3 text-right tnum font-medium',
          !columns.gain && !columns.ytd && 'pr-5',
        )}
      >
        <Money>{formatEur(totals.value)}</Money>
      </td>
      {columns.gain && (
        <td className={clsx('py-3 pl-3 text-right', !columns.ytd && 'pr-5')}>
          <MoveCell abs={totals.gainAbs} pct={totals.gainPct} />
        </td>
      )}
      {columns.ytd && (
        <td className={clsx('py-3 pl-3 text-right', !columns.trend && 'pr-5')}>
          <MoveCell abs={totals.ytdAbs} pct={totals.ytdPct} />
        </td>
      )}
      {columns.trend && <td className="pr-5" />}
    </tr>
  );
}

/**
 * The same group header, as one line of a list of records.
 *
 * It carries the two moves under the name rather than only the value, which the table
 * above does across its columns. Folded, a group whose figures had been left to the
 * columns it no longer has would say nothing at all about what it holds, and a fold that
 * costs the reader their figures is one they open again immediately.
 */
function GroupRecord({
  label,
  totals,
  holds,
  open,
  onToggle,
}: {
  label: string;
  totals: AssetTotals;
  holds: ListedThing;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    <li className="border-b border-line last:border-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={t('accounts.assets.foldGroup', { label })}
        className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-5 py-3 text-left hover:bg-surface-2"
      >
        <IconCaretUp
          width={13}
          height={13}
          aria-hidden
          className={clsx('shrink-0 text-ink-faint transition-transform', !open && 'rotate-180')}
        />
        <span className="min-w-0 flex-1 break-words text-sm font-medium">{label}</span>
        <CountBadge count={totals.count} holds={holds} />
        <span className="shrink-0 whitespace-nowrap tnum text-sm font-medium">
          <Money>{formatEur(totals.value)}</Money>
        </span>
        {(totals.gainAbs !== null || totals.ytdAbs !== null) && (
          <span className="flex w-full flex-wrap items-baseline justify-end gap-x-3 gap-y-0.5 text-xs text-ink-faint">
            <MoveFact
              label={t('accounts.assets.colGain')}
              abs={totals.gainAbs}
              pct={totals.gainPct}
            />
            <MoveFact label={t('accounts.assets.colYtd')} abs={totals.ytdAbs} pct={totals.ytdPct} />
          </span>
        )}
      </button>
    </li>
  );
}

/** One asset, as a row of the table. */
function AssetTableRow({
  row,
  total,
  columns,
  indented,
  note,
  onOpen,
  onRepair,
}: {
  row: AssetRow;
  total: string;
  columns: Columns;
  indented?: boolean;
  note?: ReactNode;
  onOpen?: (row: AssetRow) => void;
  onRepair?: (row: AssetRow) => void;
}) {
  const { t } = useTranslation('wealth');
  return (
    <tr
      className={clsx(
        'border-b border-line last:border-0 hover:bg-surface-2',
        row.archived && 'opacity-55',
      )}
    >
      <td className={clsx('py-3', indented ? 'pl-11' : 'pl-5')}>
        <AssetName row={row} onOpen={onOpen} onRepair={onRepair} />
      </td>
      {columns.type && (
        <td className="py-3 pl-3">
          <TypeChip label={row.typeLabel} />
        </td>
      )}
      <td className="py-3 pl-3">
        <ShareCell
          ratio={row.value === null ? null : progressRatio(row.value, total)}
          color={row.color}
        />
      </td>
      <td
        className={clsx(
          'py-3 pl-3 text-right tnum font-medium',
          row.value !== null && compareAmounts(row.value, '0') < 0 && 'text-negative',
        )}
      >
        {row.value === null ? (
          <span className="text-ink-faint">{t('accounts.assets.unvalued')}</span>
        ) : (
          <Money>{formatEur(row.value)}</Money>
        )}
        {note}
      </td>
      {columns.gain && (
        <td className={clsx('py-3 pl-3 text-right', !columns.ytd && 'pr-5')}>
          <MoveCell abs={row.gainAbs} pct={row.gainPct} />
        </td>
      )}
      {columns.ytd && (
        <td className={clsx('py-3 pl-3 text-right', !columns.trend && 'pr-5')}>
          <MoveCell abs={row.ytdAbs} pct={row.ytdPct} />
        </td>
      )}
      {columns.trend && (
        <td className="py-3 pr-5 pl-4">
          {row.spark && (
            <div className="ml-auto h-8 w-24">
              <Sparkline
                data={row.spark}
                up={row.gainAbs === null || compareAmounts(row.gainAbs, '0') >= 0}
                name={row.name}
              />
            </div>
          )}
        </td>
      )}
    </tr>
  );
}

/**
 * One asset, turned on its side for a box too narrow to be a table.
 *
 * The name and the value share the first line and nothing else does: they are what the
 * tab is opened for, and the rule this whole shape keeps is that the amount is readable
 * in full. Everything the columns said drops underneath in the order they had.
 */
function AssetRecord({
  row,
  total,
  indented,
  note,
  onOpen,
  onRepair,
}: {
  row: AssetRow;
  total: string;
  indented?: boolean;
  note?: ReactNode;
  onOpen?: (row: AssetRow) => void;
  onRepair?: (row: AssetRow) => void;
}) {
  const { t } = useTranslation('wealth');
  const ratio = row.value === null ? null : progressRatio(row.value, total);
  return (
    <RecordCard
      indented={indented}
      muted={row.archived}
      title={<AssetName row={row} onOpen={onOpen} onRepair={onRepair} />}
      amount={
        <RecordFact
          label={t('accounts.assets.colValue')}
          className={clsx(
            'tnum text-sm font-medium',
            row.value !== null && compareAmounts(row.value, '0') < 0 && 'text-negative',
          )}
        >
          {row.value === null ? (
            <span className="text-ink-faint">{t('accounts.assets.unvalued')}</span>
          ) : (
            <Money>{formatEur(row.value)}</Money>
          )}
          {note}
        </RecordFact>
      }
      meta={
        <>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <TypeChip label={row.typeLabel} />
            {ratio !== null && ratio > 0 && (
              <RecordFact
                label={t('accounts.assets.colShare')}
                className="flex items-center gap-1.5"
              >
                <CategoryRing pct={ratio * 100} color={row.color} size={14} bare />
                <span className="tnum">{sharePercent(ratio)}</span>
              </RecordFact>
            )}
          </span>
          <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <MoveFact label={t('accounts.assets.colGain')} abs={row.gainAbs} pct={row.gainPct} />
            <MoveFact label={t('accounts.assets.colYtd')} abs={row.ytdAbs} pct={row.ytdPct} />
          </span>
        </>
      }
    >
      {/* The trend, at the full width of the record rather than in a 96px column: ten
          columns do not fit on a phone, and the curve is the one of them a reader can
          still read when it is the only thing on its line. */}
      {row.spark && (
        <div className="mt-1.5 h-7 w-full">
          <Sparkline
            data={row.spark}
            up={row.gainAbs === null || compareAmounts(row.gainAbs, '0') >= 0}
            name={row.name}
          />
        </div>
      )}
    </RecordCard>
  );
}

/**
 * The badge a closed account carries wherever it is listed.
 *
 * A component and not a span written at each call site: it is the one sentence telling
 * a reader an account is closed, and `languageSwitch.test.tsx` holds it to reading in
 * the reader's language, which it did not for as long as it was hard-coded French.
 */
export function ArchivedBadge() {
  const { t } = useTranslation('wealth');
  return (
    <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 align-middle text-[10px] uppercase tracking-wide text-ink-faint">
      {t('accounts.archivedBadge')}
    </span>
  );
}

/**
 * What the asset is called, the way into it, and the way to correct it.
 *
 * Two controls side by side when a row carries both, and each is named after the row rather
 * than after its gesture: forty holdings would otherwise announce forty buttons called
 * "Corriger" with nothing to tell them apart. The pencil is the glyph every other list of
 * this app gives a correction, through `RowIconButton`, so a reader who has learnt it once
 * meets it again here.
 */
function AssetName({
  row,
  onOpen,
  onRepair,
}: {
  row: AssetRow;
  onOpen?: (row: AssetRow) => void;
  onRepair?: (row: AssetRow) => void;
}) {
  const { t } = useTranslation('wealth');
  const body = (
    <>
      <span className="font-medium break-words">{row.name}</span>
      {row.archived && <ArchivedBadge />}
      {row.subtitle && <span className="block text-xs text-ink-faint">{row.subtitle}</span>}
    </>
  );
  // 44px tall under a coarse pointer, which is what a thumb is given everywhere else on
  // this screen. `flex-col` and not padding: the padding would move the name away from
  // the amount it shares a line with in the record shape. The three layout utilities are
  // what centres the name in that taller box, so they ride with the floor, not beside it.
  const reach =
    'block min-w-0 rounded-[var(--radius-sm)] text-left text-sm hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:flex-col pointer-coarse:justify-center';

  // An account is a place and is led to; a held line is a thing to act on and is opened
  // where it is read. Same box either way, so a reader learns one target.
  const name = row.to ? (
    <Link to={row.to} aria-label={row.toLabel ?? undefined} className={reach}>
      {body}
    </Link>
  ) : onOpen ? (
    <button
      type="button"
      onClick={() => onOpen(row)}
      aria-label={row.toLabel ?? undefined}
      className={reach}
    >
      {body}
    </button>
  ) : (
    <span className="block min-w-0 text-sm">{body}</span>
  );

  // A closed account is read and not written, so its rows keep the name and lose the pencil.
  if (!onRepair || row.archived) return name;
  return (
    // `items-start`, so the pencil sits on the first line of a name that wrapped onto three
    // rather than in the middle of the block. `min-w-0` on the name, or a long name would
    // push the pencil out of the cell instead of wrapping inside it.
    <span className="flex items-start gap-1">
      <span className="min-w-0 flex-1">{name}</span>
      <RowIconButton
        label={t('accounts.assets.repairOf', { name: row.name })}
        title={t('accounts.assets.repair')}
        onClick={() => onRepair(row)}
      >
        <IconEdit width={16} height={16} />
      </RowIconButton>
    </span>
  );
}

/** The kind of asset, as the chip the reference draws it as. */
function TypeChip({ label }: { label: string }) {
  return (
    <span className="inline-block rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-soft">
      {label}
    </span>
  );
}

/**
 * The share, as a length and as a figure: the ring alone cannot be read under a percent,
 * and the figure alone cannot be compared down a column at a glance.
 *
 * Nothing at all where the share would be zero or less. A debt is not a share of the
 * assets, and an empty ring beside "0 %" would claim it was one worth nothing.
 */
function ShareCell({ ratio, color }: { ratio: number | null; color: string }) {
  if (ratio === null || ratio <= 0) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-ink-soft">
      <CategoryRing pct={ratio * 100} color={color} size={16} bare />
      <span className="tnum">{sharePercent(ratio)}</span>
    </span>
  );
}

/**
 * A move: what it is worth in euros, and the coloured pill saying what that is as a rate.
 *
 * Silent on both when there is nothing to say, rather than a dash: a passbook has not
 * gained zero, nobody knows what it gained, and an empty cell is the only honest way to
 * write that in a column. The pill appears without the euros never, and the euros appear
 * without the pill often -- that is an account whose deposits are not on file, whose
 * variation is true and whose return cannot be stated.
 */
function MoveCell({
  abs,
  pct,
  inline,
}: {
  abs: string | null;
  pct: number | null;
  inline?: boolean;
}) {
  if (abs === null) return null;
  const up = compareAmounts(abs, '0') >= 0;
  return (
    <span
      className={clsx('leading-tight', inline ? 'inline-flex items-baseline gap-1.5' : 'block')}
    >
      <span className={clsx('tnum text-sm', up ? 'text-positive' : 'text-negative')}>
        {up ? '+' : ''}
        <Money>{formatEur(abs)}</Money>
      </span>
      {pct !== null && (
        <span
          className={clsx(
            // Neutral ground, coloured words: a pill washed in ten percent of the very
            // colour its figure is written in reads at 3.87:1 on thirteen of the twenty-four
            // palettes, and no share saves it -- an accent sits at its own floor against
            // `--surface-2`, so even three percent of itself already eats the margin.
            'tnum rounded-full bg-surface-2 px-1.5 py-0.5 text-[11px] max-md:text-xs font-medium',
            inline ? 'inline-block' : 'mt-0.5 inline-block',
            up ? 'text-positive' : 'text-negative',
          )}
        >
          {formatPct(pct, 2)}
        </span>
      )}
    </span>
  );
}

/**
 * The same move on a record, under the name of the column it came from.
 *
 * The name is written out here rather than left to a screen reader, which is what the
 * other record lists of this app do. It is the one place that rule does not hold: a
 * record here carries two moves of the same shape, an amount and a coloured pill, one of
 * them a gain since purchase and the other a variation since January. Told apart by
 * position alone they are two green figures a reader has to guess between, and the guess
 * is between "my PEA is up 34 %" and "my PEA is up 3 % this year".
 *
 * Absent entirely when there is nothing to say, so a card does not name a column and
 * then fall silent under it.
 */
function MoveFact({ label, abs, pct }: { label: string; abs: string | null; pct: number | null }) {
  if (abs === null) return null;
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-ink-faint">{label}</span>
      <MoveCell abs={abs} pct={pct} inline />
    </span>
  );
}

/**
 * A share, in whole percent, except where whole percent would call it nothing. The same
 * rule and the same reason as the category cards: a 0.27 % asset drawn beside a ring that
 * is visibly not empty must not be labelled 0 %.
 */
function sharePercent(ratio: number): string {
  const pct = ratio * 100;
  return formatPercent(pct, pct < 1 ? 1 : 0);
}

/** The choices a filter offers, each with how many rows carry it. */
function countedChoices(
  rows: AssetRow[],
  of: (row: AssetRow) => { key: string; label: string } | null,
) {
  return choicesOf(rows, of).map((choice) => ({
    ...choice,
    count: rows.filter((row) => of(row)?.key === choice.key).length,
  }));
}

/** The label a type key is written with, read off the rows that carry it. */
function labelOfType(rows: AssetRow[], key: string): string {
  return rows.find((it) => it.typeKey === key)?.typeLabel ?? key;
}
