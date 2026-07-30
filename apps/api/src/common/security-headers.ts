import type { RequestHandler } from 'express';

/**
 * The response headers this process sends on everything it serves, the API's JSON and
 * the compiled app alike. They sit here rather than in a web server because there is
 * no web server: one container serves both halves off one origin (see static/spa.ts),
 * so this is the only place they can come from.
 *
 * Three of them, and each restricts nothing this app does:
 *
 *   - `X-Content-Type-Options: nosniff` stops a browser from second-guessing the
 *     Content-Type. Every response here is typed correctly by express.static or by
 *     Nest, so nothing depends on sniffing.
 *   - `X-Frame-Options: DENY` refuses framing outright. The app never frames itself,
 *     so the weaker SAMEORIGIN would buy nothing, and a wealth manager has no reason
 *     to be embeddable: framed, its interface can be used to dress up a click the
 *     reader thinks he is making somewhere else.
 *   - `Referrer-Policy: no-referrer` keeps the instance address out of other people's
 *     logs. This matters more for a self-hosted app than for a public one: the
 *     address is often a private hostname, a LAN address or a personal domain, and
 *     the one outbound link in the interface (the project's repository) has no
 *     business carrying it. `same-origin` would leak just as little outward; the
 *     stricter value is chosen because nothing here reads Referer at all, so there
 *     is nothing to keep working.
 *
 * Deliberately absent: `Strict-Transport-Security`. It orders the browser to refuse
 * plain HTTP for the host, and it sticks for its max-age, which locks a self-hoster
 * out of an instance he reaches over HTTP on his own network with no obvious way
 * back. This project's defaults serve the person installing it on his own machine, so
 * that one belongs behind an explicit opt-in or in the reverse proxy the operator
 * chose to terminate TLS with, not in the process's own defaults.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

/**
 * Sets the headers above on every response. Installed first in main.ts, ahead of the
 * static handler and the Nest router, so it covers the app shell, the assets, the
 * API's answers and its errors, including the ones thrown before any route runs.
 */
export function securityHeaders(): RequestHandler {
  const entries = Object.entries(SECURITY_HEADERS);
  return (_req, res, next) => {
    for (const [name, value] of entries) res.setHeader(name, value);
    next();
  };
}
