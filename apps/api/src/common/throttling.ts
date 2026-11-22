import { Inject, Injectable, Logger, Optional, SetMetadata, applyDecorators } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard, normalizeIp } from '@nestjs/throttler';
import type { ThrottlerLimitDetail, ThrottlerModuleOptions } from '@nestjs/throttler';
import type { IncomingHttpHeaders } from 'node:http';
import { BlockList, isIP } from 'node:net';
import type { AppConfig } from '../config/configuration';
import { formatRetryDelay, msgWith } from './errors';

// Rate limiting in three tiers, per route per address, counted in memory. No per-account
// lockout on the password: it would hand an attacker a denial of service against the owner.
// The second factor, reached only past the password, is counted per account in AuthService.

/** Generous: a cold dashboard fires many requests at once. */
export const GLOBAL_TTL_MS = 60_000;
export const GLOBAL_LIMIT = 300;

/** Secret checks: room to mistype, a rate argon2id makes pointless for a script. */
export const CREDENTIAL_TTL_MS = 60_000;
export const CREDENTIAL_LIMIT = 10;

/** Sign-up and the reset pair: room for a family, not for bulk accounts or reset farming. */
export const ACCOUNT_TTL_MS = 900_000;
export const ACCOUNT_LIMIT = 10;

/** Marks a route whose 429 is about failed secret attempts, for the message to say so. */
export const CREDENTIAL_ROUTE = 'badlen:credential-route';

// Behind a proxy, the budget is spent by the forwarded address, or everybody shares one.
// Trust comes from the operator (TRUSTED_PROXY_HOPS), never from the client-written header:
// read from the right, `hops` entries in, and above one hop only while every entry to its right
// is named in TRUSTED_PROXY_ADDRESSES (a private address is not enough). A non-empty list
// must also name the connecting address, the one proxy the header cannot vouch for.
// Otherwise the connecting address is charged, and the log says so.

/** The address `hops` trusted proxies away, or undefined when the chain does not carry one. */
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

/** The same for a request; `session-ip.test.ts` fails when another reader of the header appears. */
export function trustedRequestIp(
  req: ForwardedRequest,
  hops: number,
  proxies: BlockList = NO_PROXIES,
): string | undefined {
  if (hops < 1 || !connectedFromProxy(req, proxies)) return undefined;
  return trustedForwardedIp(req.headers?.['x-forwarded-for'], hops, proxies);
}

interface ForwardedRequest {
  headers?: IncomingHttpHeaders;
  socket?: { remoteAddress?: string };
}

/** An empty list names no proxy, so it cannot refuse the connecting one. */
function connectedFromProxy(req: ForwardedRequest, proxies: BlockList): boolean {
  const peer = req.socket?.remoteAddress;
  return proxies.rules.length === 0 || (peer !== undefined && isNamedProxy(peer, proxies));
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

/** Says what was blocked and how long to wait, and picks the address the count is charged to. */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /** Optional so a testing module without ConfigModule works: no config, no proxy. */
  @Optional()
  @Inject(ConfigService)
  private readonly appConfig?: ConfigService<AppConfig, true>;

  /** Overrides the base guard's logger (6.7.1+) so both its warnings carry this name. */
  protected override readonly logger = new Logger(AppThrottlerGuard.name);
  private lastForwardedWarningAt = 0;
  private unforwardedSinceWarning = 0;

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const hops = this.appConfig?.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0;
    // Delegate rather than re-read `req.ip`, so this cannot drift from the stock guard.
    if (hops < 1) return super.getTracker(req);

    const request = req as ForwardedRequest;
    const proxies = this.appConfig?.get('TRUSTED_PROXY_ADDRESSES', { infer: true }) ?? NO_PROXIES;
    const forwarded = trustedRequestIp(request, hops, proxies);
    // The stock tracker keys one IPv6 /64 as one caller; a forwarded address left whole
    // would hand a reader as many budgets as addresses.
    if (forwarded) return normalizeIp(forwarded, this.ipv6SubnetPrefix);

    const connecting = await super.getTracker(req);
    this.warnUntrustedChain(hops, request, connecting, proxies);
    return connecting;
  }

  /** Says, at most once a minute, that the declaration and the request disagree. */
  private warnUntrustedChain(
    hops: number,
    req: ForwardedRequest,
    connecting: string,
    proxies: BlockList,
  ): void {
    this.unforwardedSinceWarning += 1;
    const now = Date.now();
    if (now - this.lastForwardedWarningAt < FORWARDED_WARNING_INTERVAL_MS) return;
    const covered = this.unforwardedSinceWarning;
    this.lastForwardedWarningAt = now;
    this.unforwardedSinceWarning = 0;
    const chain = forwardedChain(req.headers?.['x-forwarded-for']);
    const seen = chain.length;
    // A stranger connecting, or one where a proxy should be, or too few entries.
    const stranger = connectedFromProxy(req, proxies)
      ? chain.slice(Math.max(seen - hops + 1, 0)).find((ip) => !isNamedProxy(ip, proxies))
      : req.socket?.remoteAddress;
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
