/**
 * The two pictures behind the first screen's panel, each in the mode it is drawn for.
 *
 * Shared by `Hero.astro`, which draws both and hides one, and by `HomePage.astro`, which
 * hands `Boot.astro` the preload of each so the reader fetches only the pair they see.
 */
import { getImage } from 'astro:assets';
import type { Lang } from './copy';
import categoriesEn from '../../../docs/showcase/en/patrimoine-categories.webp';
import categoriesFr from '../../../docs/showcase/fr/patrimoine-categories.webp';
import performanceEn from '../../../docs/showcase/en/performance-investissements.webp';
import performanceFr from '../../../docs/showcase/fr/performance-investissements.webp';
import categoriesEnLight from '../../../docs/showcase/en-light/patrimoine-categories.webp';
import categoriesFrLight from '../../../docs/showcase/fr-light/patrimoine-categories.webp';
import performanceEnLight from '../../../docs/showcase/en-light/performance-investissements.webp';
import performanceFrLight from '../../../docs/showcase/fr-light/performance-investissements.webp';

export const deck = {
  fr: {
    back: { light: performanceFrLight, dark: performanceFr, width: 600 },
    mid: { light: categoriesFrLight, dark: categoriesFr, width: 680 },
  },
  en: {
    back: { light: performanceEnLight, dark: performanceEn, width: 600 },
    mid: { light: categoriesEnLight, dark: categoriesEn, width: 680 },
  },
};

export type DeckPreloads = Record<'light' | 'dark', { srcset: string; sizes: string }[]>;

export async function deckPreloads(lang: Lang): Promise<DeckPreloads> {
  const of = (theme: 'light' | 'dark') =>
    Promise.all(
      [deck[lang].back, deck[lang].mid].map(async (pane) => {
        // `Screen.astro`'s widths and sizes, exactly: a preload that differs is a second download.
        const sizes = `(max-width: ${pane.width}px) 100vw, ${pane.width}px`;
        const widths = [Math.round(pane.width / 2), pane.width, pane.width * 2];
        const image = await getImage({ src: pane[theme], widths, sizes });
        return { srcset: image.srcSet.attribute, sizes };
      }),
    );
  return { light: await of('light'), dark: await of('dark') };
}
