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
 * Resolves the locale from the explicit `lang` query parameter first, then from
 * `Accept-Language`, then from the default.
 *
 * Which of the two sources carries the reader's own language is the opposite of what
 * their names suggest.
 *
 * `?lang=` is not what the web app sends. It goes out on three calls, `/analytics`,
 * `/analytics/performance` and `/insights`, and on nothing else, and it could not go
 * out everywhere: four routes bind their query to a DTO, and the global pipe runs with
 * whitelist and forbidNonWhitelisted (`main.ts`), so on the two whose DTO does not
 * declare `lang` the request is answered 400 naming the property rather than served,
 * which is what `budget.controller.ts` says in as many words. On every other route
 * nothing validates the query string, so the parameter is honoured here whether or not
 * the handler itself declares one.
 *
 * `Accept-Language` is therefore what carries the language on every other call from
 * the app, and it is not the browser's own guess: `apps/web/src/lib/api.ts` sets the
 * header from the stored language preference on every request, deliberately, because
 * the language on screen beats whatever the browser was configured with. A guess is
 * what arrives from a caller that is not the app (a script, an MCP client, a bare
 * browser request), and that is the case the explicit parameter is still read first
 * for.
 *
 * Which is why no handler resolves the language for itself any more. Five of them used
 * to, off a bare `@Query('lang')` narrowed by a second `toLocale` living in
 * `common/locale.ts`, and that read the parameter and stopped: a request carrying only
 * the header fell through to French. On `/recommendations` and `/v1/insights`, where
 * nothing sends the parameter, that meant the whole of the advice page and the whole of
 * the programmatic insight set came out in French for an English reader, both languages
 * of the copy sitting unused a file away. `currentLocale()` is now the single answer,
 * here and in the services, and the duplicate narrowing function is gone.
 */
export function localeContext() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fromQuery = typeof req.query?.lang === 'string' ? req.query.lang : undefined;
    const header = req.headers['accept-language'];
    const fromHeader = typeof header === 'string' ? header.split(',')[0] : undefined;
    store.run(toLocale(fromQuery ?? fromHeader), () => next());
  };
}
