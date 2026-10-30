/**
 * The link preview both sites point at. `site/src/share.ts` draws it into the front page's
 * build; the documentation, on an origin of its own, names it by its full address.
 *
 * 1200x630 clears every crop: Open Graph asks 1.91:1 and at least 600x315, X's
 * `summary_large_image` 2:1 and at least 300x157, LinkedIn 1200x627.
 */
export type Lang = 'en' | 'fr';

/** The front page's first two lines, which the card also draws. */
export const TAGLINE: Record<Lang, { category: string; title: string }> = {
  en: { category: 'Personal wealth manager', title: 'Your whole estate, at a single glance.' },
  fr: {
    category: 'Gestionnaire de patrimoine personnel',
    title: 'Tout votre patrimoine, d’un seul regard.',
  },
};

export function shareCard(lang: Lang) {
  return {
    src: `https://badlen.fr/og/${lang}.png`,
    // Everything the drawing says in words.
    alt: `Badlen.fr. ${TAGLINE[lang].category}. ${TAGLINE[lang].title}`,
    width: 1200,
    height: 630,
  };
}
