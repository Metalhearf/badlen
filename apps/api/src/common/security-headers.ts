import type { RequestHandler } from 'express';
import { isApiPath } from '../static/spa';

// Sent on everything this process serves, API and app alike (one origin, see static/spa.ts).
// No `Strict-Transport-Security` and no `upgrade-insecure-requests`: either would lock out a
// self-host reached over plain HTTP.

/**
 * Inline styles carry computed values (chart geometry, widths, colours). `img-src data:` is the
 * 2FA QR code and the chart PNG export; `font-src data:` is Vite's inlined font subsets.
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
 * Installed first in main.ts: the body parsers' 413 and 400 skip every middleware mounted after
 * them. security-headers.test.ts pins the order.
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
