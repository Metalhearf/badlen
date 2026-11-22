// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { cspHashes } from '@badlen/brand/cspHashes';
import { errorPages } from '@badlen/brand/errorPages';
import { fonts } from '@badlen/brand/fonts';
import { sitemapRoot } from '@badlen/brand/sitemapRoot';
import { thirdPartyLicenses } from '@badlen/brand/thirdPartyLicenses';
import { llmsTxt } from './src/llmsTxt';
import { shareCards } from './src/share';

// The front page of badlen.fr and its few pages beside it: English at the root, French
// under /fr/. The documentation is a site of its own (docs/, docs.badlen.fr), and so is
// the demonstration (apps/demo, demo.badlen.fr).
export default defineConfig({
  // The origin the site is published under, for the sitemap, the canonical addresses and
  // the `hreflang` pairs (`src/layouts/Site.astro`).
  site: 'https://badlen.fr',
  // The strategy Starlight sets, which this site was drawn under while it shared the
  // documentation's build: a scope written as a class travels with the `class` a parent
  // hands a child component (`TopBar.astro`'s `bar__ctl`), where an attribute does not.
  scopedStyleStrategy: 'where',
  fonts,
  integrations: [
    // The press kit's two pages are MDX, for the drawn parts between their paragraphs.
    mdx(),
    // The error pages and the bank's way back say `noindex` and are kept out of the sitemap.
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en', fr: 'fr' } },
      filter: (page) => !/\/(404|bank-return|retour-banque)\/$/.test(page),
    }),
    errorPages(),
    // After the sitemap it copies.
    sitemapRoot(),
    thirdPartyLicenses(),
    // The link preview of both sites, drawn into the output the tags already point at.
    shareCards(),
    // After the sitemap it is written from (`src/llmsTxt.ts`).
    llmsTxt(),
    cspHashes(),
  ],
  // Tailwind 4 as a Vite plugin, as `astro add tailwind` wires it. Only
  // `src/styles/glass.css` asks for it.
  vite: { plugins: [tailwindcss()] },
});
