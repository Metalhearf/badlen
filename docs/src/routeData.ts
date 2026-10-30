import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * Where the title in the header takes a reader: the documentation's first page. Starlight
 * links the locale root (`getSiteTitleHref`, `utils/routing/data.ts`), which here holds no
 * page and only redirects to the introduction; this skips the redirect.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const { locale } = context.locals.starlightRoute;
  context.locals.starlightRoute.siteTitleHref = locale
    ? `/${locale}/introduction/`
    : '/introduction/';
});
