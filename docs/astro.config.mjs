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

// English is served under /docs/ and French under /fr/docs/, which is what `root` as
// the default locale buys for the language half: the repository stays English-only, and
// the bilingual half of the product lives here.
//
// The /docs/ half comes from the directory the pages sit in. Starlight injects its route
// at `[...slug]` from the site root and carries no base of its own, so the documented way
// to serve it from a sub-path is to nest the collection one level deeper -- every page
// under `src/content/docs/docs/` answers at `/docs/...`, and the French ones under
// `src/content/docs/fr/docs/` at `/fr/docs/...`, the locale segment first.
// (withastro/starlight discussion #966; a `base` option is proposed there, not shipped.)
// Astro's own `base` was the other candidate and is the wrong tool: it prefixes the whole
// deployment, which would take the product's front page in `src/pages/` down to /docs/
// with the documentation instead of leaving the root to it.
// Every section of the sidebar is drawn with a mark of its own, and
// `src/styles/sidebar-sections.css` says how. It recognises a section by the address its
// pages answer at -- `/docs/<directory>/` -- because that is the one thing about a
// section that is the same in both languages and that no rename of a label, no section
// added and no section moved up the column can take away.
//
// A directory rename can, and silently: the rule would simply stop matching and the mark
// would be gone from a sidebar nobody is looking at. So the two files are held against
// each other here, in both directions, and the build fails rather than ships a section
// with no mark or a rule that draws for nobody. This is the whole price of the stylesheet
// knowing an address; it is paid once, at build time.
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
  // The origin the site is published under. Nothing in the pages depends on it, and the
  // development server does not need it, but three things a published site owes a reader
  // and a crawler are built from it and are silently skipped without it:
  //
  //  - the sitemap. Starlight wires `@astrojs/sitemap` itself, and that integration
  //    refuses to run without an origin (`The Sitemap integration requires the 'site'
  //    astro.config option. Skipping.`), so the 108 addresses were declared nowhere;
  //  - the canonical address of every page, which Starlight only emits when it knows
  //    `Astro.site` (`utils/head.ts`);
  //  - the `<link rel="alternate" hreflang>` pair that tells a search engine the English
  //    page and its French twin are two versions of one text. Starlight derives them from
  //    the canonical address, so they came with it or not at all -- until now the only
  //    thing joining the two halves of the site was the language `<select>` in the body,
  //    which no crawler reads.
  site: 'https://badlen.fr',

  // Both locale roots are pages and neither redirects. `/` is the English front page and
  // `/fr/` the French one, in `src/pages/` and `src/pages/fr/`.
  //
  // Each had a redirect here once, to `/docs/` and to `/fr/docs/`, for as long as there was
  // nothing at the root to serve. They went one at a time as each half of the front page
  // landed, and for the same reason both times: two routes cannot claim one address, and a
  // reader who trims an address back to the root of their language should meet the product
  // rather than be bounced into the documentation.

  // Addresses that still have to lead somewhere, and the pages behind them that no longer
  // exist. Two kinds:
  //
  //  - the documentation's own front door. `/docs/` and `/fr/docs/` were a splash page
  //    whose job was to orient a reader; the front page at the root does that job now, so
  //    the splash was one screen and one click between a reader arriving from it and the
  //    page they came for. It is gone, and the address it held lands on the introduction;
  //  - three pages that were renamed or merged, whose addresses are in bookmarks, in
  //    search results and in whatever has linked to them.
  //
  // In a static build with no adapter Astro writes each of these as an HTML file carrying
  // a zero-delay `<meta http-equiv="refresh">`, a `noindex` and a canonical link to the
  // target. A file is what this deployment needs: Cloudflare serves `dist/` as assets with
  // no Worker behind it, so an address with no file answers 404 whatever is configured
  // here. (docs.astro.build, configuration reference, `redirects`.)
  redirects: {
    '/docs': '/docs/introduction/',
    '/fr/docs': '/fr/docs/introduction/',
    '/docs/start-here/what-it-does': '/docs/introduction/',
    '/fr/docs/start-here/what-it-does': '/fr/docs/introduction/',
    '/docs/start-here/limitations': '/docs/start-here/limits/',
    '/fr/docs/start-here/limitations': '/fr/docs/start-here/limits/',
    '/docs/start-here/why-no-bank-sync': '/docs/start-here/limits/',
    '/fr/docs/start-here/why-no-bank-sync': '/fr/docs/start-here/limits/',
    '/docs/start-here/accessibility': '/docs/help/accessibility/',
    '/fr/docs/start-here/accessibility': '/fr/docs/help/accessibility/',
    '/docs/start-here/try-the-demo': '/docs/administration/try-the-demo/',
    '/fr/docs/start-here/try-the-demo': '/fr/docs/administration/try-the-demo/',
  },
  // The front page chooses its type rather than inheriting the user agent's. Astro's own
  // fonts API is what serves it: it downloads the family at build time and writes the
  // files into `_astro/fonts/`, so a reader fetches them from badlen.fr and from nowhere
  // else. That is not a detail of taste here -- the product's first promise is that
  // nothing leaves the machine it runs on, and a front page that asks a font service for
  // a file would break that promise on the way to making it.
  //
  // The two families are the application's own, declared in `apps/web/src/main.tsx` and
  // named in `apps/web/src/index.css`: IBM Plex Sans for every word, JetBrains Mono for
  // every figure. The site frames screenshots of the product, and a page that set its own
  // numbers in whatever the reader's machine offered showed them in one face directly above
  // a capture of the same numbers in another.
  //
  // One variable file each, so a page can use the whole weight axis for the price of one
  // request; the application pulls three static weights of each instead, which is the
  // bundler it has rather than a different decision. The `latin` subset only: the site is
  // English and French, and both alphabets are inside it.
  //
  // Two more families stood here, a serif and its companion, for a second drawing of this
  // page that was not picked. They are gone with it rather than left declared: a family
  // nothing draws is still downloaded at build time and still written into the site.
  //
  // Both reach the documentation too: a family is only loaded by the page that draws
  // `<Font>` in its head, and the Starlight pages draw them through
  // `src/components/docs/Head.astro`. Both halves ask for the same files at the same
  // addresses, so a reader who arrives through the front page already holds them.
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
    // Addresses and counters on the front page, every code span and code block in the
    // documentation.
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
    // Declared here rather than left to Starlight, for the one option Starlight gives no
    // way to pass: `filter`.
    //
    // Starlight wires `@astrojs/sitemap` itself unless it finds it already declared
    // (`src/index.ts`), and what it passes is the `i18n` block repeated below -- the two
    // locale keys of this site against the languages they are written in. That block is
    // not decoration: the sitemap emits an `<xhtml:link>` alternate per page from it, and
    // it is also what keeps an error page out of the file, since the integration drops
    // `404` and `500` at the root and under every locale it is told about.
    //
    // Under every locale, and nowhere else. Two of this site's four error pages are
    // `/docs/404/` and `/fr/docs/404/`, which no locale prefix matches, so they were
    // declared as ordinary pages of the site -- and `src/errorPages.ts` then renames what
    // they build into files Cloudflare can find, which leaves those two addresses
    // answering nothing at all. A sitemap naming an address that 404s is the one thing a
    // sitemap must not do, so the filter drops them.
    //
    // Held to rather than asserted: the file this builds is byte for byte the one
    // Starlight's own wiring built before the four error pages existed.
    sitemap({
      i18n: {
        defaultLocale: 'root',
        locales: { root: 'en', fr: 'fr' },
      },
      filter: (page) => !page.endsWith('/404/'),
    }),
    starlight({
      // The site title is also the suffix Starlight appends to every page title
      // (`${page} ${titleDelimiter} ${site}`, `utils/head.js`), so a reader who meets
      // `Requirements` alone in a bookmark or a search result learns from it which site
      // the page belongs to.
      //
      // It names the documentation rather than the product, which is what the move under
      // `/docs/` makes possible: the product's front page at the root lives in
      // `src/pages/` and writes its own title, so nothing outside this directory inherits
      // the word. `Docs` over `Documentation` for the two reasons the string is
      // read: it is drawn next to the logo in the header, where short is the whole job,
      // and it is glued to a page title, where `Restaurer sous une autre clé | Badlen
      // Docs` is already the longest title the site can produce -- 28 characters, plus
      // ` | ` and 11, which is 42 of the sixty a search engine shows.
      //
      // One string and not one per language, because `Docs` is the same word in French:
      // the French half of the site carries no English for it.
      title: 'Badlen Docs',
      // Starlight's `404` route is off for two reasons that arrived one after the other.
      //
      // The first: an entry at `src/content/docs/404.md` is read both by that route, which
      // fills itself from `getEntry('docs', '404')`, and by the `getCollection` behind
      // `[...slug]`. Two routes claimed `/404`, and the build warned about it on every run.
      //
      // The second: the route writes `dist/404.html`, which is the site root's error page,
      // and the site root is not Starlight's -- the showcase lives there. So `/404` belongs
      // to `src/pages/404.astro` now, and the documentation's own error pages are ordinary
      // pages one level in, at `src/pages/docs/404.astro` and its French twin, rendered
      // through `StarlightPage` so they come out exactly as Starlight would have drawn
      // them. That is also where Cloudflare has to find them to serve them by proximity:
      // see `src/errorPages.ts`.
      disable404Route: true,
      // The one route datum the nesting above leaves wrong, corrected where Starlight
      // offers it: see src/routeData.ts.
      routeMiddleware: './src/routeData.ts',
      // The documentation wears the front page's drawing, and this is the documented way
      // to say so: "Add the path to your CSS file to Starlight's `customCss` array"
      // (https://starlight.astro.build/guides/css-and-tailwind/). The file sets Starlight's
      // own custom properties from the tokens in `src/styles/tokens.css`, which the front
      // page reads too, so one palette dresses both halves of the site. It explains every
      // choice in it, and which cascade layer it sits in and why; read it before changing
      // a colour here.
      // The second file is the sidebar's section marks, and it comes after the first
      // because the first is what declares the order of the cascade layers both sit in.
      customCss: ['./src/styles/starlight.css', SECTION_STYLESHEET],
      // Five of Starlight's components replaced, and only five. All are on its own list
      // of overridable components (https://starlight.astro.build/reference/overrides/),
      // and each file says at its head what it changes and what it leaves upstream's:
      //
      //  - `Head` renders Starlight's own and adds the `<Font>` declaration for the family
      //    above, which no documentation page had;
      //  - `ThemeProvider` reads the colour mode from the key the front page stores it
      //    under, so a reader who turns one half to daylight does not walk into the other
      //    half still at night;
      //  - `ThemeSelect` draws the front page's two-position button in place of Starlight's
      //    three-value menu, so the control is the same one on both halves;
      //  - `SocialIcons` renders Starlight's own and adds the link back to the front page
      //    beside it, which is the documentation's only way out;
      //  - `Footer` renders Starlight's own and adds the link to the privacy page, which
      //    every page of this site needs and only the front page's footer carried.
      //
      // Nothing else is overridden. The search, the sidebar, the language picker, the
      // asides, the tabs and the code frames are Starlight's and are only recoloured, by
      // the stylesheet above.
      components: {
        Head: './src/components/docs/Head.astro',
        ThemeProvider: './src/components/docs/ThemeProvider.astro',
        ThemeSelect: './src/components/docs/ThemeSelect.astro',
        SocialIcons: './src/components/docs/SocialIcons.astro',
        Footer: './src/components/docs/Footer.astro',
      },
      description: 'Self-hosted open-source personal wealth manager',
      // The `Edit page` link at the foot of every documentation page, and the trailing
      // `docs/` in the base is the whole of the care it needs.
      //
      // Starlight builds the address as `editLink.baseUrl` + `entry.filePath`
      // (`getEditUrl`, `utils/routing/data.js`), and `filePath` is Astro's: relative to
      // the root of the Astro project. Not to the root of the collection -- so the
      // nesting that serves this documentation under `/docs/` is already inside it, and
      // an English page reads `src/content/docs/docs/start-here/limits.md` while its
      // French twin reads `src/content/docs/fr/docs/start-here/limits.md`, each naming
      // its own file and neither borrowing the other's.
      //
      // And not to the root of the repository, which is the one level that has to be
      // added here: the Astro project is the `docs/` directory of a repository that also
      // holds the application. Written without it, every link on the site would miss its
      // file by that level and name a path that exists nowhere in the tree.
      //
      // The repository is private, so a reader without access meets GitHub's 404 rather
      // than an editor. That is the same bargain as the GitHub link in the header above,
      // and it is taken knowingly: the link is there for the people who can use it.
      //
      // No string to add here. The label is Starlight's own and comes translated --
      // `Edit page` in English, `Modifier cette page` in French -- so the French half of
      // the site reads French for it, like the rest of its chrome.
      editLink: { baseUrl: 'https://github.com/Metalhearf/badlen/edit/main/docs/' },
      expressiveCode: {
        // The syntax colouring is the one thing on a documentation page that `starlight.css`
        // cannot reach: Expressive Code ships its own themes and writes their colours as
        // inline custom properties. Left at Starlight's default it painted a code block in
        // a gamut the rest of the site had left, so it is given the palette by name.
        //
        // A pair, the night one first. Expressive Code draws both and switches between them
        // on the document's `data-theme`, which `components/docs/ThemeProvider.astro` writes
        // before the first paint; Starlight's preprocessor is what turns a pair of opposite
        // types into the `[data-theme='dark']` and `[data-theme='light']` selectors that
        // reads. A daylight page carried night-coloured code until this second entry.
        //
        // `tokyo-night` is the application's own palette and the one Shiki bundles. The
        // daylight half had to be chosen, and it was chosen by measurement on these pages'
        // own blocks, which are bash and unlabelled fences:
        //
        //  - a hand-made Tokyo Night Day is not it. Measured on its own ground, the
        //    published palette puts its comment grey at 2.5:1 and nine of its eleven hues
        //    between 3.0 and 4.3 -- under the floor the rest of the site holds at 4.5;
        //  - of the twenty-one daylight themes Shiki bundles, four clear 4.5:1 on every
        //    character of these blocks: `github-light`, `github-light-default`,
        //    `github-light-high-contrast` and `light-plus`. The other seventeen fail on
        //    their comment grey before anything else;
        //  - of those four, `github-light` is the nearest to this palette. Its blue is
        //    `#005cc5` against the application's `--brand` `#005bc2` and its violet
        //    `#6f42c1` against `#7847bd`, and its worst character measures 4.57:1.
        //
        // Its ground is white where the page is `--ground-2`, so a block reads as a sheet
        // laid on the page -- which is what it is at night too, one step the other way.
        themes: ['tokyo-night', 'github-light'],
        defaultProps: {
          wrap: true,
          hangingIndent: 2,
          overridesByLang: {
            // A fence opened with no language at all, which is all six of them today.
            // The empty key is the one that matches: `rehype-expressive-code` reads the
            // language off the `language-*` class and passes the empty string on when
            // there is none, and the word `plaintext` is only put back at the very end,
            // on the rendered `data-language` attribute. Matching on `plaintext` here
            // silently matches nothing, which is how this was first written.
            '': { wrap: false },
            // The same blocks, for the day one is given its language in so many words.
            'plaintext,text,txt,ansi,log': { wrap: false },
          },
        },
      },
      // Audience measurement for the documentation site, and for the documentation site
      // only: the application in `apps/web` carries no tracker and is not to get one --
      // a reader looking at their own wealth is not an audience to measure.
      //
      // `head` is Starlight's own place for this and its reference documents an
      // analytics tag of exactly this shape as the example. Entries become HTML elements
      // verbatim, without passing through Astro's script processing, so the tag lands in
      // the built `<head>` of all 108 pages with its attributes intact.
      //
      // The attributes live in `src/umami.ts`, which says why: the front page in
      // `src/pages/` writes its own head and has to declare the same tag.
      head: [{ tag: 'script', attrs: { ...umamiAttrs, defer: true } }],
      // The product's own mark, copied from `apps/web/public/favicon.svg` rather than
      // imported from it: the site builds on its own, and a reader meets the same square
      // here and in the application. The copy is one appearance short of the favicon
      // since that file learned to follow the browser, and `src/assets/logo.svg` says
      // why. It sits beside the title in the header, and the English and French home
      // pages draw it again in their hero.
      logo: { src: './src/assets/logo.svg', alt: 'Badlen' },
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
      // The ten sections of the navigation study, in the reader's order: a newcomer
      // decides, installs, takes the first steps, then uses the product, then operates
      // it. The order is this array's order; `autogenerate` only orders pages inside a
      // section, and the directory names are never sorted against each other.
      //
      // Each section is a directory the writing batches fill on their own. A batch drops
      // its files in and they appear; nothing here has to be edited again, which is what
      // keeps eight parallel branches off this one file.
      sidebar: [
        {
          // The opening section, and the two pages written out rather than autogenerated
          // so that the section keeps a shape of its own as it is filled. The
          // introduction comes first: it is where both `/docs/` and `/fr/docs/` land (see
          // `redirects` above), and it is the page that says what the product is. It sat
          // above every section for a while, so that the first line of the list would be
          // the page the reader is already on; inside the section it still is the first
          // line a reader sees under `Start here`, which Starlight renders open with that
          // entry marked as the current page. Then `Limitations`, which is what is left
          // of the section after accessibility moved to `Help`, where a disclosure
          // belongs, and the demonstration account to `Administration`, whose operator is
          // the only reader who can switch it on.
          //
          // `sidebar.order` is gone from the frontmatters it stood in: the order below is
          // the order, and a number left in a page would be read by nobody.
          // `Roadmap` comes straight after `Limitations` because it continues that
          // conversation: the page sorts what will never be built from what is only
          // missing, and its refusals are the permanent half of what the limits page
          // states for today. `Changelog` closes the section rather than opening it: it
          // is the one page here a returning reader comes back to, and the one a reader
          // deciding whether to install needs last.
          label: 'Start here',
          translations: { fr: 'Pour commencer' },
          items: [
            'docs/introduction',
            'docs/start-here/limits',
            'docs/start-here/roadmap',
            'docs/start-here/changelog',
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
          // The reference of the /api/v1 surface is a page of this section like any
          // other, and it is written by nobody: `tools/api-reference.mjs` generates both
          // language versions from the controller, header included, and
          // `public-api-reference.test.ts` regenerates them and fails on any difference.
          // It linked out to the file in the repository until that generator learned to
          // write into `src/content/docs/`, which is what a reader who has just issued a
          // key needs: what the key opens, on the site that told them how to get one.
          label: 'Automation',
          translations: { fr: 'Automatisation' },
          items: [{ autogenerate: { directory: 'docs/automation' } }],
        },
        {
          // The one section whose order is written out rather than autogenerated, and the
          // reason is the sub-group at the end. A reader walking Administration meets the
          // ordinary gestures first -- accounts, the demonstration account beside them
          // because it is one more account this operator switches on, sign-ups, backing
          // up, restoring, updating, and the log to read when a stack will not come up. What is left is three
          // procedures run once or never: a database reloaded by hand, a dump restored
          // under another key, a restore drill. The established arrangement for that kind
          // of page is a section of its own, away from the daily gestures; here it is a group
          // inside Administration, folded shut, because the pages belong to the same
          // operator and an operator who needs one of them is already in this section.
          //
          // Grouping only. Every page keeps the address it had, so `sidebar.order` in the
          // frontmatter would now be read by nobody: the order below is the order, and the
          // pages carry none.
          label: 'Administration',
          translations: { fr: 'Administration' },
          items: [
            'docs/administration/users',
            'docs/administration/try-the-demo',
            'docs/administration/registration',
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
          label: 'Help',
          translations: { fr: 'Aide' },
          items: [{ autogenerate: { directory: 'docs/help' } }],
        },
        // A page of its own rather than a section: a catalogue of whole windows is an extra
        // a reader is glad to find, not something to read before anything else, and a
        // section holding one page promises a second nobody has. It sits last but one
        // because `Contributing` addresses a developer and this addresses whoever simply
        // uses Badlen. The label is written out rather than left to the page title, which
        // is a sentence and would be the only one in a column of nouns.
        { slug: 'docs/screens', label: 'Screens', translations: { fr: 'Écrans' } },
        {
          label: 'Contributing',
          translations: { fr: 'Contribuer' },
          items: [{ autogenerate: { directory: 'docs/contributing' } }],
        },
      ],
    }),
    // Last, because it reads what the build wrote: it runs after Starlight's own
    // integrations, which Starlight splices in immediately after itself, so the search
    // index and the sitemap are both finished before a file moves.
    errorPages(),
    // After the sitemap, which is what it is copied from: `src/sitemapRoot.ts` says why
    // the index cannot simply be named `sitemap.xml` in the first place.
    sitemapRoot(),
    // After the sitemap, which is what it is written from: `src/llmsTxt.ts` says why that
    // one file and not a list of its own.
    llmsTxt(),
    // The link preview, drawn into the output the tags already point at.
    shareCards(),
  ],

  // Tailwind, as `astro add tailwind` wires it: version 4 is a Vite plugin and no longer
  // an Astro integration, and `@astrojs/tailwind` is the version 3 path the documentation
  // tells you not to take.
  //
  // The plugin being global is not the same as Tailwind being global, and the difference
  // is the whole reason the Starlight pages carry none of it. The plugin only compiles
  // the stylesheets that ask for it, a stylesheet only reaches the pages that import it,
  // and the one that asks -- `src/styles/verre.css` -- is imported by the front page
  // alone. Starlight's own pages import it nowhere, so neither Tailwind's preflight nor
  // one utility lands on them. That is also what Starlight's
  // own guidance says to do when Tailwind is wanted beside it rather than inside it, and
  // it is why `@astrojs/starlight-tailwind`, the package for the other case, is not here.
  //
  // The two halves now share a palette and that did not change: `src/styles/tokens.css`
  // holds the colour and asks for no Tailwind at all, `verre.css` imports it alongside
  // Tailwind for the front page, and `starlight.css` imports it on its own for the
  // documentation. Which is why the palette was cut out of `verre.css` rather than the
  // documentation being pointed at `verre.css`.
  vite: {
    plugins: [tailwindcss()],

    build: {
      rollupOptions: {
        // The one warning this build has nothing to do about, dropped where it is raised
        // rather than by turning the log down.
        //
        // Astro gives every content file that carries an asset -- an image, a component,
        // a stylesheet -- a companion module at `<file>?astroPropagatedAssets`, and
        // writes `"use astro:head-inject"` at the top of it
        // (`astro/dist/content/vite-plugin-content-assets.js`). That string is a marker
        // Astro reads itself, in its own plugin, before anything is bundled; the bundler
        // sees an unknown module level directive and says, once per file, that its
        // semantics may not survive bundling. Nothing is asked of the writer and nothing
        // can be done in the page: the directive is not in any file of this repository.
        // It fired 68 times -- one per `.mdx` -- and buried the one warning that did say
        // something.
        //
        // Narrow on purpose: the bundler's code, Astro's own virtual module, and that
        // exact directive, all three. A `"use client"` or a `"use server"` left in a real
        // source file still reaches the log, and so does every other warning the build
        // raises -- `defaultHandler` is what prints them.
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
