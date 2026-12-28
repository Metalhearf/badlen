// @vitest-environment node
// Source of the intent: the overview's "Tout" window drew 5 841 daily points and froze a
// phone for 3 s (audit of every screen); the curve keeps its shape on a thinned series.
import { describe, expect, it } from 'vitest';
import { thinSeries } from './thinSeries';

const day = (i: number): string =>
  new Date(Date.UTC(2010, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
const history = (n: number, flagged: number[] = []) =>
  Array.from({ length: n }, (_, i) => ({ date: day(i), incomplete: flagged.includes(i) }));

describe('thinSeries', () => {
  it('leaves a history under the floor alone', () => {
    const h = history(900);
    expect(thinSeries(h)).toEqual(h);
  });

  it('keeps every day of the last year and one point per month before two years', () => {
    const h = history(5841);
    const out = thinSeries(h);
    const lastDay = h[5840]!.date;
    const recent = out.filter((p) => Date.parse(lastDay) - Date.parse(p.date) <= 365 * 86_400_000);
    expect(recent).toHaveLength(366);
    const old = out.filter((p) => Date.parse(lastDay) - Date.parse(p.date) > 730 * 86_400_000);
    const months = new Set(old.map((p) => p.date.slice(0, 7)));
    // The first point is kept on top of its own month's last day.
    expect(old.length).toBe(months.size + 1);
    expect(out.length).toBeLessThan(700);
  });

  it('keeps the first point, the last point and every incomplete one', () => {
    const h = history(5841, [100, 101, 3000]);
    const out = thinSeries(h);
    expect(out[0]).toBe(h[0]);
    expect(out[out.length - 1]).toBe(h[5840]);
    for (const i of [100, 101, 3000]) expect(out).toContain(h[i]);
    expect(out.map((p) => p.date)).toEqual([...out.map((p) => p.date)].sort());
  });
});
