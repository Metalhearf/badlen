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
 * The locale from `?lang=`, then `Accept-Language`, then the default. `?lang=` is for scripts and
 * pages the browser opens itself; a DTO not declaring it answers 400. Handlers read
 * `currentLocale()`, never the query, or a header-only request falls to the default.
 */
export function localeContext() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fromQuery = typeof req.query?.lang === 'string' ? req.query.lang : undefined;
    const header = req.headers['accept-language'];
    const fromHeader = typeof header === 'string' ? header.split(',')[0] : undefined;
    store.run(toLocale(fromQuery ?? fromHeader), () => next());
  };
}
