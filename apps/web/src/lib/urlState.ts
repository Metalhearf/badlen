import { useSearchParams } from 'react-router';
import type { Period } from './period';
import { isDay, periodReversed } from './transactionFilters';

/**
 * A choice kept in the address, so a reload or a shared link opens the same view. Written
 * with `replace`, so Back leaves the page instead of undoing a click; the default and any
 * value this app does not write leave the address bare.
 */
export function useUrlChoice<T extends string>(
  name: string,
  slugs: Record<T, string>,
  fallback: NoInfer<T>,
): [T, (value: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(name);
  const value = (Object.keys(slugs) as T[]).find((k) => slugs[k] === raw) ?? fallback;
  const set = (next: T) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (next === fallback) out.delete(name);
        else out.set(name, slugs[next]);
        return out;
      },
      { replace: true },
    );
  return [value, set];
}

/** A period in the address: `?periode=1y`, or `?du=…&au=…` for two typed days. */
export function useUrlPeriod<W extends string>(
  windows: readonly W[],
  fallback: Period<W>,
): [Period<W>, (period: Period<W>) => void] {
  const [params, setParams] = useSearchParams();
  const from = params.get('du') ?? '';
  const to = params.get('au') ?? '';
  const window = params.get('periode') as W | null;
  const period: Period<W> =
    isDay(from) && isDay(to) && !periodReversed({ from, to })
      ? { kind: 'range', from, to }
      : window !== null && windows.includes(window)
        ? { kind: 'window', window }
        : fallback;
  const set = (next: Period<W>) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        for (const name of ['periode', 'du', 'au']) out.delete(name);
        if (next.kind === 'range') {
          out.set('du', next.from);
          out.set('au', next.to);
        } else if (fallback.kind !== 'window' || next.window !== fallback.window) {
          out.set('periode', next.window);
        }
        return out;
      },
      { replace: true },
    );
  return [period, set];
}
