import { existsSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import express from 'express';
import type { RequestHandler } from 'express';

/**
 * Serves the compiled SPA (`apps/web/dist`) from the API process: one container, one
 * origin. spa.test.ts covers the two properties that matter:
 *
 *   - the fallback cannot swallow the API: `/api` and `/api/...` go to the router
 *     untouched, so an unknown API path gets the API's 404. `/apidocs` is not `/api`.
 *   - the service worker is never cached: a stale `sw.js` pins a browser to an old build.
 *
 * Plain middleware ahead of the Nest router, so a page load opens no cookie parsing or
 * locale context per file.
 */

/** Entry points the browser re-reads to discover a new build. */
const NEVER_CACHE = new Set(['/index.html', '/sw.js', '/registerSW.js']);

/** Everything under /assets/ is content-hashed by Vite, so it can be cached forever. */
const IMMUTABLE_PREFIX = '/assets/';
const ONE_YEAR_SECONDS = 31_536_000;

/** The address of the page a share link opens; web's route of the same name. */
const SHARED_PAGE_PATH = '/lien';

/** True for the API's own paths, which must reach the Nest router untouched. Case-blind, as that router is. */
export function isApiPath(path: string): boolean {
  return /^\/api(\/|$)/i.test(path);
}

/**
 * Where the built SPA lives: next to the compiled API in the container, or `WEB_DIST` from
 * a checkout. Null in development, where Vite on :5173 serves it and proxies /api here.
 */
export function resolveWebRoot(dir: string, override?: string): string | null {
  const root = override ? resolve(override) : resolve(dir, '../public');
  return existsSync(join(root, 'index.html')) ? root : null;
}

export function spaHandler(root: string): RequestHandler {
  // The Brotli copies the web build wrote beside its assets (apps/web/vite.config.ts).
  const assetDir = join(root, IMMUTABLE_PREFIX);
  const brotli = new Set(
    existsSync(assetDir)
      ? readdirSync(assetDir)
          .filter((name) => name.endsWith('.br'))
          .map((name) => `${IMMUTABLE_PREFIX}${name.slice(0, -'.br'.length)}`)
      : [],
  );
  const serveFile = express.static(root, {
    // Only the fallback serves index.html.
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
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      brotli.has(req.path) &&
      req.acceptsEncodings('br')
    ) {
      // `compression` leaves an encoded body alone, and `send` keeps a type already set.
      res.setHeader('Content-Encoding', 'br');
      res.vary('Accept-Encoding');
      res.type(extname(req.path));
      req.url = `${req.path}.br`;
    }
    serveFile(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      // Only reads fall back to the app shell; a stray POST still gets a 404.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      // A shared estate's page: no search engine keeps it, whatever the script later says.
      if (req.path === SHARED_PAGE_PATH) res.setHeader('X-Robots-Tag', 'noindex');
      // `root` plus a relative name: `send` refuses any dot-prefixed segment of an absolute
      // path, so a checkout under ~/.something would 404 every client route.
      res.sendFile('index.html', { root }, (sendErr) => {
        if (sendErr) next(sendErr);
      });
    });
  };
}
