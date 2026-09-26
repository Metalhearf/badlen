import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LOCALE, toLocale, type Locale } from '@badlen/shared';

/**
 * The language of the request being served.
 *
 * Error messages are thrown deep inside services, and threading a locale through every
 * signature to render one sentence would touch every method for no gain. The middleware
 * below opens an async context and `currentLocale()` reads it wherever the throw happens;
 * outside a request it falls back to the default, which is what a log line wants.
 *
 * Anything composing a whole response still takes its locale as an explicit parameter:
 * that is data rather than an incident, and being explicit keeps it testable.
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
 * Resolves the locale from the explicit `lang` query parameter first, then from
 * `Accept-Language`, then from the default.
 *
 * `?lang=` is not what the web app sends, and it could not be: the global pipe runs with
 * whitelist and forbidNonWhitelisted, so a route binding its query to a DTO that does not
 * declare `lang` answers 400 rather than serving. It is read first for the callers that
 * are not the app: a script, an MCP client, a bare browser request.
 *
 * `Accept-Language` is what the app sends, from the stored language preference and not
 * from the browser's own guess, because the language on screen beats whatever the browser
 * was configured with.
 *
 * No handler resolves the language for itself: a `@Query('lang')` read stops at the
 * parameter, so a request carrying only the header falls through to the default and a
 * whole page comes out in the wrong language.
 */
export function localeContext() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fromQuery = typeof req.query?.lang === 'string' ? req.query.lang : undefined;
    const header = req.headers['accept-language'];
    const fromHeader = typeof header === 'string' ? header.split(',')[0] : undefined;
    store.run(toLocale(fromQuery ?? fromHeader), () => next());
  };
}
