import { Injectable, SetMetadata, applyDecorators } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ThrottlerLimitDetail, ThrottlerModuleOptions } from '@nestjs/throttler';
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
 * happened and how long the wait is, in the language of the request.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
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
