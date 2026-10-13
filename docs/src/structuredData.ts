import type { StarlightRouteData } from '@astrojs/starlight/route-data';

// The repository's own manifest, one level above this Astro project, imported rather than
// read at run time: the bundler inlines it, and a `readFileSync` on a path relative to this
// module resolves against the bundle's own directory once the build has moved it.
import pkg from '../../package.json';

/**
 * What this site is, said again in the one vocabulary a machine reads: schema.org, as
 * JSON-LD in the head.
 *
 * ## The rule every value here is held to
 *
 * Nothing is asserted that the repository does not already carry. A structured datum is
 * read by programs that do not check it, so a wrong one travels further than a wrong
 * sentence and is corrected by nobody. That rules out the fields this vocabulary offers
 * and this project has no evidence for -- a rating, a review, a download count, an author,
 * a publication date -- and they are absent rather than estimated.
 *
 * ## And why the values are read rather than typed
 *
 * The licence and the repository come out of the repository's own `package.json`, the same
 * file `pnpm` reads, because a licence copied into a second file is a licence that will
 * disagree with the first one the day it changes. The page's own title and description are
 * passed in by the page, so the card, the search result and the structured data cannot say
 * three different things about one page.
 *
 * What is left written out is two words of classification -- the schema.org category and
 * the operating system -- which no file of this repository holds in a machine-readable
 * form. `docs/install/requirements.md` is where `Linux` comes from: any 64-bit Linux host
 * that runs Docker, and no other system.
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
 * The front page's subject: the software, and the six things about it a reader is owed
 * before installing anything -- what it is called, what kind of thing it is, what it runs
 * on, what it costs, what licence it is under, and where its source is.
 *
 * `Badlen` is written out because `package.json` holds the package name, which is
 * lowercase by npm convention and is not the product's own spelling. It is a proper noun
 * rather than a datum that drifts.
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
    // The repository, as `sameAs` and not as `codeRepository`: that one belongs to
    // `SoftwareSourceCode` and validator.schema.org warns on it here. The GitHub page is
    // another authoritative page for this same software, which is what `sameAs` is for.
    sameAs: repository,
    isAccessibleForFree: true,
    // Free as in no price asked, which is the whole of what `offers` says here. The
    // currency is required beside a price and says nothing more than that the zero is a
    // zero of money.
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    image: { '@type': 'ImageObject', url: page.image.url.href, caption: page.image.alt },
  };
}

/**
 * A documentation page: the article, and the path through the sidebar that reaches it.
 *
 * `TechArticle` rather than `Article`, which is what these pages are: procedures and
 * reference for somebody operating the software. No `datePublished` and no `author`: the
 * repository records when a file changed, which is not when a page was published, and it
 * records who committed it, which is not who wrote it. Guessing either would be the kind
 * of claim this file exists to refuse.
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
 * The labels of the sidebar from its root down to the page being rendered.
 *
 * Read off the sidebar Starlight has already built rather than from a second list of
 * sections kept here: the sections, their order and their two languages are declared once,
 * in `astro.config.mjs`, and a breadcrumb written from anywhere else would be the copy
 * that goes stale when a page moves.
 *
 * Empty when the page is in no sidebar -- the two documentation error pages are rendered
 * through `StarlightPage` and belong to no section -- and the caller then emits no
 * breadcrumb rather than a one-step one.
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
