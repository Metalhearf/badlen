// Imported, not read at run time: a path relative to this module would resolve against the
// bundle's directory after the build moves it.
import pkg from '../../package.json';

/**
 * What the front page is, as schema.org JSON-LD in the head.
 *
 * Nothing is asserted that the repository does not carry: programs read structured data
 * unchecked, so no rating, review, download count, author or publication date. The licence
 * is the repository's own LICENSE file, whose address comes from `package.json`; title and description from the page. Only the
 * category and `Linux` (`docs/src/content/docs/install/requirements.md`) are written out.
 */
/** `git+https://github.com/…​.git` as `package.json` spells it, as an address to open. */
const repository = pkg.repository?.url?.replace(/^git\+/, '').replace(/\.git$/, '');

if (!repository) {
  throw new Error(
    'The repository package.json no longer carries `repository.url`; ' +
      'the front page describes the software from it and would ship silently without it.',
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
    license: `${repository}/blob/main/LICENSE`, // SPDX has no id for Apache 2.0 + Commons Clause
    // `sameAs`, not `codeRepository`, which belongs to `SoftwareSourceCode` and warns here.
    sameAs: repository,
    isAccessibleForFree: true,
    // No price asked; the currency is required beside one.
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    image: { '@type': 'ImageObject', url: page.image.url.href, caption: page.image.alt },
  };
}
