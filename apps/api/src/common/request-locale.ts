import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LOCALE, toLocale, type Locale } from '@badlen/shared';

/**
 * The language of the request being served.
 *
 * Error messages are thrown deep inside services, and threading a locale through
 * every signature just to render one sentence would touch every method for no
 * gain. Instead the middleware below opens an async context for the request and
 * `currentLocale()` reads it wherever the throw happens. Outside a request (cron
 * jobs, bootstrap) it falls back to the default, which is what a log line wants.
 *
 * Anything that composes a whole *response* (insight cards, advice, category
 * labels) still takes its locale as an explicit parameter: that is data, not an
 * incident, and being explicit keeps it testable.
 */
const store = new AsyncLocalStorage<Locale>();

export function currentLocale(): Locale {
  return store.getStore() ?? DEFAULT_LOCALE;
}

/** Runs `fn` as if it were serving a request in `locale`. Used by tests. */
export function runWithLocale<T>(locale: Locale, fn: () => T): T {
  return store.run(locale, fn);
}

/**
 * Resolves the locale from the explicit `lang` query parameter first (the web app
 * sends it, and it reflects the preference the reader chose) then from
 * `Accept-Language` (the browser's own guess).
 */
export function localeContext() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fromQuery = typeof req.query?.lang === 'string' ? req.query.lang : undefined;
    const header = req.headers['accept-language'];
    const fromHeader = typeof header === 'string' ? header.split(',')[0] : undefined;
    store.run(toLocale(fromQuery ?? fromHeader), () => next());
  };
}
