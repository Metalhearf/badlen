// @ts-check
import { readdirSync, readFileSync } from 'node:fs';

import { defineConfig, fontProviders } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { umamiAttrs } from './src/umami';
import { errorPages } from './src/errorPages';
import { llmsTxt } from './src/llmsTxt';
import { sitemapRoot } from './src/sitemapRoot';
import { shareCards } from './src/share';

import tailwindcss from '@tailwindcss/vite';

// English under /docs/, French under /fr/docs/: `root` is the default locale. Starlight has
// no base of its own, so the collection is nested one level deeper (src/content/docs/docs/,
// src/content/docs/fr/docs/), as withastro/starlight discussion #966 suggests; Astro's
// `base` would move the front page in `src/pages/` too.
//
// Each sidebar section draws its own mark from `src/styles/sidebar-sections.css`, which
// recognises a section by its `/docs/<directory>/` address. A renamed directory would
// silently lose its mark, so the build fails here on a section without a rule or a rule
// without a section.
const SECTION_STYLESHEET = './src/styles/sidebar-sections.css';

const sectionDirectories = readdirSync(new URL('./src/content/docs/docs', import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const illustrated = new Set(
  [
    ...readFileSync(new URL(SECTION_STYLESHEET, import.meta.url), 'utf8').matchAll(
      /href\*='\/docs\/([^/']+)\//g,
    ),
  ].map((match) => match[1]),
);

const unmarked = sectionDirectories.filter((directory) => !illustrated.has(directory));
if (unmarked.length > 0) {
  throw new Error(
    `${SECTION_STYLESHEET} draws no mark for the sidebar section(s): ${unmarked.join(', ')}. ` +
      'Add a rule there, or the section ships as the only one without one.',
  );
}

const orphaned = [...illustrated].filter((directory) => !sectionDirectories.includes(directory));
if (orphaned.length > 0) {
  throw new Error(
    `${SECTION_STYLESHEET} draws a mark for ${orphaned.join(', ')}, which is no longer a ` +
      'directory of src/content/docs/docs/. Point the rule at the new address or drop it.',
  );
}

