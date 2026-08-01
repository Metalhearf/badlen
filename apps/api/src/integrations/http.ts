/** Minimal fetch helpers with timeout, shared by the data-source adapters. */

/**
 * The longest any single outbound request to an external source may take. A
 * self-hosted instance on a domestic line loses Yahoo, CoinGecko and OpenFIGI
 * regularly, and a request that never comes back holds a page, a nightly job or
 * a reader's click open for as long as the socket stays alive. Twelve seconds is
 * long enough for a slow answer and short enough that a reader waits once, not
 * forever.
 */
export const SOURCE_TIMEOUT_MS = 12_000;

/** Why a source did not give us an answer we can use. */
type OutageReason =
  | 'timeout' // it did not answer inside SOURCE_TIMEOUT_MS
  | 'network' // the connection failed (DNS, refused, reset)
  | 'status' // it answered, with an error status (429, 5xx, ...)
  | 'malformed'; // it answered 200 with something that is not the JSON we asked for

/**
 * A source is unreachable, or answered something we cannot read.
 *
 * This is deliberately distinct from "the source answered and has nothing for
 * this symbol": the two look the same from the outside and must not. A missing
 * instrument is the reader's problem (wrong ISIN), an outage is ours, and a
 * price absent because Yahoo is down must never be presented as a price of
 * zero, nor as an unknown ticker.
 */
export class SourceUnavailableError extends Error {
  constructor(
    readonly source: string,
    readonly reason: OutageReason,
    detail: string,
  ) {
    super(`${source} unavailable (${reason}): ${detail}`);
    this.name = 'SourceUnavailableError';
  }
}

function detailOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; source?: string } = {},
): Promise<T> {
  const { timeoutMs = SOURCE_TIMEOUT_MS, source = new URL(url).host, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...rest, signal: controller.signal });
    } catch (err) {
      const reason = controller.signal.aborted ? 'timeout' : 'network';
      throw new SourceUnavailableError(source, reason, detailOf(err));
    }
    if (!res.ok) {
      throw new SourceUnavailableError(source, 'status', `HTTP ${res.status} for ${url}`);
    }
    try {
      return (await res.json()) as T;
    } catch (err) {
      // A rate-limit or captcha page is served as HTML with a 200: reading it as
      // JSON is where that shows up, and it is an outage, not a real answer.
      const reason = controller.signal.aborted ? 'timeout' : 'malformed';
      throw new SourceUnavailableError(source, reason, detailOf(err));
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Try each async factory in order, returning the first that resolves. When they
 * all fail the source is down as a whole, and says so with every mirror's reason
 * rather than only the last one's.
 */
export async function firstOk<T>(source: string, attempts: Array<() => Promise<T>>): Promise<T> {
  const failures: string[] = [];
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (err) {
      failures.push(detailOf(err));
    }
  }
  throw new SourceUnavailableError(source, 'network', failures.join(' | ') || 'no attempt');
}

/**
 * A quoted price, or null when what came back cannot be one.
 *
 * All three sources answer with a placeholder rather than an absence when they
 * have nothing: CoinGecko omits the currency or sends null, Yahoo sends 0 (the
 * ongoing-charge reader already worked around that one), and a rate-limited
 * answer can carry a string. A zero written into price history is
 * indistinguishable from a real zero and enters totals as one, so the only
 * values that pass here are finite and strictly positive.
 *
 * The cost of that choice: an asset genuinely worth nothing is reported as
 * having no known price rather than as being worth zero. That is the prudent
 * side of the trade, and it is the side where a wrong total is impossible.
 */
export function quotedPrice(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * The currency a price is quoted in, or null when the source did not say.
 *
 * The case is kept exactly as the source wrote it: Yahoo quotes London in
 * "GBp", pence, and upper-casing that to "GBP" would multiply a holding by a
 * hundred. Only the three-letter shape is checked.
 */
export function quotedCurrency(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  return /^[A-Za-z]{3}$/.test(code) ? code : null;
}
