// @ts-check
import { readdirSync, readFileSync } from 'node:fs';

import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';
import { cspHashes } from '@badlen/brand/cspHashes';
import { errorPages } from '@badlen/brand/errorPages';
import { fonts } from '@badlen/brand/fonts';
import { sitemapRoot } from '@badlen/brand/sitemapRoot';
import { thirdPartyLicenses } from '@badlen/brand/thirdPartyLicenses';
import { umami } from '@badlen/brand/umami';
import { llmsTxt } from './src/llmsTxt';

// The documentation, at the root of docs.badlen.fr: English at `/`, French under `/fr/`,
// `root` being the default locale. The front page is a site of its own (site/, badlen.fr),
// and so is the demonstration (apps/demo, demo.badlen.fr).
//
// Each sidebar section draws its own mark from `src/styles/sidebar-sections.css`, which
// recognises a section by its `/<directory>/` address. A renamed directory would
// silently lose its mark, so the build fails here on a section without a rule or a rule
// without a section.
const SECTION_STYLESHEET = './src/styles/sidebar-sections.css';

const sectionDirectories = readdirSync(new URL('./src/content/docs', import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory() && entry.name !== 'fr')
  .map((entry) => entry.name);

const illustrated = new Set(
  [
    ...readFileSync(new URL(SECTION_STYLESHEET, import.meta.url), 'utf8').matchAll(
      /href\*='\/([^/']+)\//g,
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
      'directory of src/content/docs/. Point the rule at the new address or drop it.',
  );
}

