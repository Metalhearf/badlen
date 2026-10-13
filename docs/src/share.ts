import { getImage } from 'astro:assets';

import { WINDOWS, type ScreenLang } from './screens';

/**
 * The picture a network draws beside this site's address when somebody pastes it.
 *
 * ## The box
 *
 * 1200x630 is the one size that clears every box the networks crop to: Open Graph's own
 * guidance asks for 1.91:1 and at least 600x315, X's `summary_large_image` for 2:1 and at
 * least 300x157, and LinkedIn for 1200x627. A larger file is only downscaled on the way to
 * the same box, and a smaller one is refused by the first of the three.
 *
 * ## What is in it
 *
 * The running product, not a mark on a flat ground: `WINDOWS.dashboard` is the capture
 * `tools/showcase.mjs` takes of the overview screen, and the set exists in both languages,
 * so a French address can announce the French interface the way `hreflang` already
 * announces the French page. `docs/screenshots/dashboard.png` was the other candidate and
 * is English only, which would have left half the site advertising the other half.
 *
 * Cropped from the top, for the reason `Screen.astro` crops from the top: a 3:2 window
 * squeezed into 1.91:1 has to lose a band, and the band worth keeping holds the net-worth
 * figure, its curve and the allocation ring. What goes is the start of the spending card.
 *
 * ## PNG, from a WebP
 *
 * The source is WebP and the card is not. Every network reads PNG; WebP is read by most of
 * them and by not all of the messaging clients that draw these cards, and a card nobody
 * can decode is the same as no card. 200 kB of interface text, well inside every limit.
 */
const ALT: Record<ScreenLang, string> = {
  en: 'The Badlen overview screen: net worth over a year above its curve, with the allocation by asset class beside it.',
  fr: 'L’écran Synthèse de Badlen : le patrimoine net sur un an au-dessus de sa courbe, avec l’allocation par classe d’actifs à côté.',
};

export async function shareCard(lang: ScreenLang) {
  const image = await getImage({
    src: WINDOWS.dashboard[lang],
    width: 1200,
    height: 630,
    position: 'top',
    format: 'png',
  });
  return { src: image.src, alt: ALT[lang], width: 1200, height: 630 };
}
