import { compareAmounts, subtractAmounts, sumAmounts } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import type { PositionRow } from '../../lib/positions';
import { ASSET_CLASS_COLOR, accountTypeLabel } from '../../lib/assetClasses';
import { accountTabPath, accountTabs } from '../../lib/wealthScreen';
import type { AccountVariation } from './performance';

/**
 * One thing the first tab lists, at either of its two levels: the accounts filed under a
 * category, or the securities held inside an account. Two readings of one question, so one
 * row shape and one table rather than two that drift apart.
 *
 * Every amount is a decimal string, never a number: rounding a euro figure through a float
 * to sort it is how a total stops matching its own rows.
 */
export interface AssetRow {
  id: string;
  name: string;
  /** Under the name: where an account is held, or what a line is called on the market. */
  subtitle: string | null;
  /** What the tile in front of a held line or a cash pocket is drawn from. Absent on an account. */
  mark?: { kind: string; ticker: string | null; contract?: string | null };
  /** The chip, and the key the grouping folds on. */
  typeKey: string;
  typeLabel: string;
  /**
   * The hue the share ring is drawn in, the same code the donuts and the category cards
   * read by.
   */
  color: string;
  /** What the Institution filter offers. Null on a held line, which is held nowhere else. */
  institution: string | null;
  /**
   * What it is worth, to the cent. Null when nothing values it at all, which is a line
   * whose security nobody quotes: that is not a zero, and a table must not add it as one.
   */
  value: string | null;
  /** What it has gained since it was bought, when what it cost is on file. */
  gainAbs: string | null;
  gainPct: number | null;
  /** What that gain is a gain on: the cost of what is held. The denominator of the ratio. */
  gainBase: string | null;
  /** What its value has done since January. */
  ytdAbs: string | null;
  /**
   * The ratio of that move, and null when it must not be shown: an account whose deposits
   * and withdrawals are not on file has a true euro variation and no return at all.
   */
  ytdPct: number | null;
  /**
   * The capital that ratio divided by, from `computeWindowChange`. Null exactly when
   * `ytdPct` is, and for the same reason: what may not be shown may not be totalled.
   */
  ytdBase: string | null;
  /**
   * What the value of this row has done, as the points of a trend line, oldest first. Null
   * where nothing draws one: the stored history breaks a day down by category and by
   * nothing finer.
   */
  spark: number[] | null;
  /** Where the row leads, when it leads anywhere. Null on a row that opens something. */
  to: string | null;
  /**
   * What pressing the name does, said after it for a reader who hears it. Null when the
   * name leads to the thing it names and so says it already.
   */
  toLabel: string | null;
  /** Still listed and no longer current: drawn faded, and counted in every total. */
  archived: boolean;
  /**
   * Whether this row is one of the things the list is named for. Absent means yes; the
   * cash pocket of an envelope is the exception, added to the total like any other row but
   * not counted by the badge that says how many lines there are.
   */
  counted?: boolean;
}

/** One type of asset, folded or unfolded, and what its rows add up to. */
export interface AssetGroup {
  key: string;
  label: string;
  rows: AssetRow[];
  totals: AssetTotals;
}

/** What a set of rows adds up to, in the three money columns. */
export interface AssetTotals {
  count: number;
  value: string;
  /**
   * The sum over the rows that answer it, and null when none of them does. Zero would
   * read as "these assets gained nothing", which is the opposite of "nobody knows".
   */
  gainAbs: string | null;
  ytdAbs: string | null;
  /**
   * The ratio of that sum over what it started from, over the rows that carry both halves
   * only: otherwise it would be a return on capital the reader cannot see.
   */
  gainPct: number | null;
  ytdPct: number | null;
}

/** What the reader has narrowed the list down to. */
export interface AssetFilter {
  types: string[];
  institutions: string[];
  search: string;
}

/** The columns of this table a reader can order it by. */
type AssetSortKey = 'name' | 'type' | 'value' | 'gain' | 'ytd';

export interface AssetSort {
  key: AssetSortKey;
  dir: 'asc' | 'desc';
}

/**
 * The rows the filter leaves, in the order the sort asks for. The search reads the three
 * things written on a row, the name, the subtitle and the type, because a reader is
 * looking for what the row says, not for a column they have to pick first.
 */
