import type { StarlightRouteData } from '@astrojs/starlight/route-data';

/**
 * What a documentation page is, as schema.org JSON-LD in the head. Nothing is asserted that
 * the repository does not carry: programs read structured data unchecked.
 */

/** One image, in the shape every schema.org type below takes it. */
interface Picture {
  url: URL;
  alt: string;
}

/**
 * A documentation page: a `TechArticle` (procedures and reference) and its sidebar path.
 * No `datePublished` or `author`: commits record neither.
 */
export function techArticle(page: {
  lang: string;
  url: URL;
  title: string;
  description?: string;
  image: Picture;
  trail: { label: string; href?: string }[];
}) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: page.title,
        ...(page.description ? { description: page.description } : {}),
        inLanguage: page.lang,
        url: page.url.href,
        mainEntityOfPage: page.url.href,
        image: { '@type': 'ImageObject', url: page.image.url.href, caption: page.image.alt },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: page.trail.map((step, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: step.label,
          ...(step.href ? { item: new URL(step.href, page.url).href } : {}),
        })),
      },
    ],
  };
}

type SidebarEntry = StarlightRouteData['sidebar'][number];

/**
 * The sidebar labels from the root down to the current page, read off Starlight's own
 * sidebar (sections are declared once, in `astro.config.mjs`). Empty for the error pages,
 * which then get no breadcrumb.
 */
export function sidebarTrail(entries: SidebarEntry[]): { label: string; href?: string }[] {
  for (const entry of entries) {
    if (entry.type === 'link') {
      if (entry.isCurrent) return [{ label: entry.label, href: entry.href }];
      continue;
    }
    const below = sidebarTrail(entry.entries);
    if (below.length > 0) return [{ label: entry.label }, ...below];
  }
  return [];
}
