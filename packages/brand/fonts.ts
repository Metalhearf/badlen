import { fontProviders } from 'astro/config';

/**
 * Fonts served from each site, downloaded at build time into `_astro/fonts/`: a product
 * promising nothing leaves your machine asks no font service. The application's own
 * families (`apps/web/src/main.tsx`, `apps/web/src/index.css`), since both sites frame
 * screenshots of it: IBM Plex Sans for words and figures, JetBrains Mono for code. One variable file
 * each, `latin` only (English and French). `fonts` in each `astro.config.mjs`.
 */
export const fonts = [
  // Display, prose and labels.
  {
    provider: fontProviders.fontsource(),
    name: 'IBM Plex Sans',
    cssVariable: '--font-plex-sans',
    weights: ['100 700'],
    styles: ['normal'],
    subsets: ['latin'],
    fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
  },
  // Addresses and counters on the front page; code in the documentation.
  {
    provider: fontProviders.fontsource(),
    name: 'JetBrains Mono',
    cssVariable: '--font-jetbrains-mono',
    weights: ['100 800'],
    styles: ['normal'],
    subsets: ['latin'],
    fallbacks: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
  },
] satisfies NonNullable<import('astro').AstroUserConfig['fonts']>;
