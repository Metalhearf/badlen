import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * Where the title in the header takes a reader: the documentation's first page. Starlight
 * links the locale root (`getSiteTitleHref`, `utils/routing/data.ts`), which here is the
 * product's front page; the way back there is its own link
 * (src/components/docs/SocialIcons.astro). The introduction directly, not `/docs/` and
 * its redirect.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const { locale } = context.locals.starlightRoute;
  context.locals.starlightRoute.siteTitleHref = locale
    ? `/${locale}/docs/introduction/`
    : '/docs/introduction/';
});
