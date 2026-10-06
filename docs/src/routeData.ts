import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * Where the title in the header takes a reader: the documentation home, not the site root.
 *
 * Starlight computes that link as the locale root -- `/` in English, `/fr/` in French
 * (`getSiteTitleHref`, `utils/routing/data.ts`) -- because it assumes it owns the whole
 * site. Here it owns `/docs/` and `/fr/docs/`, and both locale roots are the product's
 * front page -- English at `/`, French at `/fr/`. So the computed link would take a reader
 * of the documentation out of the documentation, in whichever language they were reading
 * it.
 *
 * The documentation home is also where the link belongs on its own merits. The string it
 * is drawn under reads `Badlen Docs`, and a reader who clicks the name of a section
 * expects the front of that section.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const { locale } = context.locals.starlightRoute;
  context.locals.starlightRoute.siteTitleHref = locale ? `/${locale}/docs/` : '/docs/';
});
