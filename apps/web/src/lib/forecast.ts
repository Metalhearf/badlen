export interface UpcomingLine {
  date: string;
  label: string;
  amount: string;
  cycle: number;
}

export interface ForecastPoint {
  day: string;
  balance: number;
}

export function dayKey(today: Date, n: number): string {
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + n))
    .toISOString()
    .slice(0, 10);
}

/** The balance day by day from `start`: dated lines as they fall, everyday spending every day. */
export function projectBalance(
  upcoming: UpcomingLine[],
  dailyVariable: number,
  start: number,
  days: number,
  today: Date = new Date(),
): { points: ForecastPoint[]; items: UpcomingLine[]; low: ForecastPoint; last: ForecastPoint } {
  const end = dayKey(today, days);
  const items = upcoming.filter((u) => u.date <= end);
  const points: ForecastPoint[] = [];
  let balance = start;
  let i = 0;
  for (let n = 0; n <= days; n++) {
    const key = dayKey(today, n);
    if (n > 0) balance -= dailyVariable;
    while (i < items.length && items[i]!.date <= key) balance += Number(items[i++]!.amount);
    points.push({ day: key, balance: Math.round(balance * 100) / 100 });
  }
  const low = points.reduce((m, p) => (p.balance < m.balance ? p : m), points[0]!);
  return { points, items, low, last: points[points.length - 1]! };
}
