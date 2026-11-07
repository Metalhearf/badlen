import type { RequestHandler } from 'express';
import { isApiPath } from '../static/spa';

/**
 * The response headers this process sends on everything it serves, API and app alike:
 * one container serves both off one origin (see static/spa.ts), with no web server.
 *
 * Deliberately absent: `Strict-Transport-Security`. It sticks for its max-age, which
 * locks a self-hoster out of an instance reached over plain HTTP on their own network.
 */
/**
 * The content security policy.
 *
 * `style-src` allows inline styles because components set computed values (chart
 * geometry, progress widths, category colours) no stylesheet can hold.
 *
 * `img-src data:` is the 2FA QR code and the budget chart's PNG export. `font-src data:`
 * because Vite inlines font subsets under 4 KB into the stylesheet; refusing them drops
 * those subsets silently. The service worker inherits this policy from its own response,
 * which keeps its `importScripts` of workbox working.
 *
 * No `upgrade-insecure-requests`: it would fight a plain-HTTP self-host.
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
 * parsers: those refuse an oversized or malformed body by handing the error straight to
 * Nest, skipping every middleware mounted after them, so the 413 and 400 would carry no
 * header. security-headers.test.ts pins the order.
 */
export function securityHeaders(): RequestHandler {
  const entries = Object.entries(SECURITY_HEADERS);
  return (req, res, next) => {
    for (const [name, value] of entries) res.setHeader(name, value);
    // Every API answer is one reader's: a shared cache in front must never hand it to another.
    if (isApiPath(req.path)) res.setHeader('Cache-Control', 'no-store');
    next();
  };
}