export function selectAssets(rows: AssetRow[], filter: AssetFilter, sort: AssetSort): AssetRow[] {
  const needle = fold(filter.search.trim());
  const kept = rows.filter((row) => {
    if (filter.types.length > 0 && !filter.types.includes(row.typeKey)) return false;
    if (filter.institutions.length > 0 && !filter.institutions.includes(row.institution ?? ''))
      return false;
    if (needle === '') return true;
    return [row.name, row.subtitle, row.typeLabel].some((it) => it && fold(it).includes(needle));
  });
  return sortAssets(kept, sort);
}

/**
 * The rows in one order, unanswered last whichever direction the reader asked for: a line
 * nobody can value is not the smallest line.
 */
function sortAssets(rows: AssetRow[], sort: AssetSort): AssetRow[] {
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort.key === 'name') return a.name.localeCompare(b.name) * dir;
    if (sort.key === 'type')
      return (a.typeLabel.localeCompare(b.typeLabel) || a.name.localeCompare(b.name)) * dir;
    const [x, y] = sort.key === 'value' ? [a.value, b.value] : sort.key === 'gain' ? [a.gainAbs, b.gainAbs] : [a.ytdAbs, b.ytdAbs]; // prettier-ignore
    if (x === null && y === null) return a.name.localeCompare(b.name);
    if (x === null) return 1;
    if (y === null) return -1;
    return compareAmounts(x, y) * dir || a.name.localeCompare(b.name);
  });
}

/**
 * What a set of rows adds up to. The two variations sum only the rows that carry them and
 * come back null when none does, because a group of passbooks has no gain rather than a
 * gain of zero, and the percentages divide by what those same rows started from.
 */
export function totalsOf(rows: AssetRow[]): AssetTotals {
  const summed = (of: (row: AssetRow) => string | null) =>
    rows.some((it) => of(it) !== null)
      ? sumAmounts(rows.filter((it) => of(it) !== null).map((it) => of(it)!))
      : null;

  return {
    count: rows.filter((it) => it.counted !== false).length,
    value: sumAmounts(rows.filter((it) => it.value !== null).map((it) => it.value!)),
    gainAbs: summed((it) => it.gainAbs),
    ytdAbs: summed((it) => it.ytdAbs),
    gainPct: ratioOver(rows, (it) => it.gainPct !== null && [it.gainAbs, it.gainBase]),
    ytdPct: ratioOver(rows, (it) => it.ytdPct !== null && [it.ytdAbs, it.ytdBase]),
  };
}

/**
 * The ratio of a set of moves: the sum of the gains over the sum of the invested capital,
 * which is the one way two returns add up. Averaging the percentages would give a
 * hundred-euro line the same say as a hundred-thousand-euro one.
 *
 * Only the rows that answer are in it, numerator and denominator together, so the figure
 * is a return on capital the reader can see.
 */
function ratioOver(
  rows: AssetRow[],
  parts: (row: AssetRow) => false | [string | null, string | null],
): number | null {
  let gain = 0;
  let base = 0;
  for (const row of rows) {
    const pair = parts(row);
    if (!pair || pair[0] === null || pair[1] === null) continue;
    gain += Number(pair[0]);
    base += Math.abs(Number(pair[1]));
  }
  if (base === 0) return null;
  return (gain / base) * 100;
}

/**
 * The rows folded by type, heaviest group first, each group holding its own totals: what a
 * reader asks of a grouping is what their money is made of. Inside a group the rows keep
 * the order the sort put them in.
 */
export function groupAssets(rows: AssetRow[], labelOf: (key: string) => string): AssetGroup[] {
  const byType = new Map<string, AssetRow[]>();
  for (const row of rows) {
    const held = byType.get(row.typeKey);
    if (held) held.push(row);
    else byType.set(row.typeKey, [row]);
  }
  return [...byType.entries()]
    .map<AssetGroup>(([key, held]) => ({
      key,
      label: labelOf(key),
      rows: held,
      totals: totalsOf(held),
    }))
    .sort((a, b) => compareAmounts(b.totals.value, a.totals.value));
}

