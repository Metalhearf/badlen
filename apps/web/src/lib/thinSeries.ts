/**
 * A daily history cut down to what a curve of 390 to 1 400 px can show: every day of the
 * last year, the last day of each week of the year before, the last day of each month
 * before that. The whole 16-year history is 5 841 points, which recharts redraws in full
 * on every hover; thinned it is about 620.
 *
 * The first point, the last one and every point flagged `incomplete` are always kept, since
 * the outage dashes are drawn from those flags.
 */
export function thinSeries<P extends { date: string; incomplete?: boolean }>(
  points: readonly P[],
  /** Below this many points nothing is thinned. */
  floor = 1000,
): P[] {
  if (points.length <= floor) return [...points];
  const last = Date.parse(points[points.length - 1]!.date);
  const DAY = 86_400_000;
  const bucket = (p: P): string => {
    const age = (last - Date.parse(p.date)) / DAY;
    if (age <= 365) return p.date;
    if (age <= 730) return `w${Math.floor(Date.parse(p.date) / (7 * DAY))}`;
    return `m${p.date.slice(0, 7)}`;
  };
  const out: P[] = [];
  let pending: P | undefined;
  let pendingBucket = '';
  for (const p of points) {
    const b = bucket(p);
    if (pending && b !== pendingBucket) out.push(pending);
    if (p.incomplete) {
      out.push(p);
      pending = undefined;
      pendingBucket = b;
      continue;
    }
    pending = p;
    pendingBucket = b;
  }
  if (pending) out.push(pending);
  const first = points[0]!;
  if (out[0] !== first) out.unshift(first);
  return out;
}
