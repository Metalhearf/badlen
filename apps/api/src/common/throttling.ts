import { Inject, Injectable, Logger, Optional, SetMetadata, applyDecorators } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard, normalizeIp } from '@nestjs/throttler';
import type { ThrottlerLimitDetail, ThrottlerModuleOptions } from '@nestjs/throttler';
import type { IncomingHttpHeaders } from 'node:http';
import { BlockList, isIP } from 'node:net';
import type { AppConfig } from '../config/configuration';
import { formatRetryDelay, msgWith } from './errors';

/**
 * Rate limiting, in three tiers, keyed per route per address: a generous global tier
 * (a cold dashboard fires many requests at once), one for routes that check a secret, and
 * one for the routes that make or reset an account.
 *
 * Deliberately absent: per-account lockout. Freezing an account on failures hands an
 * attacker a denial of service against an owner who has no support desk to call.
 *
 * The counters live in memory, so a restart clears them.
 */

/** Generous global budget: ordinary reads must never hit a wall. */
export const GLOBAL_TTL_MS = 60_000;
export const GLOBAL_LIMIT = 300;

/**
 * Interactive secret checks (password, 2FA code, recovery code). A person who mistypes
 * has room for several tries; a script is left with a rate that argon2id makes pointless.
 */
export const CREDENTIAL_TTL_MS = 60_000;
export const CREDENTIAL_LIMIT = 10;

/**
 * Account-level requests nobody repeats quickly: sign-up, and both ends of a password
 * reset. Wide enough to set up accounts for a family or fumble the sign-up form, tight
 * enough to stop bulk account creation and reset-link farming.
 */
export const ACCOUNT_TTL_MS = 900_000;
export const ACCOUNT_LIMIT = 10;

/**
 * Marks a route whose 429 is about failed secret attempts rather than ordinary
 * traffic, so the message the user reads matches what they were doing.
 */
export const CREDENTIAL_ROUTE = 'badlen:credential-route';

/**
 * Who spends a budget behind a reverse proxy; without it one person mistyping a password
 * locks out everybody behind the same nginx.
 *
 * The trust comes from the operator (TRUSTED_PROXY_HOPS), never from the header alone:
 * a client writes whatever it likes in `X-Forwarded-For` and would get a fresh budget per
 * request. Each hop appends what it received from, so the address is read from the right,
 * `hops` entries in; the first entry is exactly the one a client controls.
 *
 * A client can prepend entries, so a declaration above one is believed only while the
 * entries to the right of the one read are proxies the operator named in
 * TRUSTED_PROXY_ADDRESSES. A private address is not enough: a client on the household
 * network has one too. Otherwise the counter falls back to the connecting address and
 * says so in the log.
 */

/**
 * The address `hops` trusted proxies away from this process, or undefined when the
 * chain does not carry one. Pure, so the reading itself is testable without a server.
 */
export function trustedForwardedIp(
  header: string | string[] | undefined,
  hops: number,
  proxies: BlockList = NO_PROXIES,
): string | undefined {
  if (hops < 1) return undefined;
  const chain = forwardedChain(header);
  const depth = chain.length - hops;
  if (depth < 0 || !chain.slice(depth + 1).every((a) => isNamedProxy(a, proxies))) {
    return undefined;
  }
  return chain[depth];
}

function isNamedProxy(address: string, proxies: BlockList): boolean {
  const family = isIP(address);
  return family !== 0 && proxies.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

const NO_PROXIES = new BlockList();

/**
 * TRUSTED_PROXY_ADDRESSES as a list to check against: addresses and CIDR ranges, separated
 * by commas. Throws on an entry that is neither, which refuses the boot.
 */
export function parseProxyAddresses(raw: string): BlockList {
  const list = new BlockList();
  for (const entry of raw
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)) {
    const [address = '', prefix] = entry.split('/');
    const family = isIP(address);
    const bits = prefix === undefined ? undefined : Number(prefix);
    const max = family === 4 ? 32 : 128;
    if (
      family === 0 ||
      (bits !== undefined && !(Number.isInteger(bits) && bits >= 0 && bits <= max))
    ) {
      throw new Error(`"${entry}" is not an address or a CIDR range`);
    }
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, bits, type);
  }
  return list;
}

/**
 * The same answer for a whole request. The sessions list must not judge trust a second
 * way; `session-ip.test.ts` fails when another reader of the header appears.
 */
export function trustedRequestIp(
  headers: IncomingHttpHeaders | undefined,
  hops: number,
  proxies?: BlockList,
): string | undefined {
  return trustedForwardedIp(headers?.['x-forwarded-for'], hops, proxies);
}

