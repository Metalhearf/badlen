import type { RequestHandler } from 'express';

/**
 * The response headers this process sends on everything it serves, the API's JSON and
 * the compiled app alike. They sit here rather than in a web server because there is no
 * web server: one container serves both halves off one origin (see static/spa.ts).
 *
 * Three of them restrict nothing this app does: nothing depends on content sniffing, the
 * app never frames itself, and nothing reads Referer, so `no-referrer` keeps a
 * self-hosted instance's address, often a private hostname, out of other people's logs.
 *
 * Deliberately absent: `Strict-Transport-Security`. It sticks for its max-age, which
 * locks a self-hoster out of an instance reached over plain HTTP on their own network.
 * It belongs behind an opt-in or in the reverse proxy that terminates TLS.
 */
/**
 * The content security policy. The whole app is served from its own origin, so
 * `default-src 'self'` is the base and most of the rest spells out what does not inherit
 * from it.
 *
 * `script-src 'self'` is the valuable directive and costs nothing: the built index.html
 * carries no inline script, nothing uses `dangerouslySetInnerHTML` and nothing evals.
 *
 * `style-src` has to allow inline styles, because the components set computed values
 * (chart geometry, progress widths, category colours) no stylesheet can hold. An
 * attacker who can only inject CSS can restyle a page, not run code or read data.
 *
 * `img-src` allows `data:` for the 2FA enrolment QR code and the budget chart's PNG
 * export. `font-src` allows it because Vite inlines any asset under 4 KB and several
 * font subsets arrive as `data:` URLs inside the stylesheet; refusing them drops those
 * subsets silently. `worker-src` and `manifest-src` are the PWA, and the worker inherits
 * this policy from its own response, which keeps its `importScripts` of workbox working.
 *
 * No `upgrade-insecure-requests`, which would fight a plain-HTTP self-host for nothing
 * since every URL in the app is relative, and no `report-uri`, which needs an endpoint
 * nobody runs.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
};

/**
 * Sets the headers above on every response. Installed first in main.ts, ahead of the body
 * parsers, the static handler and the Nest router.
 *
 * The body parsers are the part of that order worth stating: they are the only thing in
 * the chain that refuses a request on its own, and an oversized or malformed body is
 * refused inside that middleware, which hands the error straight to Nest and skips every
 * ordinary middleware mounted after it. Registered under them, this one would leave the
 * 413 and the 400 with no header at all, on the routes carrying the largest bodies.
 * security-headers.test.ts pins the order in both directions.
 */
export function securityHeaders(): RequestHandler {
  const entries = Object.entries(SECURITY_HEADERS);
  return (_req, res, next) => {
    for (const [name, value] of entries) res.setHeader(name, value);
    next();
  };
}
