import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

/**
 * Where the title in the header takes a reader: the documentation's first page, not the
 * site root.
 *
 * Starlight computes that link as the locale root -- `/` in English, `/fr/` in French
 * (`getSiteTitleHref`, `utils/routing/data.ts`) -- because it assumes it owns the whole
 * site. Here it owns `/docs/` and `/fr/docs/`, and both locale roots are the product's
 * front page -- English at `/`, French at `/fr/`. So the computed link would take a reader
 * of the documentation out of the documentation, in whichever language they were reading
 * it. The way back to the front page is a link of its own, in the header beside the social
 * icons: see src/components/docs/SocialIcons.astro.
 *
 * The introduction and not `/docs/`, which would reach it through the redirect declared in
 * `astro.config.mjs` and cost a second request to arrive at the same page. The string the
 * link is drawn under reads `Badlen Docs`, and a reader who clicks the name of a section
 * expects the front of that section, which is the page the sidebar opens on.
 */
export const onRequest = defineRouteMiddleware((context) => {
  const { locale } = context.locals.starlightRoute;
  context.locals.starlightRoute.siteTitleHref = locale
    ? `/${locale}/docs/introduction/`
    : '/docs/introduction/';
});
