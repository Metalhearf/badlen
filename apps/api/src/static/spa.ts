import { existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import express from 'express';
import type { RequestHandler } from 'express';

/**
 * Serves the compiled SPA (`apps/web/dist`) from the API process, so the whole app
 * is one container and one origin. All a web server in front would add is the SPA
 * fallback and the no-cache header below, and a proxy hop to reach the API.
 *
 * Two properties matter and are covered by spa.test.ts:
 *
 *   - the fallback cannot swallow the API. Every Nest route lives under the `api`
 *     global prefix, and the handler returns to the router untouched for `/api`
 *     and `/api/...`, so an unknown API path still gets the API's own 404 rather
 *     than index.html with a 200. `/apidocs` is not `/api`, hence the exact test
 *     rather than a `startsWith('/api')`.
 *   - the service worker is never cached. A stale `sw.js` pins a browser to an old
 *     build for as long as its cache lives, which is the one caching mistake a PWA
 *     cannot recover from on its own.
 *
 * Running as plain middleware, ahead of the Nest router, is what lets a page load be
 * answered without cookie-parsing and an async locale context being opened once per
 * file: both are mounted after this handler in main.ts, and a file served here never
 * reaches them.
 *
 * What it does not buy is sparing those files a rate limit, and the reading it invites
 * is worth denying twice over. The global tier is 300 a minute per route per caller
 * address, not one budget an address spends across the API, so a page load never had
 * an API call's budget to compete for. And an asset would not be counted without this
 * handler either: a guard only runs on a route that matched, an asset path matches no
 * Nest route, so it would reach the express 404 unmetered. spa.test.ts fires a whole
 * global budget and one more at an asset, with this middleware and without it, and
 * sees no 429 either way while the same run proves the guard is live on a real route.
 */

/** Entry points the browser re-reads to discover a new build. */
const NEVER_CACHE = new Set(['/index.html', '/sw.js', '/registerSW.js']);

/** Everything under /assets/ is content-hashed by Vite, so it can be cached forever. */
const IMMUTABLE_PREFIX = '/assets/';
const ONE_YEAR_SECONDS = 31_536_000;

/** True for the API's own paths, which must reach the Nest router untouched. */
export function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/');
}

/**
 * Where the built SPA lives. In the container the runtime image copies it next to
 * the compiled API (`/app/dist/main.js` + `/app/public`); `WEB_DIST` overrides that
 * for anyone running the API straight from a checkout. Returns null when there is
 * nothing to serve, which is the normal case in development: the Vite dev server on
 * :5173 owns the SPA then, and proxies /api here.
 */
export function resolveWebRoot(dir: string, override?: string): string | null {
  const root = override ? resolve(override) : resolve(dir, '../public');
  return existsSync(join(root, 'index.html')) ? root : null;
}

export function spaHandler(root: string): RequestHandler {
  const serveFile = express.static(root, {
    // The fallback below is the only thing that serves index.html, so a directory
    // request and an unknown route take the same path.
    index: false,
    setHeaders: (res, filePath) => {
      const urlPath = `/${relative(root, filePath).split(sep).join('/')}`;
      if (NEVER_CACHE.has(urlPath)) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (urlPath.startsWith(IMMUTABLE_PREFIX)) {
        res.setHeader('Cache-Control', `public, max-age=${ONE_YEAR_SECONDS}, immutable`);
      }
    },
  });

  return (req, res, next) => {
    if (isApiPath(req.path)) {
      next();
      return;
    }
    serveFile(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      // No such file: hand the route to the client router. Only for reads, so a
      // stray POST to an unknown path still gets a 404 instead of the app shell.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      // `root` plus a relative name, not the joined absolute path: `send` refuses any
      // path with a dot-prefixed segment, and with an absolute path it tests the whole
      // thing. A checkout under ~/.local or a worktree under ~/.something would then
      // 404 every client route while still serving /index.html directly. Given a root,
      // the rule only applies to what comes after it.
      res.sendFile('index.html', { root }, (sendErr) => {
        if (sendErr) next(sendErr);
      });
    });
  };
}
