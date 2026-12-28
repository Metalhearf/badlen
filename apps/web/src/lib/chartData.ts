import type { TFunction } from 'i18next';
import { formatEur, formatPct, formatPercent } from './format';
import { formatDate } from './preferences';

type Value = number | null | undefined;

interface Series<R> {
  name: string;
  value: (row: R) => Value;
  format: (v: number) => string;
  /** The change between the ends as a share of the start, which only an amount has. */
  relative?: boolean;
}

interface Part {
  label: string;
  value: number;
}

/** What a chart plots, in words: one row per point of its x-axis, or the parts of one whole. */
export type ChartData =
  | {
      x?: string;
      /** How one row's x is said; asked only of the rows a sentence or the table keeps. */
      label: (i: number) => string;
      count: number;
      /** ISO days, which let a long table keep one row per month or per year. */
      days?: string[];
      series: (Omit<Series<never>, 'value'> & { values: Value[] })[];
    }
  | { parts: Part[]; head: string[]; format?: (v: number) => string }
  | {
      flows: { from: string; to: string; value: number }[];
      total: number;
      ends: Part[];
      format: (v: number) => string;
    };

export function seriesData<R>(
  rows: readonly R[],
  x: { name?: string; label: (row: R) => string; day?: (row: R) => string },
  series: Series<R>[],
): ChartData {
  return {
    x: x.name,
    label: (i) => x.label(rows[i]!),
    count: rows.length,
    days: x.day && rows.map(x.day),
    series: series.map(({ value, ...s }) => ({ ...s, values: rows.map(value) })),
  };
}

/** Without `format` the parts are shares, and only their shares are said. */
export function partsData(
  parts: readonly Part[],
  head: [label: string, value?: string],
  format?: (v: number) => string,
): ChartData {
  const shown = format ? head : [head[0]];
  return { parts: parts.filter((p) => p.value > 0), head: shown.map((h) => h ?? ''), format };
}

/** The x-axis of a history whose rows carry their ISO day; its column is called "Date". */
export const BY_DATE = {
  label: (row: { date: string }) => formatDate(row.date),
  day: (row: { date: string }) => row.date,
};

/** An amount said to the euro: a sentence or a table cell has no use for cents. */
export const wholeEur = (v: number) => formatEur(v, { decimals: 0 });

/** A flow diagram: every link in the table, and what reaches its last column in the sentence. */
export function flowsData(
  nodes: readonly { name: string }[],
  links: readonly { source: number; target: number; value: number }[],
  format: (v: number) => string,
): ChartData {
  const into = (i: number) => links.filter((l) => l.target === i).reduce((s, l) => s + l.value, 0);
  const starts = nodes.flatMap((_, i) => (links.some((l) => l.target === i) ? [] : [i]));
  return {
    flows: links.map((l) => ({
      from: nodes[l.source]!.name,
      to: nodes[l.target]!.name,
      value: l.value,
    })),
    total: starts.reduce(
      (s, i) => s + links.filter((l) => l.source === i).reduce((a, l) => a + l.value, 0),
      0,
    ),
    ends: nodes.flatMap((n, i) =>
      links.some((l) => l.source === i) ? [] : [{ label: n.name, value: into(i) }],
    ),
    format,
  };
}

/** Past this many rows a table is thinned: a screen reader walks it a cell at a time. */
const MAX_ROWS = 36;

function tableIndices(n: number, days?: string[]): number[] {
  const all = [...Array(n).keys()];
  if (n <= MAX_ROWS) return all;
  // The last row of each month, then of each year: a calendar the reader can name.
  for (const len of days ? [7, 4] : []) {
    const kept = all.filter(
      (i) => i === 0 || i === n - 1 || days![i]?.slice(0, len) !== days![i + 1]?.slice(0, len),
    );
    if (kept.length <= MAX_ROWS) return kept;
  }
  const step = Math.ceil(n / MAX_ROWS);
  return all.filter((i) => i % step === 0 || i === n - 1);
}

const finite = (v: Value): v is number => typeof v === 'number' && Number.isFinite(v);
const DASH = '—';

export function chartTable(t: TFunction, data: ChartData): { head: string[]; rows: string[][] } {
  if ('flows' in data)
    return {
      head: [t('chart.from'), t('chart.to'), t('chart.amount')],
      rows: data.flows.map((f) => [f.from, f.to, data.format(f.value)]),
    };
  if ('parts' in data) {
    const total = data.parts.reduce((s, p) => s + p.value, 0);
    return {
      head: [...data.head, t('chart.share')],
      rows: [...data.parts]
        .sort((a, b) => b.value - a.value)
        .map((p) => [
          p.label,
          ...(data.format ? [data.format(p.value)] : []),
          formatPercent((p.value / total) * 100),
        ]),
    };
  }
  return {
    head: [data.x ?? t('chart.date'), ...data.series.map((s) => s.name)],
    rows: tableIndices(data.count, data.days).map((i) => [
      data.label(i),
      ...data.series.map((s) => {
        const v = s.values[i];
        return finite(v) ? s.format(v) : DASH;
      }),
    ]),
  };
}

export function chartSummary(t: TFunction, data: ChartData): string {
  if ('flows' in data || 'parts' in data) {
    const parts = 'flows' in data ? data.ends : data.parts;
    if (parts.length === 0) return t('chart.empty');
    const whole = parts.reduce((s, p) => s + p.value, 0);
    const total = 'flows' in data ? data.total : whole;
    const top = [...parts]
      .sort((a, b) => b.value - a.value)
      .slice(0, 3)
      .map((p) =>
        t('chart.part', { label: p.label, share: formatPercent((p.value / whole) * 100, 0) }),
      )
      .join(', ');
    return data.format
      ? t('chart.parts', { total: data.format(total), top })
      : t('chart.top', { top });
  }
  const sentences = data.series.flatMap((s, k) => {
    const pts = s.values.flatMap((v, i) => (finite(v) ? [{ v, at: i }] : []));
    const [a, b] = [pts[0], pts[pts.length - 1]];
    if (!a || !b) return [];
    const named = data.series.length > 1;
    if (pts.length === 1)
      return [
        t(named ? 'chart.pointNamed' : 'chart.point', {
          name: s.name,
          value: s.format(a.v),
          at: data.label(a.at),
        }),
      ];
    const change =
      s.relative && a.v > 0
        ? t('chart.change', { change: formatPct(((b.v - a.v) / a.v) * 100) })
        : '';
    const out = [
      t(named ? 'chart.trendNamed' : 'chart.trend', {
        name: s.name,
        from: s.format(a.v),
        start: data.label(a.at),
        to: s.format(b.v),
        end: data.label(b.at),
      }) + change,
    ];
    if (k > 0) return out;
    // One extreme, and only one the ends do not already say.
    const hi = pts.reduce((m, p) => (p.v > m.v ? p : m));
    const lo = pts.reduce((m, p) => (p.v < m.v ? p : m));
    const top = hi.v > Math.max(a.v, b.v);
    if (top || lo.v < Math.min(a.v, b.v)) {
      const p = top ? hi : lo;
      out.push(
        t(top ? 'chart.highest' : 'chart.lowest', { value: s.format(p.v), at: data.label(p.at) }),
      );
    }
    return out;
  });
  return sentences.length ? sentences.map((x) => `${x}.`).join(' ') : t('chart.empty');
}