export default defineConfig({
  // The origin the site is published under. Without it the sitemap is skipped (Starlight
  // wires `@astrojs/sitemap`, which requires it), and so are the canonical address of every
  // page (`utils/head.ts`) and the `hreflang` pair joining each page to its twin.
  site: 'https://docs.badlen.fr',

  // Addresses that still have to lead somewhere: renamed, moved or merged pages still in
  // bookmarks. With no adapter Astro writes each as an HTML meta refresh with `noindex` and a
  // canonical link, which this asset-only Cloudflare deployment needs (docs.astro.build,
  // configuration reference, `redirects`).
  redirects: {
    '/start-here/what-it-does': '/introduction/',
    '/fr/start-here/what-it-does': '/fr/introduction/',
    '/start-here/limitations': '/how-it-works/limits/',
    '/fr/start-here/limitations': '/fr/how-it-works/limits/',
    '/start-here/accessibility': '/help/accessibility/',
    '/fr/start-here/accessibility': '/fr/help/accessibility/',
    '/start-here/try-the-demo': '/start-here/demo/',
    '/fr/start-here/try-the-demo': '/fr/start-here/demo/',
    '/administration/try-the-demo': '/start-here/demo/',
    '/fr/administration/try-the-demo': '/fr/start-here/demo/',
    '/automation/mcp-server': '/getting-data-in/with-your-assistant/',
    '/fr/automation/mcp-server': '/fr/getting-data-in/with-your-assistant/',
    '/install/docker-compose': '/install/configuration/',
    '/fr/install/docker-compose': '/fr/install/configuration/',
    '/start-here/data-sources': '/how-it-works/data-sources/',
    '/fr/start-here/data-sources': '/fr/how-it-works/data-sources/',
    '/start-here/limits': '/how-it-works/limits/',
    '/fr/start-here/limits': '/fr/how-it-works/limits/',
    '/start-here/online-demo': '/start-here/demo/',
    '/fr/start-here/online-demo': '/fr/start-here/demo/',
    '/start-here/why-no-bank-sync': '/how-it-works/reading-a-bank/',
    '/fr/start-here/why-no-bank-sync': '/fr/how-it-works/reading-a-bank/',
    '/how-it-works/why-no-bank-sync': '/how-it-works/reading-a-bank/',
    '/fr/how-it-works/why-no-bank-sync': '/fr/how-it-works/reading-a-bank/',
    '/automation/import-statements': '/getting-data-in/with-your-assistant/#the-import-route',
    '/fr/automation/import-statements': '/fr/getting-data-in/with-your-assistant/#la-route-dimport',
    '/administration/encryption-key': '/administration/reload-dump/#under-another-key',
    '/fr/administration/encryption-key': '/fr/administration/reload-dump/#sous-une-autre-clé',
  },
  // The application's own two families, served from this site (`@badlen/brand/fonts.ts`).
  // The Starlight pages load them through `src/components/docs/Head.astro`.
  fonts,
  integrations: [
    // Declared here rather than left to Starlight, for `filter`, which Starlight cannot
    // pass. The `i18n` block emits an `<xhtml:link>` alternate per page; the filter keeps
    // the two error pages out, `/fr/404/` being renamed by `errorPages` after the build.
    sitemap({
      i18n: {
        defaultLocale: 'root',
        locales: { root: 'en', fr: 'fr' },
      },
      filter: (page) => !page.endsWith('/404/'),
    }),
    starlight({
      // Also the suffix Starlight appends to every page title (`utils/head.js`), so a
      // bookmark says which site. The documentation's name, not the product's. `Docs`,
      // short beside the logo and in the longest title (42 of the sixty characters a
      // search engine shows), and the same word in French.
      title: 'Badlen Docs',
      // Off: Starlight's own builds one page, in English. The error pages are
      // `src/pages/404.astro` and its French twin, through `StarlightPage`.
      disable404Route: true,
      // The front page's drawing on the documentation, through `customCss`
      // (https://starlight.astro.build/guides/css-and-tailwind/), from the shared
      // `@badlen/brand/tokens.css`. Read `starlight.css` before changing a colour here. The
      // section marks come second: the first file declares the cascade layers.
      customCss: ['./src/styles/starlight.css', SECTION_STYLESHEET],
      // Five overrides, all on Starlight's list
      // (https://starlight.astro.build/reference/overrides/), each saying at its head what
      // it changes:
      //
      //  - `Head` adds the `<Font>` declarations;
      //  - `ThemeProvider` reads the front page's colour-mode key, so both halves agree;
      //  - `ThemeSelect` draws the front page's two-position button;
      //  - `SocialIcons` adds the link to the front page, badlen.fr;
      //  - `Footer` adds the links to the front page, the demonstration and the privacy
      //    page;
      //  - `Hero` puts the brand gradient behind the home page's hero.
      //
      // Search, sidebar, language picker, asides, tabs and code frames are only recoloured.
      components: {
        Head: './src/components/docs/Head.astro',
        ThemeProvider: './src/components/docs/ThemeProvider.astro',
        ThemeSelect: './src/components/docs/ThemeSelect.astro',
        SocialIcons: './src/components/docs/SocialIcons.astro',
        Footer: './src/components/docs/Footer.astro',
        Hero: './src/components/docs/Hero.astro',
      },
      description: 'Self-hosted, open-source personal wealth manager',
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
      // Audience measurement, the documentation's own Umami site: the application carries no
      // tracker, and a reader looking at their own wealth is not an audience. `head`
      // entries become elements verbatim, attributes intact; see `@badlen/brand/umami.ts`.
      head: [
        {
          tag: 'script',
          attrs: {
            ...umami('f46c966e-54a1-4670-912d-a1c8636e626d', 'docs.badlen.fr'),
            defer: true,
          },
        },
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '48x48' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
      ],
      // The full mark reads from 24 px up, on every ground.
      logo: { src: '../packages/brand/logo/badlen-symbol-colour.svg', alt: 'Badlen' },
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
          // Written out so the section keeps its shape. The introduction first; then the screens, so a visitor sees the product before
          // anything else, and the demo, to try it; then `Roadmap`, which
          // sorts what will never be built from what is only missing. No `Changelog` until a
          // version is cut. The order below is the order: pages carry no `sidebar.order`.
          // `Screens` is labelled, since its title is a sentence in a column of nouns.
          label: 'Start here',
          translations: { fr: 'Pour commencer' },
          items: [
            'introduction',
            { slug: 'screens', label: 'Screens', translations: { fr: 'Écrans' } },
            'start-here/demo',
            'start-here/roadmap',
          ],
        },
        {
          label: 'Install',
          translations: { fr: 'Installer' },
          items: [{ autogenerate: { directory: 'install' } }],
        },
        {
          label: 'First steps',
          translations: { fr: 'Premiers pas' },
          items: [{ autogenerate: { directory: 'first-steps' } }],
        },
        {
          label: 'Getting data in',
          translations: { fr: 'Faire entrer vos données' },
          items: [{ autogenerate: { directory: 'getting-data-in' } }],
        },
        {
          label: 'Your wealth',
          translations: { fr: 'Votre patrimoine' },
          items: [{ autogenerate: { directory: 'your-wealth' } }],
        },
        {
          label: 'Planning',
          translations: { fr: 'Planification' },
          items: [{ autogenerate: { directory: 'planning' } }],
        },
        {
          label: 'Settings and security',
          translations: { fr: 'Réglages et sécurité' },
          items: [{ autogenerate: { directory: 'settings-and-security' } }],
        },
        {
          // The /api/v1 reference here is generated: `tools/api-reference.mjs` writes both
          // languages from the controller, and `public-api-reference.test.ts` fails on any
          // difference.
          label: 'Automation',
          translations: { fr: 'Automatisation' },
          items: [{ autogenerate: { directory: 'automation' } }],
        },
        {
          // Written out for the folded sub-group at the end: the daily gestures first, then
          // two procedures run once or never. Grouping only; addresses unchanged, and pages carry no `sidebar.order`.
          label: 'Administration',
          translations: { fr: 'Administration' },
          items: [
            'administration/users',
            'administration/registration',
            'administration/prices-and-sources',
            'administration/backups',
            'administration/restore',
            'administration/updating',
            'administration/startup-failures',
            {
              label: 'Advanced procedures',
              translations: { fr: 'Procédures avancées' },
              collapsed: true,
              items: ['administration/reload-dump', 'administration/backup-drill'],
            },
          ],
        },
        {
          // How the product works inside: few readers come for it, so it sits low.
          label: 'How it works',
          translations: { fr: 'Comment ça marche' },
          items: [
            'how-it-works/data-sources',
            'how-it-works/limits',
            'how-it-works/reading-a-bank',
          ],
        },
        {
          label: 'Help',
          translations: { fr: 'Aide' },
          items: [{ autogenerate: { directory: 'help' } }],
        },
        {
          label: 'Contributing',
          translations: { fr: 'Contribuer' },
          items: [{ autogenerate: { directory: 'contributing' } }],
        },
      ],
    }),
    // Last: Starlight splices its integrations in right after itself, so the search index
    // and the sitemap are done before a file moves.
    errorPages(),
    // After the sitemap it copies (`@badlen/brand/sitemapRoot.ts`).
    sitemapRoot(),
    thirdPartyLicenses(),
    // After the sitemap it is written from (`src/llmsTxt.ts`).
    llmsTxt(),
    cspHashes(),
  ],

  vite: {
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