/** The distinct values of one column, in the order they read best: alphabetical. */
export function choicesOf(
  rows: AssetRow[],
  of: (row: AssetRow) => { key: string; label: string } | null,
): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    const choice = of(row);
    if (choice) seen.set(choice.key, choice.label);
  }
  return [...seen.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The accounts of one category, as the rows of its Comptes tab.
 *
 * The type and not the category: every account here is already in one category, so
 * grouping by it would be one group holding everything.
 *
 * The variation comes back empty for an account the route has not answered for yet, so the
 * column is absent while the request is in flight rather than filled with zeros.
 */
export function accountsAsAssets(
  accounts: AccountRow[],
  categoryKey: string,
  variations: Map<string, AccountVariation>,
): AssetRow[] {
  return accounts.map((account) => {
    const moved = variations.get(account.id);
    // The ratio only where the account records what its owner paid in, the same condition
    // the Performance tab shows its own percentage under.
    const withRatio = moved?.flowsKnown === true && moved.change !== null;
    return {
      id: account.id,
      name: account.name,
      subtitle: account.institution,
      typeKey: account.type,
      typeLabel: accountTypeLabel(account.type),
      color: ASSET_CLASS_COLOR[account.assetClass],
      institution: account.institution,
      value: account.valueEur,
      gainAbs: account.gainAbs,
      gainPct: account.gainPct,
      gainBase: costOf(account.valueEur, account.gainAbs),
      ytdAbs: moved?.change?.abs ?? null,
      ytdPct: withRatio ? moved.change!.pct : null,
      ytdBase: withRatio ? moved.change!.invested : null,
      // No curve: `historyValuer` stores a day broken down by category, so an account has
      // no series of its own to draw and inventing one would be a second valuation rule.
      spark: null,
      to: accountTabPath(categoryKey, account.id, accountTabs(account)[0]!.slug),
      toLabel: null,
      archived: account.archived,
    };
  });
}

/**
 * The securities held, as the rows of an account's Lignes tab and of the overview listing
 * every one of them at once.
 *
 * The Var. YTD column is absent rather than empty: the stored history breaks a day down by
 * category and by nothing finer, so there is no per-line curve to measure a year against.
 * `spark` is what the line itself has been worth, from the `positions` route, and the gain
 * is what the units are worth against what they cost.
 *
 * A line leads nowhere and is opened instead: `to` is null and the name of the row is the
 * control that opens the line's own panel. An account is a place; a line is a thing to act
 * on, and everything done to it opens where the line is listed.
 *
 * `color` is a function and not one hue: an account's lines all take its colour, and the
 * overview's each take the colour of the category their account is filed under.
 */
export function linesAsAssets(
  lines: PositionRow[],
  color: (line: PositionRow) => string,
  labelOfKind: (kind: string) => string,
  say: {
    heldQuantity: (qty: string) => string;
    openLine: string;
    /**
     * True on the overview, where the name of the account holding a line is what tells two
     * rows of the same security apart. False on an account's own tab, where it would be
     * one word repeated down the list.
     */
    withAccount?: boolean;
  },
  archivedAccounts?: ReadonlySet<string>,
): AssetRow[] {
  return lines.map((line) => ({
    id: line.id,
    name: line.name,
    // The quantity is not a column of its own, because it is not a figure the list is
    // compared by, and not dropped either: it is what tells two lines of the same security
    // apart.
    subtitle: [
      line.ticker,
      say.withAccount ? line.accountName : null,
      say.heldQuantity(line.quantity),
    ]
      .filter(Boolean)
      .join(' · '),
    mark: { kind: line.kind, ticker: line.ticker, contract: line.contract },
    typeKey: line.kind,
    typeLabel: labelOfKind(line.kind),
    color: color(line),
    // On an account's own tab there is nothing for the filter to tell apart; on the
    // overview the account is what a reader narrows by.
    institution: say.withAccount ? line.accountName : null,
    value: line.value,
    gainAbs: line.gainAbs,
    gainPct: line.gainPct,
    gainBase: costOf(line.value, line.gainAbs),
    ytdAbs: null,
    ytdPct: null,
    ytdBase: null,
    // The curve is drawn, not added up, so its points become the numbers the chart plots.
    spark: line.spark.length >= 2 ? line.spark.map(Number) : null,
    to: null,
    // Rows named after their own securities announce nothing to a reader who hears them;
    // this says what pressing one does.
    toLabel: say.openLine,
    archived: archivedAccounts?.has(line.accountId) ?? false,
  }));
}

/**
 * What the held things cost, from what they are worth and what they gained.
 *
 * The subtraction and not the `costBasis` column beside it, which carries the cost a
 * reader typed on the account itself and is empty on every account whose cost comes from
 * the lots of its lines. A gain is `value - cost` by construction in the valuation, so
 * this is exact wherever the gain is.
 *
 * It exists to be a denominator: a column of gains totals as the sum of the gains over the
 * sum of this.
 */
function costOf(value: string | null, gain: string | null): string | null {
  if (value === null || gain === null) return null;
  return subtractAmounts(value, gain);
}

/** Accents and case folded, so a search box does not ask the reader to type them. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
