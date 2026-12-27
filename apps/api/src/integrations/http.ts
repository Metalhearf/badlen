/** Minimal fetch helpers with timeout, shared by the data-source adapters. */

import { ymd } from '../common/date-utc';

/** A request that never comes back would hold a page, a job or a click open for as long as the socket lives. */
export const SOURCE_TIMEOUT_MS = 12_000;

/** The largest answer read from a source; the biggest honest one (a price history) is under a megabyte. */
export const SOURCE_MAX_BODY_BYTES = 8 * 1024 * 1024;

type OutageReason =
  | 'timeout' // it did not answer inside SOURCE_TIMEOUT_MS
  | 'network' // the connection failed (DNS, refused, reset)
  | 'status' // it answered, with an error status (429, 5xx, ...)
  | 'malformed'; // it answered 200 with something that is not the JSON we asked for

/**
 * A source is unreachable, or answered something we cannot read. Distinct from "no such
 * symbol": a price absent because the source is down is never a zero nor an unknown ticker.
 */
export class SourceUnavailableError extends Error {
  constructor(
    readonly source: string,
    readonly reason: OutageReason,
    detail: string,
    /** The delay the source itself stated, never an invented one. */
    readonly retryAfterMs: number | null = null,
    readonly status: number | null = null,
  ) {
    super(`${source} unavailable (${reason}): ${detail}`);
    this.name = 'SourceUnavailableError';
  }
}

/** The longest delay a source may ask for and still be waited out rather than reported. */
const MAX_RETRY_AFTER_MS = 5 * 60_000;

/** `Retry-After` in ms (seconds or an HTTP date); past `MAX_RETRY_AFTER_MS` it is an outage, not a wait. */
function retryAfterOf(res: { headers?: { get(name: string): string | null } }): number | null {
  const raw = res.headers?.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw.trim());
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms > MAX_RETRY_AFTER_MS ? null : ms;
}

/**
 * When each source (or source and key) told us to come back, as an epoch. In memory: a
 * restart costs one refused request, and every call inside a stated refusal is known to fail.
 */
const refusedUntil = new Map<string, number>();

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

/** `retryBudgetMs`: how long the call may wait out refusals the source stated; zero throws at once. */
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
          res.status,
        ),
      };
    }
    let body: unknown;
    try {
      body = await readJsonCapped(res);
    } catch (err) {
      // A rate-limit or captcha page comes as HTML with a 200.
      const reason = controller.signal.aborted ? 'timeout' : 'malformed';
      return { error: new SourceUnavailableError(source, reason, detailOf(err)) };
    }
    // Every source answers an object or a list; a bare null or number is not an empty answer.
    if (typeof body !== 'object' || body === null) {
      return {
        error: new SourceUnavailableError(source, 'malformed', `${String(body)} for ${url}`),
      };
    }
    return { value: body as T };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads at most `SOURCE_MAX_BODY_BYTES` before parsing: `res.json()` buffers whatever a
 * source streams inside the timeout, in the one process every reader shares.
 */
async function readJsonCapped(res: Response): Promise<unknown> {
  if (!res.body) return res.json();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > SOURCE_MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new RangeError(`answer larger than ${SOURCE_MAX_BODY_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** For a source that answers a name it does not know with a 404: that is an answer, not an outage. */
export function absentOn404(err: unknown): null {
  if (err instanceof SourceUnavailableError && err.status === 404) return null;
  throw err;
}

/** The first attempt that resolves; when all fail, the error carries every mirror's reason. */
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

/** `PriceHistory.price` is DECIMAL(38, 8): a larger number would fail the whole write it is in. */
const PRICE_CEILING = 1e30;

/**
 * A quoted price, or null. Sources send 0, null or a string for "nothing", and a stored
 * zero would enter totals as one, so only finite positive values pass.
 */
export function quotedPrice(value: unknown): number | null {
  return typeof value === 'number' && value > 0 && value < PRICE_CEILING ? value : null;
}

/** The UTC day of an epoch in ms, or null for one no date can carry. */
export function quotedDay(ms: unknown): string | null {
  if (typeof ms !== 'number') return null;
  const day = new Date(ms);
  return Number.isNaN(day.getTime()) ? null : ymd(day);
}

/** The quote currency, case kept: "GBp" is pence, and "GBP" would multiply a holding by a hundred. */
export function quotedCurrency(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  return /^[A-Za-z]{3}$/.test(code) ? code : null;
}
