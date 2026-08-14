import { Inject, Injectable, Logger, Optional, SetMetadata, applyDecorators } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ThrottlerLimitDetail, ThrottlerModuleOptions } from '@nestjs/throttler';
import type { IncomingHttpHeaders } from 'node:http';
import type { AppConfig } from '../config/configuration';
import { formatRetryDelay, msgWith } from './errors';

/**
 * Rate limiting, in three tiers.
 *
 * The global tier stays deliberately generous, because a self-hosted instance is a
 * handful of people and a cold dashboard load fires a lot of requests at once. It is
 * a per-route budget: @nestjs/throttler keys its counters on the handler plus the
 * caller's address, so 300/min is 300 per route per IP, not 300 across the app.
 *
 * The second tier is for the interactive routes that check a secret. Those are the
 * ones worth guessing at, and nobody types their password fifty times a minute, so
 * they get 10 per minute, thirty times tighter than the global budget. Without it,
 * the generous tier lets a single address try 300 passwords a minute, over 400 000 a
 * day. Thirty times is a shorter step down than a rate limit against a plaintext
 * store would need; it is enough here because the wall behind it is argon2id, and the
 * numbers on CREDENTIAL_LIMIT below say what each of the two rates actually buys.
 *
 * The third tier is for the routes that make or reset an account rather than let
 * somebody in: sign-up, and both ends of a password reset. It keeps the same count of
 * 10 and stretches the window to a quarter of an hour, which by rate makes it the
 * tightest of the three, 450 times under the global budget. What it stops is bulk
 * rather than guessing: accounts created in a loop, and reset tokens minted over and
 * over on somebody else's account. The completing end of a reset does check a secret,
 * the 32 random bytes issued by requestPasswordReset, and it sits in this tier rather
 * than the second one because 10 per fifteen minutes is the stricter ceiling anyway.
 *
 * What is NOT here, on purpose: per-account lockout. Counting failures per username
 * and freezing the account hands an attacker a denial of service, since he only needs
 * to know the owner's login to keep him out of his own instance, and a self-hoster
 * locked out on his LAN has no support desk to call. Per-IP throttling already drops
 * the guessing rate below what argon2id makes worthwhile, and it fails in the safe
 * direction: the worst case is one address waiting out a window, a minute on the two
 * one-minute tiers and a quarter of an hour on sign-up and reset, never an account
 * frozen by somebody else's traffic.
 *
 * The counters live in memory, so a restart clears them. That is the right trade for
 * one process: no Redis to run, and a restart is not something an attacker triggers.
 *
 * Every one of those budgets is spent by an address, and which address that is behind a
 * reverse proxy is the question TRUSTED_PROXY_HOPS answers, further down this file.
 */

/** Generous global budget: ordinary reads must never hit a wall. */
/** The global window. The credential tier is a minute too; the account tier is not. */
export const GLOBAL_TTL_MS = 60_000;
export const GLOBAL_LIMIT = 300;

/**
 * Interactive secret checks (password, 2FA code, recovery code): 10 per minute.
 * A person who mistypes has plenty of room, three wrong tries then a correct one
 * costs four; a script drops from 432 000 guesses a day to 14 400, which against an
 * argon2id hash is no longer a way in.
 */
export const CREDENTIAL_TTL_MS = 60_000;
export const CREDENTIAL_LIMIT = 10;

/**
 * Account-level requests nobody repeats quickly: sign-up, and both ends of a password
 * reset. 10 per quarter of an hour, which covers setting up accounts for a family or
 * fumbling the sign-up form, and stops bulk account creation and reset-link farming.
 */
export const ACCOUNT_TTL_MS = 900_000;
export const ACCOUNT_LIMIT = 10;

/**
 * Marks a route whose 429 is about failed secret attempts rather than ordinary
 * traffic, so the message the user reads matches what they were doing.
 */
export const CREDENTIAL_ROUTE = 'badlen:credential-route';