/** The `X-Forwarded-For` addresses in the order the proxies appended them. */
function forwardedChain(header: string | string[] | undefined): string[] {
  // Node joins repeated header lines with commas; an array is joined the same way.
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  return raw
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
}

/** The fallback warns once, then at most once a minute with a count of what it covers. */
const FORWARDED_WARNING_INTERVAL_MS = 60_000;

/** The global tier, wired in AppModule and reused as-is by the tests. */
export const THROTTLER_OPTIONS: ThrottlerModuleOptions = [
  { ttl: GLOBAL_TTL_MS, limit: GLOBAL_LIMIT },
];

/** Strict limit for a route that checks a password, a 2FA code or a recovery code. */
export function ThrottleCredentials(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    SetMetadata(CREDENTIAL_ROUTE, true),
    Throttle({ default: { limit: CREDENTIAL_LIMIT, ttl: CREDENTIAL_TTL_MS } }),
  );
}

/** Strict limit for sign-up and the password-reset pair. */
export function ThrottleAccountRequests(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    SetMetadata(CREDENTIAL_ROUTE, true),
    Throttle({ default: { limit: ACCOUNT_LIMIT, ttl: ACCOUNT_TTL_MS } }),
  );
}

/**
 * Says what was blocked and how long to wait, in the request's language, and decides
 * which address the count is charged to.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /** Optional so a testing module without ConfigModule works: no config, no proxy. */
  @Optional()
  @Inject(ConfigService)
  private readonly appConfig?: ConfigService<AppConfig, true>;

  /** Overrides the base guard's logger (6.7.1+) so both its warnings carry this name. */
  protected override readonly logger = new Logger(AppThrottlerGuard.name);
  /** When the fallback last wrote a line, and how many requests it has covered since. */
  private lastForwardedWarningAt = 0;
  private unforwardedSinceWarning = 0;

  /** The address this request's budget is spent from. */
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const hops = this.appConfig?.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0;
    // Delegate rather than re-read `req.ip`, so this cannot drift from the stock guard.
    if (hops < 1) return super.getTracker(req);

    const header = (req.headers as IncomingHttpHeaders | undefined)?.['x-forwarded-for'];
    const proxies = this.appConfig?.get('TRUSTED_PROXY_ADDRESSES', { infer: true });
    const forwarded = trustedForwardedIp(header, hops, proxies);
    // The stock tracker keys one IPv6 /64 as one caller; a forwarded address left whole
    // would hand a reader as many budgets as addresses.
    if (forwarded) return normalizeIp(forwarded, this.ipv6SubnetPrefix);

    const connecting = await super.getTracker(req);
    this.warnUntrustedChain(hops, header, connecting, proxies ?? NO_PROXIES);
    return connecting;
  }

  /** Says, at most once a minute, that the declaration and the request disagree. */
  private warnUntrustedChain(
    hops: number,
    header: string | string[] | undefined,
    connecting: string,
    proxies: BlockList,
  ): void {
    this.unforwardedSinceWarning += 1;
    const now = Date.now();
    if (now - this.lastForwardedWarningAt < FORWARDED_WARNING_INTERVAL_MS) return;
    const covered = this.unforwardedSinceWarning;
    this.lastForwardedWarningAt = now;
    this.unforwardedSinceWarning = 0;
    const chain = forwardedChain(header);
    const seen = chain.length;
    // Too few entries, or a stranger where one of this instance's proxies should be.
    const stranger = chain
      .slice(Math.max(seen - hops + 1, 0))
      .find((ip) => !isNamedProxy(ip, proxies));
    const disagreement = stranger
      ? `but ${stranger} stands between it and this process where a proxy of yours should, ` +
        `and TRUSTED_PROXY_ADDRESSES does not name it`
      : `but the request carried ${seen} X-Forwarded-For ` +
        `${seen === 1 ? 'address' : 'addresses'}`;
    this.logger.warn(
      `TRUSTED_PROXY_HOPS is ${hops}, ${disagreement}: rate limits charged to the connecting ` +
        `address ${connecting} instead, which every reader behind one proxy shares. This ` +
        `line covers ${covered} ${covered === 1 ? 'request' : 'requests'} and repeats at ` +
        `most once a minute. Check that every proxy in front adds the header, and that ` +
        `the count matches how many of them there are.`,
    );
  }

  protected override async getErrorMessage(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<string> {
    const credential = this.reflector.getAllAndOverride<boolean | undefined>(CREDENTIAL_ROUTE, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Seconds, the same number the base guard put in Retry-After.
    const delay = formatRetryDelay(detail.timeToBlockExpire);
    return msgWith(credential ? 'throttle.tooManyAttempts' : 'throttle.tooManyRequests', delay);
  }
}
