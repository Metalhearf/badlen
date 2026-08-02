import type { RequestHandler } from 'express';

/**
 * The response headers this process sends on everything it serves, the API's JSON and
 * the compiled app alike. They sit here rather than in a web server because there is
 * no web server: one container serves both halves off one origin (see static/spa.ts),
 * so this is the only place they can come from.
 *
 * Three of them restrict nothing this app does:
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
 * The fourth, `Content-Security-Policy`, is the one that can break the app rather than
 * merely restrict it, so its reasoning sits with the policy itself, below.
 *
 * Deliberately absent: `Strict-Transport-Security`. It orders the browser to refuse
 * plain HTTP for the host, and it sticks for its max-age, which locks a self-hoster
 * out of an instance he reaches over HTTP on his own network with no obvious way
 * back. This project's defaults serve the person installing it on his own machine, so
 * that one belongs behind an explicit opt-in or in the reverse proxy the operator
 * chose to terminate TLS with, not in the process's own defaults.
 */
/**
 * The content security policy, directive by directive.
 *
 * The whole app is served from its own origin, so `default-src 'self'` is the base and
 * most of what follows is spelling out the directives that do not inherit from it. Two
 * of them deserve their reasoning written down:
 *
 *   - `script-src 'self'` is the valuable one, and it costs nothing: the built
 *     index.html carries no inline script (vite-plugin-pwa registers the service
 *     worker from its own /registerSW.js file), there is no
 *     `dangerouslySetInnerHTML` anywhere, and nothing evals. So an injected <script>,
 *     inline or from another host, does not run.
 *   - `style-src` has to allow inline styles, because 52 `style={{...}}` attributes
 *     across 22 components set computed values (chart geometry, progress widths,
 *     category colours) that no stylesheet can hold. Rewriting all 52 to reach the
 *     stricter value would be a large refactor for a much smaller prize: an attacker
 *     who can only inject CSS can restyle a page, not run code or read data. The
 *     trade keeps the part worth having.
 *
 * `img-src` allows `data:` for the two places that need it: the 2FA enrolment QR code
 * (a PNG data URL minted by the API) and the budget chart's PNG export, which
 * serialises the SVG through an Image. `font-src` allows it for a build detail found
 * by running the policy in a browser rather than by reading the source: Vite inlines
 * any asset under 4 KB, and nine of the font subsets the app ships are smaller than
 * that, so they arrive as `data:` URLs inside the stylesheet. Refusing them silently
 * drops those subsets, which is exactly the kind of failure a policy must not
 * introduce. `worker-src` and `manifest-src` are the PWA:
 * the service worker and the web manifest are both same-origin files, and the worker
 * inherits this policy from its own response, which is what keeps its
 * `importScripts` of the workbox runtime working.
 *
 * `frame-ancestors 'none'` says again what X-Frame-Options says, for browsers that
 * prefer the newer spelling; both are cheap. There is no `upgrade-insecure-requests`
 * and no `report-uri`: the first would fight a plain-HTTP self-host for nothing, since
 * every URL in the app is relative, and the second needs an endpoint nobody runs.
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
 * Sets the headers above on every response. Installed first in main.ts, ahead of the
 * body parsers, the static handler and the Nest router, so it covers the app shell,
 * the assets, the API's answers and its errors, including the ones thrown before any
 * route runs.
 *
 * The body parsers are the part of that order worth stating, because they are the
 * only thing in the chain that refuses a request on its own: `useBodyParser` mounts
 * express's json and urlencoded middleware at the point it is called, and a body over
 * the 25 MB limit or one that is not the JSON it claims to be is refused inside that
 * middleware, which hands the error straight to Nest's error handler. That jump skips
 * every ordinary middleware mounted after the parser, so registered under them this
 * one was skipped too and the 413 and the 400 went out with no header at all, on
 * exactly the routes that carry the largest bodies in the product (the import and the
 * restore). The order is pinned in security-headers.test.ts, in both directions.
 */
export function securityHeaders(): RequestHandler {
  const entries = Object.entries(SECURITY_HEADERS);
  return (_req, res, next) => {
    for (const [name, value] of entries) res.setHeader(name, value);
    next();
  };
}
