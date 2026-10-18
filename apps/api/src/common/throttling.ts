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
 * Rate limiting, in three tiers. @nestjs/throttler keys its counters on the handler plus
 * the caller's address, so every budget below is per route per address.
 *
 * The global tier stays generous, because a self-hosted instance is a handful of people
 * and a cold dashboard load fires a lot of requests at once.
 *
 * The second tier covers the interactive routes that check a secret, which are the ones
 * worth guessing at. Nobody types their password fifty times a minute, and the wall
 * behind the tier is argon2id.
 *
 * The third covers the routes that make or reset an account. It stops bulk rather than
 * guessing: accounts created in a loop, reset tokens minted on somebody else's account.
 * The completing end of a reset checks a secret and still sits here, because its ceiling
 * is the stricter of the two anyway.
 *
 * Deliberately absent: per-account lockout. Freezing an account on failures hands an
 * attacker a denial of service against an owner who has no support desk to call. Per-IP
 * throttling fails in the safe direction, one address waiting out a window.
 *
 * The counters live in memory, so a restart clears them: no Redis to run, and a restart
 * is not something an attacker triggers. Which address spends a budget behind a reverse
 * proxy is what TRUSTED_PROXY_HOPS answers, further down.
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
 * Who spends a budget, behind a reverse proxy. Without this, every request comes from the
 * proxy and one person mistyping their password locks out everybody reading through the
 * same nginx.
 *
 * Deliberately not "read `X-Forwarded-For` when it is there": anyone who can reach this
 * process directly writes whatever they like in it, and an attacker rotating the value
 * would get a fresh budget per request on exactly the routes the strict tiers protect. So
 * the trust comes from the operator, who alone knows the topology; unset, nothing changes.
 *
 * Each hop appends the address it received the request from, so reading from the right by
 * as many hops as were declared reads an address a vouched-for proxy wrote, never one the
 * client wrote. Reading the first entry, which is the usual reflex, is precisely the
 * reading a client controls.
 *
 * The chain's length says nothing about how many proxies are really in front, since a
 * client can write entries of its own before the first one sees the request: a
 * declaration of two with a single nginx would read the entry the client wrote. What a
 * client cannot forge is the entries to the right of the one read, which each proxy
 * writes about the proxy before it. So a declaration above one is believed only while
 * those are addresses of this instance's own network. A chain shorter than the
 * declaration, or a stranger standing where a proxy of yours should, leaves no address
 * to trust, so the counter falls back to the connecting address and says so in the log:
 * falling back is safe, falling back invisibly leaves a household sharing one budget
 * with nothing to explain why.
 */

/**
 * The address `hops` trusted proxies away from this process, or undefined when the
 * chain does not carry one. Pure, so the reading itself is testable without a server.
 */
export function trustedForwardedIp(
  header: string | string[] | undefined,
  hops: number,
): string | undefined {
  if (hops < 1) return undefined;
  const chain = forwardedChain(header);
  const depth = chain.length - hops;
  if (depth < 0 || !chain.slice(depth + 1).every(isOwnProxy)) return undefined;
  return chain[depth];
}

/**
 * Whether an address is one a proxy of this instance plausibly has: a private or loopback
 * network, which is where a Docker stack or an nginx on the host puts one. Anything else
 * standing in a proxy's place is a client's invention, since that is the only other thing
 * that writes into this header.
 */
