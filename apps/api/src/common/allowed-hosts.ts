import { isIP } from 'node:net';
import { Logger } from '@nestjs/common';
import type { RequestHandler } from 'express';
import { msg } from './errors';

const logger = new Logger('AllowedHosts');
const LOGGED_MAX = 1_000;

const hostnameOf = (host: string) =>
  host
    .replace(/:\d*$/, '')
    .replace(/^\[(.*)\]$/, '$1')
    .replace(/\.$/, '')
    .toLowerCase();

/**
 * Refuses (421) a request addressed to a DNS name that is neither `PUBLIC_URL`'s nor one of
 * `ALLOWED_HOSTS`: a DNS-rebinding page sends its own name, and the cross-site guard would take
 * an `Origin` matching it. An address, or a name without a dot (`localhost`, a proxy's `app`
 * upstream), is no name a page on the internet can be served from, so it passes.
 */
export function allowedHosts(webOrigin: string, extra: readonly string[]): RequestHandler {
  const allowed = new Set([URL.parse(webOrigin)?.hostname ?? '', ...extra].map(hostnameOf));
  const logged = new Set<string>();
  return (req, res, next) => {
    const name = hostnameOf(req.headers.host ?? '');
    if (!name.includes('.') || isIP(name) || allowed.has(name)) return next();
    if (logged.size < LOGGED_MAX && !logged.has(name)) {
      logged.add(name);
      logger.warn(
        `Refused a request for ${JSON.stringify(name.slice(0, 253))}: add it to ALLOWED_HOSTS if it is yours`,
      );
    }
    res.status(421).json({ statusCode: 421, message: msg('request.hostNotAllowed') });
  };
}
