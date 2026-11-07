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
    /**
     * How long the source itself asked to be left alone, in milliseconds, or null
     * when it asked for nothing. Only a source that states a delay produces a
     * number here: a caller that may wait waits exactly that long, and nothing in
     * this file ever invents one.
     */
    readonly retryAfterMs: number | null = null,
  ) {
    super(`${source} unavailable (${reason}): ${detail}`);
    this.name = 'SourceUnavailableError';
  }
}

/** The longest delay a source may ask for and still be waited out rather than reported. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;

/**
 * The delay a refusal states, in milliseconds, or null when it states none.
 *
 * `Retry-After` is either a number of seconds or an HTTP date, and both are in the
 * field. A source asking for longer than `MAX_RETRY_AFTER_MS` is read as asking for
 * nothing: an hour-long wait is not a wait, it is an outage, and it belongs in the
 * report rather than inside a job holding its breath.
 */
function retryAfterOf(res: { headers?: { get(name: string): string | null } }): number | null {
  const raw = res.headers?.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw.trim());
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms > MAX_RETRY_AFTER_MS ? null : ms;
}

/**
 * When each source told us to come back, as an epoch in milliseconds.
 *
 * Held per source (and per key, for a source counting each reader's key apart) and in
 * memory, like the rate-limiter counters in `throttling.ts`:
 * one process, nothing to run alongside it, and losing it on a restart costs one
 * extra refused request. What it buys is the request that is not sent: CoinGecko
 * refuses a keyless caller for a whole minute, so once it has refused once, every
 * call made inside that minute is known to fail before it leaves the machine. The
 * nightly backfill walks a coin at a time and would spend its whole window being
 * refused; a reader clicking down a column of crypto rows would do the same, faster.
 */
const refusedUntil = new Map<string, number>();

/** Milliseconds left on this source's stated refusal, zero when it may be called now. */
function sourceRefusedForMs(source: string): number {
  const until = refusedUntil.get(source);
  if (until === undefined) return 0;
  const left = until - Date.now();
  if (left > 0) return left;
  refusedUntil.delete(source);
  return 0;
}

/** Forget every stated refusal. For tests: this map outlives a test file. */
export function clearSourceRefusals(): void {
  refusedUntil.clear();
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function detailOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * `retryBudgetMs` is the total time this call may spend waiting out a refusal the
 * source stated itself. Zero, the default, is today's behaviour: a refusal comes
 * straight back as an error. A caller nobody is waiting for hands a budget and the
 * call sits out the delay instead of losing the answer.
 */
export async function fetchJson<T>(
  url: string,
  init: RequestInit & {
    timeoutMs?: number;
    source?: string;
    retryBudgetMs?: number;
    /** Whose quota a refusal spends, for a source that counts per key rather than per caller. */
    refusalScope?: string;
  } = {},
): Promise<T> {
  const {
    timeoutMs = SOURCE_TIMEOUT_MS,
    source = new URL(url).host,
    retryBudgetMs = 0,
    refusalScope,
    ...rest
  } = init;
  const refusalKey = refusalScope ? `${source}\u0000${refusalScope}` : source;
  let budget = retryBudgetMs;
  for (;;) {
    // A source that has already said when to come back has said it about every call,
    // not only the one that met the refusal: one sent inside that window is known to
    // fail before it is made.
    const refused = sourceRefusedForMs(refusalKey);
    if (refused > 0) {
      if (refused > budget) {
        throw new SourceUnavailableError(
          source,
          'status',
          `refused for ${Math.ceil(refused / 1000)} more second(s), ${url}`,
          refused,
        );
      }
      budget -= refused;
      await sleep(refused);
    }
    const attempt = await attemptJson<T>(url, { ...rest, timeoutMs, source, refusalKey });
    if ('value' in attempt) return attempt.value;
    const wait = attempt.error.retryAfterMs;
    if (wait === null || wait > budget) throw attempt.error;
    budget -= wait;
    await sleep(wait);
  }
}

/** One request: the answer, or the outage it was. */
async function attemptJson<T>(
  url: string,
  init: RequestInit & { timeoutMs: number; source: string; refusalKey: string },
): Promise<{ value: T } | { error: SourceUnavailableError }> {
  const { timeoutMs, source, refusalKey, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...rest, signal: controller.signal });
    } catch (err) {
      const reason = controller.signal.aborted ? 'timeout' : 'network';
      return { error: new SourceUnavailableError(source, reason, detailOf(err)) };
    }
    if (!res.ok) {
      const retryAfterMs = retryAfterOf(res);
      if (retryAfterMs !== null) refusedUntil.set(refusalKey, Date.now() + retryAfterMs);
      return {
        error: new SourceUnavailableError(
          source,
          'status',
          `HTTP ${res.status} for ${url}`,
          retryAfterMs,
        ),
      };
    }
    try {
      return { value: (await res.json()) as T };
    } catch (err) {
      // A rate-limit or captcha page is served as HTML with a 200: reading it as
      // JSON is where that shows up, and it is an outage, not a real answer.
      const reason = controller.signal.aborted ? 'timeout' : 'malformed';
      return { error: new SourceUnavailableError(source, reason, detailOf(err)) };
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
