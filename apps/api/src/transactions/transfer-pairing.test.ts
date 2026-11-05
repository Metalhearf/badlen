import { describe, expect, it } from 'vitest';
import { findInternalTransferIds } from './counted-transactions';

type Row = { id: string; accountId: string; date: Date; amount: string; label: string };
const DAY = 86_400_000;

/** The rule, read row by row: the nearest free debit of the amount on another account
 * within four days, the earlier row on a tie. */
function slowPairing(rows: Row[]): Set<string> {
  const transfer = rows
    .map((r, order) => ({ ...r, order, time: r.date.getTime(), value: Number(r.amount) }))
    .filter((r) => /\bvir(ement)?\b/i.test(r.label) && r.value !== 0);
  const taken = new Set<string>();
  const internal = new Set<string>();
  for (const c of transfer.filter((r) => r.value > 0)) {
    let best: (typeof transfer)[number] | undefined;
    for (const d of transfer) {
      if (d.value !== -c.value || d.accountId === c.accountId || taken.has(d.id)) continue;
      const gap = Math.abs(d.time - c.time);
      if (gap > 4 * DAY) continue;
      const bestGap = best ? Math.abs(best.time - c.time) : Infinity;
      if (gap < bestGap || (gap === bestGap && d.order < best!.order)) best = d;
    }
    if (best) {
      taken.add(best.id);
      internal.add(c.id).add(best.id);
    }
  }
  return internal;
}

// The two timed cases were 33 s and seconds of rescans before the tree; the bound only
// separates those from the second this takes on a loaded host, Decimal parsing included.
describe('pairing the two legs of a transfer', () => {
  it('pairs what the row-by-row rule pairs', () => {
    let seed = 11;
    const rand = (n: number) =>
      Math.floor(((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) * n);
    let paired = 0;
    for (let round = 0; round < 400; round++) {
      const rows: Row[] = Array.from({ length: 2 + rand(40) }, (_, i) => ({
        id: `r${i}`,
        accountId: `a${rand(4)}`,
        date: new Date(Date.UTC(2026, 0, 1 + rand(12))),
        amount: `${rand(2) ? '' : '-'}${[50, 100][rand(2)]}.00`,
        label: rand(6) ? 'VIR interne' : 'Carte',
      }));
      const fast = findInternalTransferIds(rows);
      expect([...fast].sort()).toEqual([...slowPairing(rows)].sort());
      paired += fast.size;
    }
    expect(paired).toBeGreaterThan(1000);
  });

  it('pairs 20 000 credits against 2 000 accounts without a quadratic cost', () => {
    const rows: Row[] = [];
    for (let a = 0; a < 2000; a++) {
      rows.push({
        id: `d${a}`,
        accountId: `a${a}`,
        date: new Date(Date.UTC(2026, 0, 1)),
        amount: '-100.00',
        label: 'VIR',
      });
    }
    for (let i = 0; i < 20_000; i++) {
      rows.push({
        id: `c${i}`,
        accountId: 'main',
        date: new Date(Date.UTC(2026, 3, 1)),
        amount: '100.00',
        label: 'VIR',
      });
    }
    const started = performance.now();
    expect(findInternalTransferIds(rows).size).toBe(0);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('pairs 20 000 credits against 20 000 debits on their own account without a quadratic cost', () => {
    const rows: Row[] = [];
    for (let i = 0; i < 20_000; i++) {
      const date = new Date(Date.UTC(2026, 0, 1) + (i % 3) * DAY);
      rows.push({ id: `d${i}`, accountId: 'main', date, amount: '-100.00', label: 'VIR' });
      rows.push({ id: `c${i}`, accountId: 'main', date, amount: '100.00', label: 'VIR' });
    }
    const started = performance.now();
    expect(findInternalTransferIds(rows).size).toBe(0);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
