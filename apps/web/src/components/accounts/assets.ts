import { compareAmounts, subtractAmounts, sumAmounts } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import type { PositionRow } from '../../lib/positions';
import { ASSET_CLASS_COLOR, accountTypeLabel } from '../../lib/assetClasses';
import { accountTabPath, accountTabs } from './categories';
import type { AccountVariation } from './performance';

/**
 * One thing the first tab lists, at either of its two levels.
 *
 * A category lists the accounts filed under it; an account lists the securities held
 * inside it. Those are two readings of one question -- what is this pot made of, and what
 * has each part of it done -- so they are one row shape and one table rather than two that
 * would drift apart the first time a column was corrected on one of them.
 *
 * Every amount is a decimal string, never a number: rounding a euro figure through a float
 * to sort it is how a total stops matching its own rows.
 */
export interface AssetRow {
  id: string;
  name: string;
  /** Under the name: where an account is held, or what a line is called on the market. */
  subtitle: string | null;
  /** The chip, and the key the grouping folds on. */
  typeKey: string;
  typeLabel: string;
  /**
   * The hue the share ring is drawn in: the asset class colour of an account, the kind
   * colour of a held line. The same code the donuts and the category cards read by, so a
   * reader who has learnt that crypto is that colour meets it again here.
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
   * and withdrawals are not on file has a true euro variation and no return at all. Same
   * rule as the Performance tab, which withholds the percentage on the same flag.
   */
  ytdPct: number | null;
  /**
   * The capital that ratio divided by, from `computeWindowChange`. Null exactly when
   * `ytdPct` is, and for the same reason: what may not be shown may not be totalled.
   */
  ytdBase: string | null;
  /**
   * What the value of this row has done, as the points of a trend line, oldest first.
   * Null where nothing draws one: an account has no per-line curve of its own, since the
   * stored history breaks a day down by category and by nothing finer.
   */
  spark: number[] | null;
  /** Where the row leads, when it leads anywhere. Null on a row that opens something. */
  to: string | null;
  /**
   * What the control on the name is called for a reader who hears it. Null leaves the
   * name itself as the name, which is right when it leads to the thing it names; a
   * control that does something else has to say so, and "Ouvrir la ligne X" is that
   * sentence.
   */
  toLabel: string | null;
  /** Still listed and no longer current: drawn faded, and counted in every total. */
  archived: boolean;
  /**
   * Whether this row is one of the things the list is named for. Absent means yes, which
   * is every row but one: the cash pocket of an envelope is a row of the table on an
   * account's own tab, and it is not a line. Its
   * value is added like any other — the total under the table is what the account is
   * worth — but the badge beside that total counts lines, and there is one.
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
   * The ratio of that sum over what it started from. Only over the rows that carry both
   * halves: a total percentage computed over rows that withheld theirs would be a return
   * on capital the reader cannot see.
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
export type AssetSortKey = 'name' | 'type' | 'value' | 'gain' | 'ytd';

export interface AssetSort {
  key: AssetSortKey;
  dir: 'asc' | 'desc';
}

/**
 * The rows the filter leaves, in the order the sort asks for.
 *
 * The search reads the name, the subtitle and the type, because those are the three things
 * written on a row: a reader typing "boursobank" is looking for what the row says, not for
 * a column they have to pick first. Accents and case are folded, so "epargne" finds
 * "Épargne".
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
 * The rows in one order.
 *
 * Unanswered last, whichever direction the reader asked for, and that is deliberate rather
 * than an oversight of the comparator: a line nobody can value is not the smallest line,
 * and letting it sort as one would put it at the top of an ascending list as if it were.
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
 * What a set of rows adds up to.
 *
 * The value sums every row that has one. The two variations sum only the rows that carry
 * them, and come back null when none does, because a group of passbooks has no gain rather
 * than a gain of zero. The percentages divide by what those same rows started from, so the
 * denominator never includes an account whose figure was withheld.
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
 * The ratio of a set of moves: what they add up to, over the capital they were made on.
 *
 * The sum of the gains over the sum of the invested capital, which is the one way two
 * returns add up. Averaging the percentages would give a hundred-euro line the same say as
 * a hundred-thousand-euro one, and it is the reason `computeWindowChange` hands its
 * denominator back rather than keeping it.
 *
 * Only the rows that answer are in it, numerator and denominator together: a row whose
 * percentage is withheld is out of both, so the figure is a real return on the capital it
 * names rather than a gain divided by capital it was never made on.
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
 * The rows folded by type, heaviest group first, each group holding its own totals.
 *
 * The order is by what the group is worth and not by its name, for the same reason the
 * categories of the screen above are: what a reader asks of a grouping is what their money
 * is made of. Inside a group the rows keep the order the sort put them in.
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
 * The type is the account type and not its category: every account here is already in one
 * category, so grouping by the category would be one group holding everything. What tells
 * a PEA from an assurance vie inside "Comptes d'investissement" is the type, and that is
 * what the grouping folds on.
 *
 * The variation is looked up by id and comes back empty for an account the route has not
 * answered for yet, so the column simply is not there while the request is in flight
 * rather than filling with zeros that would then move.
 */
export function accountsAsAssets(
  accounts: AccountRow[],
  categoryKey: string,
  variations: Map<string, AccountVariation>,
): AssetRow[] {
  return accounts.map((account) => {
    const moved = variations.get(account.id);
    // The ratio only where the account records what its owner paid in, which is the same
    // condition the Performance tab shows its own percentage under. Without it the euro
    // figure is the move of a value and there is no return to state.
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
 * The securities held, as the rows of the Lignes tab of the account holding them and of
 * the overview listing every one of them at once.
 *
 * The same four columns a category draws, minus the one nothing can fill and plus the one
 * only a line can: the stored history breaks a day down by category and by nothing finer,
 * so there is no per-line curve to measure a year against and the Var. YTD column is
 * absent here rather than empty, while `spark` -- what the line itself has been worth,
 * from the `positions` route -- is the trend the table draws at the end of the row. The
 * gain is neither of those and never was: it is what the units are worth against what they
 * cost, the same column the accounts table has always drawn, and it is answered by the
 * same `positions` route the whole app values lines from.
 *
 * A line leads nowhere and is opened instead: `to` is null and the name of the row is the
 * control that opens the line's own panel, over `toLabel`. A category leads to its accounts
 * because an account is a place; a line is not a place, it is a thing to act on, and
 * everything done to it -- its typed figures, its dated orders, its curve -- opens where
 * the line is listed.
 *
 * `color` is a function and not one hue: an account's lines are all held in the same
 * envelope and take its colour, and the overview's are held in several, so each takes the
 * colour of the category its account is filed under.
 */
export function linesAsAssets(
  lines: PositionRow[],
  color: (line: PositionRow) => string,
  labelOfKind: (kind: string) => string,
  say: {
    heldQuantity: (qty: number) => string;
    openLine: (name: string) => string;
    /**
     * True on the overview, where the lines come from several accounts and the name of
     * the one holding a line is what tells two rows of the same security apart. False on
     * an account's own tab, where every row is held in the same place and printing it
     * would be one word repeated down the list.
     */
    withAccount?: boolean;
  },
  archivedAccounts?: ReadonlySet<string>,
): AssetRow[] {
  return lines.map((line) => ({
    id: line.id,
    name: line.name,
    // The ticker and how many units are held, on one line under the name. The quantity
    // is not a column of its own because it is not a figure the list is compared by, and
    // it is not dropped either: it is what tells two lines of the same security apart,
    // and a table of holdings that never says how much is held answers half its name.
    subtitle: [
      line.ticker,
      say.withAccount ? line.accountName : null,
      say.heldQuantity(line.quantity),
    ]
      .filter(Boolean)
      .join(' · '),
    typeKey: line.kind,
    typeLabel: labelOfKind(line.kind),
    color: color(line),
    // A held line is held in one account and nowhere else. On an account's own tab there
    // is nothing for the filter to tell apart and the tab hides it; on the overview the
    // account is what a reader narrows by, so it is what the filter is given.
    institution: say.withAccount ? line.accountName : null,
    value: cents(line.value),
    gainAbs: cents(line.gainAbs),
    gainPct: line.gainPct,
    gainBase: costOf(cents(line.value), cents(line.gainAbs)),
    ytdAbs: null,
    ytdPct: null,
    ytdBase: null,
    spark: line.spark.length >= 2 ? line.spark : null,
    to: null,
    // What the control on the name is called. Five rows named after their own securities
    // are five identical announcements to a reader who hears them; this says what
    // pressing one does.
    toLabel: say.openLine(line.name),
    archived: archivedAccounts?.has(line.accountId) ?? false,
  }));
}

/**
 * What the held things cost, from what they are worth and what they gained.
 *
 * The subtraction and not the `costBasis` column beside it: that column carries the cost
 * a reader typed on the account itself, and it is empty on every account whose cost comes
 * from the lots of the lines inside it -- which is every account that has a gain at all.
 * A gain is `value - cost` by construction in the valuation, at both levels, so this is
 * that same equation read the other way and it is exact wherever the gain is.
 *
 * It exists to be a denominator: a column of gains totals as the sum of the gains over
 * the sum of this, and a total that divided by nothing would be an average of percentages.
 */
function costOf(value: string | null, gain: string | null): string | null {
  if (value === null || gain === null) return null;
  return subtractAmounts(value, gain);
}

/**
 * A figure the positions route already rounded to the cent, as the decimal string the
 * rest of this module adds up. It arrives a number from that route and is not turned into
 * one here: the two are not the same direction, and the one this repository forbids is
 * the other one.
 */
function cents(value: number | null): string | null {
  return value === null ? null : value.toFixed(2);
}

/** Accents and case folded, so a search box does not ask the reader to type them. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
