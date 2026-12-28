// @vitest-environment node
// Source of the intent: the overview's "Tout" window named each of its 5 841 rows for the
// screen-reader table and froze a phone for 3 s (audit of every screen).
import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { chartSummary, chartTable, seriesData } from './chartData';

const t = ((key: string, o?: Record<string, unknown>) =>
  `${key}${o ? ` ${JSON.stringify(o)}` : ''}`) as unknown as TFunction;

const history = Array.from({ length: 5841 }, (_, i) => ({
  date: new Date(Date.UTC(2011, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
  value: 1000 + i,
}));

describe('the text alternative of a long history', () => {
  it('says only the rows it keeps, not the 5 841 it was handed', () => {
    let said = 0;
    const data = seriesData(
      history,
      {
        label: (row) => {
          said += 1;
          return row.date;
        },
        day: (row) => row.date,
      },
      [{ name: 'Patrimoine', value: (r) => r.value, format: String }],
    );
    expect(said).toBe(0);

    const { rows } = chartTable(t, data);
    chartSummary(t, data);

    // The table keeps one row per month and per year, 36 at most; the sentence names the
    // two ends and one extreme.
    expect(rows.length).toBeLessThanOrEqual(36);
    expect(said).toBeLessThanOrEqual(36 + 3);
  });

  it('still names the first and last day in the table and the sentence', () => {
    const data = seriesData(history, { label: (r) => r.date, day: (r) => r.date }, [
      { name: 'Patrimoine', value: (r) => r.value, format: String },
    ]);
    const { rows } = chartTable(t, data);
    expect(rows[0]![0]).toBe('2011-01-01');
    expect(rows[rows.length - 1]![0]).toBe(history[5840]!.date);
    expect(chartSummary(t, data)).toContain('2011-01-01');
  });
});