function isOwnProxy(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && OWN_NETWORKS.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/** The networks above, once: RFC 1918 and its IPv6 and loopback equivalents. */
const OWN_NETWORKS = (() => {
  const list = new BlockList();
  list.addSubnet('10.0.0.0', 8);
  list.addSubnet('172.16.0.0', 12);
  list.addSubnet('192.168.0.0', 16);
  list.addSubnet('127.0.0.0', 8);
  list.addSubnet('169.254.0.0', 16);
  list.addSubnet('fc00::', 7, 'ipv6');
  list.addSubnet('fe80::', 10, 'ipv6');
  list.addAddress('::1', 'ipv6');
  return list;
})();

/**
 * The same answer for a whole request, which is what a caller outside this file wants: it
 * keeps the header's own name in one place. The sessions list under Settings shows the
 * address a sign-in came from, and a second reader of the header would be a second
 * judgement of who to trust; `session-ip.test.ts` fails when one appears.
 */
export function trustedRequestIp(
  headers: IncomingHttpHeaders | undefined,
  hops: number,
): string | undefined {
  return trustedForwardedIp(headers?.['x-forwarded-for'], hops);
}

/** The `X-Forwarded-For` addresses in the order the proxies appended them. */
function forwardedChain(header: string | string[] | undefined): string[] {
  // Node joins repeated header lines into one comma-separated value; an array is
  // joined the same way here so that either shape reads in proxy order.
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  return raw
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
}

/**
 * How often the fallback above is allowed to say so: once immediately, then at most once
 * a minute with a count of what it covers, so a lasting misconfiguration stays visible
 * without becoming the log.
 */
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
 * The stock guard answers a blocked request with "ThrottlerException: Too Many Requests",
 * which tells the reader nothing they can act on. This one says what happened and how
 * long the wait is, in the language of the request, and decides which address the count
 * is charged to.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /**
   * On the property rather than through a constructor this class would only be
   * redeclaring, and optional so a guard wired into a testing module without a
   * ConfigModule keeps working: a missing config means no proxy declared.
   */
  @Optional()
  @Inject(ConfigService)
  private readonly appConfig?: ConfigService<AppConfig, true>;

  /**
   * The base guard owns a logger of its own since 6.7.1, and warns through it when no
   * throttler is configured. Overriding it rather than shadowing it keeps that line and
   * the proxy warning below under one name, this class's.
   */
  protected override readonly logger = new Logger(AppThrottlerGuard.name);
  /** When the fallback last wrote a line, and how many requests it has covered since. */
  private lastForwardedWarningAt = 0;
  private unforwardedSinceWarning = 0;

  /** The address this request's budget is spent from. */
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const hops = this.appConfig?.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0;
    // Nothing declared: delegate rather than re-read `req.ip`, so this cannot drift
    // from how the stock guard counts.
    if (hops < 1) return super.getTracker(req);

    const header = (req.headers as IncomingHttpHeaders | undefined)?.['x-forwarded-for'];
    const forwarded = trustedForwardedIp(header, hops);
    // Through the same collapse the branch above inherits: the stock tracker keys one
    // IPv6 /64 as one caller, and a forwarded address left whole would hand a reader as
    // many budgets as they have addresses. The sessions screen still shows the whole
    // address, through `trustedRequestIp`, which this does not touch.
    if (forwarded) return normalizeIp(forwarded, this.ipv6SubnetPrefix);

    const connecting = await super.getTracker(req);
    this.warnUntrustedChain(hops, header, connecting);
    return connecting;
  }

  /** Says, at most once a minute, that the declaration and the request disagree. */
  private warnUntrustedChain(
    hops: number,
    header: string | string[] | undefined,
    connecting: string,
  ): void {
    this.unforwardedSinceWarning += 1;
    const now = Date.now();
    if (now - this.lastForwardedWarningAt < FORWARDED_WARNING_INTERVAL_MS) return;
    const covered = this.unforwardedSinceWarning;
    this.lastForwardedWarningAt = now;
    this.unforwardedSinceWarning = 0;
    const chain = forwardedChain(header);
    const seen = chain.length;
    // Which of the two refusals this was: too few entries, or a stranger standing where
    // one of this instance's own proxies should be.
    const stranger = chain.slice(Math.max(seen - hops + 1, 0)).find((ip) => !isOwnProxy(ip));
    const disagreement = stranger
      ? `but ${stranger} stands between it and this process where a proxy of yours should, ` +
        `so the declaration reaches past them into what a client writes`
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
    // timeToBlockExpire is in seconds, and the base guard has already put it in the
    // Retry-After header; this is the same number, phrased for a person.
    const delay = formatRetryDelay(detail.timeToBlockExpire);
    return msgWith(credential ? 'throttle.tooManyAttempts' : 'throttle.tooManyRequests', delay);
  }
}
