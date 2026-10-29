import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_LOCALE, toLocale, type Locale } from '@badlen/shared';

/**
 * The language of the request being served, read by `currentLocale()` wherever a service
 * throws. Outside a request it falls back to the default.
 */
const store = new AsyncLocalStorage<Locale>();

export function currentLocale(): Locale {
  return store.getStore() ?? DEFAULT_LOCALE;
}

/** The language a reader chose, for a message sent outside any request: the relay's night. */
export function storedLocale(user: { preferences: unknown }): Locale {
  return toLocale((user.preferences as { lang?: string } | null)?.lang);
}

/** Runs `fn` as if it were serving a request in `locale`. Used by tests. */
export function runWithLocale<T>(locale: Locale, fn: () => T): T {
  return store.run(locale, fn);
}

/**
 * Resolves the locale from the `lang` query parameter, then `Accept-Language`, then the
 * default.
 *
 * The web app sends the header, and `?lang=` only on a page the browser opens itself (the
 * letter's PDF): the global pipe's forbidNonWhitelisted answers 400 on a DTO that does not
 * declare it. The parameter is for scripts and MCP clients. No handler should read `@Query('lang')` itself, or a header-only request falls
 * through to the default.
 */
export function localeContext() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fromQuery = typeof req.query?.lang === 'string' ? req.query.lang : undefined;
    const header = req.headers['accept-language'];
    const fromHeader = typeof header === 'string' ? header.split(',')[0] : undefined;
    store.run(toLocale(fromQuery ?? fromHeader), () => next());
  };
}