/**
 * Who spends a budget, behind a reverse proxy.
 *
 * The counters are keyed on the address the request comes from, and behind a proxy every
 * request comes from the proxy. The ten-a-minute tier then becomes ten a minute for the
 * whole household: one person mistyping their password twice locks everybody else out
 * of an instance they are all reading through the same nginx. That is the defect
 * TRUSTED_PROXY_HOPS exists for.
 *
 * It is deliberately not "read `X-Forwarded-For` when it is there". That header is a
 * header, so anyone who can reach this process directly writes whatever they like in
 * it, and reading it unconditionally would hand an attacker a fresh budget per request:
 * an unlimited rate on exactly the routes the strict tiers protect, which is worse than
 * the shared one. So the trust comes from the operator, who is the only party that knows
 * the topology: a positive TRUSTED_PROXY_HOPS is them stating "this many proxies of mine
 * are in front of you, and this process is not reachable around them". With the variable
 * unset, nothing here changes.
 *
 * Which address of the chain, then. Each hop appends the address it received the request
 * from, so a request that crossed one proxy arrives with that proxy's own observation as
 * the *last* entry, and anything the client sent under this header's name pushed to the
 * left of it. Reading from the right by as many hops as were declared therefore reads an
 * address written by a proxy the operator vouches for, never one written by the client:
 * `X-Forwarded-For: 9.9.9.9, 203.0.113.7` behind one proxy is read as 203.0.113.7, and
 * rotating that 9.9.9.9 on every request buys nothing at all. Reading the first entry
 * instead, which is the usual reflex and what auth.controller.ts does for the sessions
 * view, is precisely the reading a client controls.
 *
 * The chain can be shorter than the declaration: a proxy that does not add the header, a
 * count that is one too high, or something reaching the process directly. There is no
 * address to trust then, so the counter falls back to the connecting address, which is
 * the behaviour of an instance that declared nothing, and says so in the log. Falling
 * back is safe; falling back invisibly would leave a household sharing one budget with
 * nothing anywhere to explain why.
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
  return chain.length < hops ? undefined : chain[chain.length - hops];
}

/**
 * The same answer for a whole request, which is what a caller outside this file wants.
 *
 * It exists so that the header's own name stays in this file. The rate limiter is not
 * the only thing that needs to know who a request came from: auth.controller.ts records
 * an address on every session it creates, and the list under Settings then Security
 * shows it to a reader looking for a sign-in that is not theirs. That reading was once
 * its own, and took the first hop, so anybody signing in named the address that screen
 * displayed. One judgement of who to trust, in one place, is what stops the pair drifting
 * apart again; `session-ip.test.ts` fails if a second reader of the header appears.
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
 * How often the fallback above is allowed to say so. Once immediately, then at most
 * once a minute with a count of what it covers: a misconfiguration that lasts stays
 * visible in `docker compose logs app` without becoming the log.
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
 * The stock guard answers a blocked request with "ThrottlerException: Too Many
 * Requests", which tells the reader nothing they can act on. This one says what
 * happened and how long the wait is, in the language of the request. It also decides
 * which address the count is charged to, per the section above.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  /**
   * Optional, and injected on the property rather than through a constructor this class
   * would otherwise only be redeclaring. Optional because a guard wired into a testing
   * module without a ConfigModule has to keep working, and because the value a missing
   * config stands in for is the honest one: no proxy declared, count the connection.
   */
  @Optional()
  @Inject(ConfigService)
  private readonly appConfig?: ConfigService<AppConfig, true>;

  private readonly logger = new Logger(AppThrottlerGuard.name);
  /** When the fallback last wrote a line, and how many requests it has covered since. */
  private lastForwardedWarningAt = 0;
  private unforwardedSinceWarning = 0;

  /**
   * The address this request's budget is spent from. Reads
   * `Record<string, unknown>` because that is the shape the base guard hands over.
   */
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const hops = this.appConfig?.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0;
    // Nothing declared: the connecting address, counted exactly as the stock guard
    // counts it. Delegating rather than re-reading `req.ip` is what makes that a
    // statement about this line rather than a copy that could drift from it.
    if (hops < 1) return super.getTracker(req);

    const header = (req.headers as IncomingHttpHeaders | undefined)?.['x-forwarded-for'];
    const forwarded = trustedForwardedIp(header, hops);
    if (forwarded) return forwarded;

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
    const seen = forwardedChain(header).length;
    this.logger.warn(
      `TRUSTED_PROXY_HOPS is ${hops}, but the request carried ${seen} X-Forwarded-For ` +
        `${seen === 1 ? 'address' : 'addresses'}: rate limits charged to the connecting ` +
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
