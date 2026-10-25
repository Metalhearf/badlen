import type { StarlightRouteData } from '@astrojs/starlight/route-data';

// Imported, not read at run time: a path relative to this module would resolve against the
// bundle's directory after the build moves it.
import pkg from '../../package.json';

/**
 * What this site is, as schema.org JSON-LD in the head.
 *
 * Nothing is asserted that the repository does not carry: programs read structured data
 * unchecked, so no rating, review, download count, author or publication date. The licence
 * and repository come from `package.json`; title and description from the page. Only the
 * category and `Linux` (`docs/install/requirements.md`) are written out.
 */
/** `git+https://github.com/…​.git` as `package.json` spells it, as an address to open. */
const repository = pkg.repository?.url?.replace(/^git\+/, '').replace(/\.git$/, '');

if (!pkg.license || !repository) {
  throw new Error(
    'The repository package.json no longer carries both `license` and `repository.url`; ' +
      'the front page describes the software from those two fields and would ship silently ' +
      'without them.',
  );
}

/** One image, in the shape every schema.org type below takes it. */
interface Picture {
  url: URL;
  alt: string;
}

/**
 * The front page's subject: the software, named, classed, its platform, price, licence and
 * source. `Badlen` written out: `package.json` holds the lowercase npm name.
 */
export function softwareApplication(page: {
  lang: 'en' | 'fr';
  url: URL;
  description: string;
  image: Picture;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Badlen',
    description: page.description,
    url: page.url.href,
    inLanguage: page.lang,
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'Linux',
    license: `https://spdx.org/licenses/${pkg.license}.html`,
    // `sameAs`, not `codeRepository`, which belongs to `SoftwareSourceCode` and warns here.
    sameAs: repository,
    isAccessibleForFree: true,
    // No price asked; the currency is required beside one.
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    image: { '@type': 'ImageObject', url: page.image.url.href, caption: page.image.alt },
  };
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
