import { compareAmounts, subtractAmounts, sumAmounts } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import type { PositionRow } from '../../lib/positions';
import { ASSET_CLASS_COLOR, accountTypeLabel } from '../../lib/assetClasses';
import { accountTabPath, accountTabs } from '../../lib/wealthScreen';
import type { AccountVariation } from './performance';

/** A row of the first tab: an account of a category, or a line held in an account. */
export interface AssetRow {
  id: string;
  name: string;
  subtitle: string | null;
  /** What the tile of a held line or cash pocket is drawn from; absent on an account. */
  mark?: { kind: string; ticker: string | null; contract?: string | null };
  /** The chip, and the key the grouping folds on. */
  typeKey: string;
  typeLabel: string;
  color: string;
  /** What the Institution filter offers. */
  institution: string | null;
  /** Null when nothing values it, which is not a zero and must not be summed as one. */
  value: string | null;
  gainAbs: string | null;
  gainPct: number | null;
  /** The cost the gain is a gain on: the ratio's denominator. */
  gainBase: string | null;
  ytdAbs: string | null;
  /** Null when the flows are not on file: a true euro variation, but no return. */
  ytdPct: number | null;
  /** Null exactly when `ytdPct` is. */
  ytdBase: string | null;
  /** Trend points, oldest first; null where no per-row history exists. */
  spark: number[] | null;
  /** Null on a row that opens a panel rather than leading somewhere. */
  to: string | null;
  /** What pressing the name does, for a row whose name does not say it. */
  toLabel: string | null;
  /** Drawn faded, and counted in every total. */
  archived: boolean;
  /** False for an envelope's cash pocket: in the total, not in the count. */
  counted?: boolean;
}

export interface AssetGroup {
  key: string;
  label: string;
  rows: AssetRow[];
  totals: AssetTotals;
}

export interface AssetTotals {
  count: number;
  value: string;
  /** Null when no row answers: zero would claim a gain of nothing. */
  gainAbs: string | null;
  ytdAbs: string | null;
  gainPct: number | null;
  ytdPct: number | null;
}

export interface AssetFilter {
  types: string[];
  institutions: string[];
  search: string;
}

type AssetSortKey = 'name' | 'type' | 'value' | 'gain' | 'ytd';

export interface AssetSort {
  key: AssetSortKey;
  dir: 'asc' | 'desc';
}

/** Filtered and sorted; the search reads the name, the subtitle and the type. */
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

/** Unvalued rows last in either direction: they are not the smallest. */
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
    // No total ratio unless every row in the total amount carries one: otherwise the
    // euros sum all the rows and the percentage only some, and the two disagree in sign.
    gainPct: rows.every((it) => it.gainAbs === null || it.gainPct !== null)
      ? ratioOver(rows, (it) => it.gainPct !== null && [it.gainAbs, it.gainBase])
      : null,
    ytdPct: rows.every((it) => it.ytdAbs === null || it.ytdPct !== null)
      ? ratioOver(rows, (it) => it.ytdPct !== null && [it.ytdAbs, it.ytdBase])
      : null,
  };
}

/** Sum of gains over sum of capital, on the rows carrying both: never an average of percentages. */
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

/** Rows folded by type, heaviest group first; rows keep their sorted order. */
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

/** The distinct values of one column, alphabetical. */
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

/** A category's accounts as rows, keyed by type since they share the category. */
export function accountsAsAssets(
  accounts: AccountRow[],
  categoryKey: string,
  variations: Map<string, AccountVariation>,
): AssetRow[] {
  return accounts.map((account) => {
    const moved = variations.get(account.id);
    // The ratio only where the flows are on file, as on the Performance tab.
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
      gainBase: costOf(subtractAmounts(account.valueEur, account.cashEur ?? '0'), account.gainAbs),
      ytdAbs: moved?.change?.abs ?? null,
      ytdPct: withRatio ? moved.change!.pct : null,
      ytdBase: withRatio ? moved.change!.invested : null,
      // History is stored per category only; see `historyValuer`.
      spark: null,
      to: accountTabPath(categoryKey, account.id, accountTabs(account)[0]!.slug),
      toLabel: null,
      archived: account.archived,
    };
  });
}

/**
 * Held lines as rows, for an account's Lignes tab and the overview. A line has no YTD
 * (no per-line history) and opens its own panel rather than leading anywhere.
 */
export function linesAsAssets(
  lines: PositionRow[],
  color: (line: PositionRow) => string,
  labelOfKind: (kind: string) => string,
  say: {
    heldQuantity: (qty: string) => string;
    openLine: string;
    /** On the overview, where the account tells two rows of one security apart. */
    withAccount?: boolean;
  },
  archivedAccounts?: ReadonlySet<string>,
): AssetRow[] {
  return lines.map((line) => ({
    id: line.id,
    name: line.name,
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
    institution: say.withAccount ? line.accountName : null,
    value: line.value,
    gainAbs: line.gainAbs,
    gainPct: line.gainPct,
    gainBase: costOf(line.value, line.gainAbs),
    ytdAbs: null,
    ytdPct: null,
    ytdBase: null,
    spark: line.spark.length >= 2 ? line.spark.map(Number) : null,
    to: null,
    toLabel: say.openLine,
    archived: archivedAccounts?.has(line.accountId) ?? false,
  }));
}

/** `value - gain`, less any cash pocket, not `costBasis`, empty where the cost is the lots'. */
function costOf(value: string | null, gain: string | null): string | null {
  if (value === null || gain === null) return null;
  return subtractAmounts(value, gain);
}

/** Accents and case folded for search. */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