export default defineConfig({
  // The origin the site is published under. Without it the sitemap is skipped (Starlight
  // wires `@astrojs/sitemap`, which requires it), and so are the canonical address of every
  // page (`utils/head.ts`) and the `hreflang` pair joining each page to its twin.
  site: 'https://badlen.fr',

  // Both locale roots are pages, `src/pages/` and `src/pages/fr/`, and neither redirects.

  // Addresses that still have to lead somewhere: the documentation's old splash front
  // door, now the introduction, and renamed, moved or merged pages still in bookmarks. With
  // no adapter Astro writes each as an HTML meta refresh with `noindex` and a canonical
  // link, which this asset-only Cloudflare deployment needs (docs.astro.build,
  // configuration reference, `redirects`).
  redirects: {
    '/docs': '/docs/introduction/',
    '/fr/docs': '/fr/docs/introduction/',
    '/docs/start-here/what-it-does': '/docs/introduction/',
    '/fr/docs/start-here/what-it-does': '/fr/docs/introduction/',
    '/docs/start-here/limitations': '/docs/how-it-works/limits/',
    '/fr/docs/start-here/limitations': '/fr/docs/how-it-works/limits/',
    '/docs/start-here/accessibility': '/docs/help/accessibility/',
    '/fr/docs/start-here/accessibility': '/fr/docs/help/accessibility/',
    '/docs/start-here/try-the-demo': '/docs/administration/try-the-demo/',
    '/fr/docs/start-here/try-the-demo': '/fr/docs/administration/try-the-demo/',
    '/docs/automation/mcp-server': '/docs/getting-data-in/with-your-assistant/',
    '/fr/docs/automation/mcp-server': '/fr/docs/getting-data-in/with-your-assistant/',
    '/docs/install/docker-compose': '/docs/install/configuration/',
    '/fr/docs/install/docker-compose': '/fr/docs/install/configuration/',
    '/docs/start-here/data-sources': '/docs/how-it-works/data-sources/',
    '/fr/docs/start-here/data-sources': '/fr/docs/how-it-works/data-sources/',
    '/docs/start-here/limits': '/docs/how-it-works/limits/',
    '/fr/docs/start-here/limits': '/fr/docs/how-it-works/limits/',
    '/docs/start-here/why-no-bank-sync': '/docs/how-it-works/why-no-bank-sync/',
    '/fr/docs/start-here/why-no-bank-sync': '/fr/docs/how-it-works/why-no-bank-sync/',
    '/docs/automation/import-statements':
      '/docs/getting-data-in/with-your-assistant/#the-import-route',
    '/fr/docs/automation/import-statements':
      '/fr/docs/getting-data-in/with-your-assistant/#la-route-dimport',
  },
  // Fonts served from this site, downloaded at build time into `_astro/fonts/`: a product
  // promising nothing leaves your machine asks no font service. The application's own
  // families (`apps/web/src/main.tsx`, `apps/web/src/index.css`), since the site frames
  // screenshots of it: IBM Plex Sans for words, JetBrains Mono for figures. One variable
  // file each, `latin` only (English and French). The Starlight pages load them through
  // `src/components/docs/Head.astro`, from the same addresses.
  fonts: [
    // Display, prose and labels, on both halves.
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
  ],
  integrations: [
    // Declared here rather than left to Starlight, for `filter`, which Starlight cannot
    // pass. The `i18n` block emits an `<xhtml:link>` alternate per page and drops the
    // error pages at the root and under each locale; `/docs/404/` and `/fr/docs/404/`
    // match no locale, and `src/errorPages.ts` renames what they build, so the filter
    // keeps two dead addresses out of the sitemap.
    sitemap({
      i18n: {
        defaultLocale: 'root',
        locales: { root: 'en', fr: 'fr' },
      },
      filter: (page) => !page.endsWith('/404/'),
    }),
    starlight({
      // Also the suffix Starlight appends to every page title (`utils/head.js`), so a
      // bookmark says which site. The documentation's name, not the product's: the front
      // page writes its own title. `Docs`, short beside the logo and in the longest title
      // (42 of the sixty characters a search engine shows), and the same word in French.
      title: 'Badlen Docs',
      // Off: a `404.md` entry was claimed by `[...slug]` too, and `dist/404.html` belongs to
      // the showcase at the root. The documentation's error pages are
      // `src/pages/docs/404.astro` and its French twin, through `StarlightPage`
      // (see `src/errorPages.ts`).
      disable404Route: true,
      // The one route datum the nesting leaves wrong: see src/routeData.ts.
      routeMiddleware: './src/routeData.ts',
      // The front page's drawing on the documentation, through `customCss`
      // (https://starlight.astro.build/guides/css-and-tailwind/), from the shared
      // `src/styles/tokens.css`. Read `starlight.css` before changing a colour here. The
      // section marks come second: the first file declares the cascade layers.
      customCss: ['./src/styles/starlight.css', SECTION_STYLESHEET],
      // Five overrides, all on Starlight's list
      // (https://starlight.astro.build/reference/overrides/), each saying at its head what
      // it changes:
      //
      //  - `Head` adds the `<Font>` declarations;
      //  - `ThemeProvider` reads the front page's colour-mode key, so both halves agree;
      //  - `ThemeSelect` draws the front page's two-position button;
      //  - `SocialIcons` adds the link back to the front page;
      //  - `Footer` adds the link to the privacy page.
      //
      // Search, sidebar, language picker, asides, tabs and code frames are only recoloured.
      components: {
        Head: './src/components/docs/Head.astro',
        ThemeProvider: './src/components/docs/ThemeProvider.astro',
        ThemeSelect: './src/components/docs/ThemeSelect.astro',
        SocialIcons: './src/components/docs/SocialIcons.astro',
        Footer: './src/components/docs/Footer.astro',
      },
      description: 'Self-hosted open-source personal wealth manager',
      // `Edit page`: Starlight appends `entry.filePath` (`getEditUrl`,
      // `utils/routing/data.js`), relative to the Astro project, which is the repository's
      // `docs/` directory, hence the trailing `docs/` here. The repository is private, so
      // readers without access meet GitHub's 404; the label is translated by Starlight.
      editLink: { baseUrl: 'https://github.com/Metalhearf/badlen/edit/main/docs/' },
      expressiveCode: {
        // Expressive Code writes its own colours inline, out of `starlight.css`'s reach, so
        // its themes are named: a night/day pair switched on `data-theme` (written by
        // `components/docs/ThemeProvider.astro` before the first paint).
        //
        // `tokyo-night` is the application's palette. The day theme was measured on these
        // pages' own blocks (bash, unlabelled fences): a hand-made Tokyo Night Day puts its
        // comments at 2.5:1; of Shiki's twenty-one light themes only four clear 4.5:1 on
        // every character, and `github-light` is the nearest to this palette (`#005cc5`
        // against `--brand` `#005bc2`), worst character 4.57:1.
        themes: ['tokyo-night', 'github-light'],
        defaultProps: {
          wrap: true,
          hangingIndent: 2,
          overridesByLang: {
            // A fence with no language: `rehype-expressive-code` passes the empty string, and
            // `plaintext` only appears later on `data-language`, so matching it here
            // matches nothing.
            '': { wrap: false },
            // The same blocks, once given a language.
            'plaintext,text,txt,ansi,log': { wrap: false },
          },
        },
      },
      // Audience measurement for the documentation site only: the application carries no
      // tracker, and a reader looking at their own wealth is not an audience. `head`
      // entries become elements verbatim, attributes intact; see `src/umami.ts`.
      head: [
        { tag: 'script', attrs: { ...umamiAttrs, defer: true } },
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '48x48' } },
      ],
      // The full mark reads from 24 px up, on every ground.
      logo: { src: './public/brand/badlen-symbol-colour.svg', alt: 'Badlen' },
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        fr: { label: 'Français', lang: 'fr' },
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/Metalhearf/badlen',
        },
      ],
      // The sections in the reader's order: discover, install, first steps, bring data in,
      // daily use, plan, settings, automate, administer, how it works, help, contribute. The visitor's
      // pages are in Start here, or linked from the introduction (Simulators, Learn).
      // This array is the order; `autogenerate` only orders pages inside a section, so a
      // batch adding files to a directory edits nothing here.
      sidebar: [
        {
          // Written out so the section keeps its shape. The introduction first, where
          // `/docs/` and `/fr/docs/` land; then the screens, so a visitor sees the product
          // before anything else, and the online demo, to try it; then `Roadmap`, which
          // sorts what will never be built from what is only missing. No `Changelog` until a
          // version is cut. The order below is the order: pages carry no `sidebar.order`.
          // `Screens` is labelled, since its title is a sentence in a column of nouns.
          label: 'Start here',
          translations: { fr: 'Pour commencer' },
          items: [
            'docs/introduction',
            { slug: 'docs/screens', label: 'Screens', translations: { fr: 'Écrans' } },
            'docs/start-here/online-demo',
            'docs/start-here/roadmap',
          ],
        },
        {
          label: 'Install',
          translations: { fr: 'Installer' },
          items: [{ autogenerate: { directory: 'docs/install' } }],
        },
        {
          label: 'First steps',
          translations: { fr: 'Premiers pas' },
          items: [{ autogenerate: { directory: 'docs/first-steps' } }],
        },
        {
          label: 'Getting data in',
          translations: { fr: 'Faire entrer vos données' },
          items: [{ autogenerate: { directory: 'docs/getting-data-in' } }],
        },
        {
          label: 'Your wealth',
          translations: { fr: 'Votre patrimoine' },
          items: [{ autogenerate: { directory: 'docs/your-wealth' } }],
        },
        {
          label: 'Planning',
          translations: { fr: 'Planification' },
          items: [{ autogenerate: { directory: 'docs/planning' } }],
        },
        {
          label: 'Settings and security',
          translations: { fr: 'Réglages et sécurité' },
          items: [{ autogenerate: { directory: 'docs/settings-and-security' } }],
        },
        {
          // The /api/v1 reference here is generated: `tools/api-reference.mjs` writes both
          // languages from the controller, and `public-api-reference.test.ts` fails on any
          // difference.
          label: 'Automation',
          translations: { fr: 'Automatisation' },
          items: [{ autogenerate: { directory: 'docs/automation' } }],
        },
        {
          // Written out for the folded sub-group at the end: the daily gestures first (the
          // demonstration account beside the accounts), then three procedures run once or
          // never. Grouping only; addresses unchanged, and pages carry no `sidebar.order`.
          label: 'Administration',
          translations: { fr: 'Administration' },
          items: [
            'docs/administration/users',
            'docs/administration/try-the-demo',
            'docs/administration/registration',
            'docs/administration/prices-and-sources',
            'docs/administration/backups',
            'docs/administration/restore',
            'docs/administration/updating',
            'docs/administration/startup-failures',
            {
              label: 'Advanced procedures',
              translations: { fr: 'Procédures avancées' },
              collapsed: true,
              items: [
                'docs/administration/reload-dump',
                'docs/administration/encryption-key',
                'docs/administration/backup-drill',
              ],
            },
          ],
        },
        {
          // How the product works inside: few readers come for it, so it sits low.
          label: 'How it works',
          translations: { fr: 'Comment ça marche' },
          items: [
            'docs/how-it-works/data-sources',
            'docs/how-it-works/limits',
            'docs/how-it-works/why-no-bank-sync',
          ],
        },
        {
          label: 'Help',
          translations: { fr: 'Aide' },
          items: [{ autogenerate: { directory: 'docs/help' } }],
        },
        {
          label: 'Contributing',
          translations: { fr: 'Contribuer' },
          items: [{ autogenerate: { directory: 'docs/contributing' } }],
        },
      ],
    }),
    // Last: Starlight splices its integrations in right after itself, so the search index
    // and the sitemap are done before a file moves.
    errorPages(),
    // After the sitemap it copies (`src/sitemapRoot.ts`).
    sitemapRoot(),
    // After the sitemap it is written from (`src/llmsTxt.ts`).
    llmsTxt(),
    // The link preview, drawn into the output the tags already point at.
    shareCards(),
  ],

  // Tailwind 4 as a Vite plugin, as `astro add tailwind` wires it (`@astrojs/tailwind` is
  // the version 3 path). It compiles only stylesheets that ask for it, and only
  // `src/styles/verre.css` (the front page's) does, so no preflight or utility lands on
  // the Starlight pages, as Starlight advises; hence no `@astrojs/starlight-tailwind`. The
  // shared palette is `src/styles/tokens.css`, which asks for no Tailwind.
  vite: {
    plugins: [tailwindcss()],

    build: {
      rollupOptions: {
        // Drops the one warning this build can do nothing about, where it is raised.
        // Astro writes `"use astro:head-inject"` into the `?astroPropagatedAssets` module
        // of every content file carrying an asset
        // (`astro/dist/content/vite-plugin-content-assets.js`), a marker it reads itself;
        // the bundler warned once per `.mdx`, 68 times, burying real warnings. Narrow on
        // purpose: code, module and directive must all match.
        onwarn(warning, defaultHandler) {
          const astroHeadInject =
            warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
            warning.id?.endsWith('?astroPropagatedAssets') &&
            warning.message.includes('"use astro:head-inject"');
          if (astroHeadInject) return;
          defaultHandler(warning);
        },
      },
    },
  },
});
