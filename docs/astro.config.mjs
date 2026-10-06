// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// English is served at the root and French under /fr/, which is what `root` as the
// default locale buys: the repository stays English-only, and the bilingual half of
// the product lives here.
export default defineConfig({
  integrations: [
    starlight({
      // The site title is also the suffix Starlight appends to every page title
      // (`${page} ${titleDelimiter} ${site}`, `utils/head.js`), so a reader who meets
      // `Requirements` alone in a bookmark or a search result learns from it what the
      // product is. One per language: Starlight indexes this object by `lang`, and
      // without the `fr` key the French half of the site would carry English words.
      //
      // It says what Badlen is and never what kind of page this is. A suffix reading
      // `Documentation` would fit the 108 pages below and jar on the product showcase
      // planned beside them in `src/pages/`; a page there that borrows Starlight's shell
      // through `<StarlightPage>` inherits this very string, and `Badlen, wealth manager`
      // is as true of a landing page as of an install guide. The same string is drawn
      // next to the logo in the header, which is the other reason it stays short.
      //
      // Short also keeps the whole title under the sixty characters a search engine
      // shows: the longest page title on the site is 28 characters, and 28 + ` | ` + 24
      // leaves room to spare. French says `gestion de patrimoine` for `wealth manager`,
      // which would spend 29 of those characters and push the longest French pages to the
      // very edge, so the French title uses the product's own words instead -- the menu
      // section is `Patrimoine` and the French home page addresses the reader directly.
      title: {
        en: 'Badlen, wealth manager',
        fr: 'Badlen, votre patrimoine',
      },
      description: 'Self-hosted open-source personal wealth manager',
      // The product's own mark, copied from `apps/web/public/favicon.svg` rather than
      // imported from it: the site builds on its own, and a reader meets the same square
      // here and in the application. It sits beside the title in the header, and the
      // English and French home pages draw it again in their hero.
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
          label: 'Start here',
          translations: { fr: 'Pour commencer' },
          items: [{ autogenerate: { directory: 'start-here' } }],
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
          // The one section with an entry that is not a page of this site. The /api/v1
          // reference is generated from the controller by `tools/api-reference.mjs` and
          // held against it by `public-api-reference.test.ts`; a copy carried here would
          // drift the day a route changes, with no test watching the copy. So the section
          // links out to the generated file instead of holding one.
          label: 'Automation',
          translations: { fr: 'Automatisation' },
          items: [
            { autogenerate: { directory: 'automation' } },
            {
              label: 'REST API',
              translations: { fr: 'API REST' },
              link: 'https://github.com/Metalhearf/badlen/blob/main/docs/api-v1.md',
              attrs: { target: '_blank' },
            },
          ],
        },
        {
          // The one section whose order is written out rather than autogenerated, and the
          // reason is the sub-group at the end. A reader walking Administration meets the
          // ordinary gestures first -- accounts, sign-ups, backing up, restoring, updating,
          // and the log to read when a stack will not come up. What is left is five
          // procedures run once or never: a database reloaded by hand, a restore drill, a
          // major version of PostgreSQL. Paperless-ngx keeps that kind of page in a section
          // of its own, `Advanced Topics`; here it is a group inside Administration, folded
          // shut, because the pages belong to the same operator.
          //
          // Grouping only. Every page keeps the address it had, so `sidebar.order` in the
          // frontmatter would now be read by nobody: the order below is the order, and the
          // pages carry none.
          label: 'Administration',
          translations: { fr: 'Administration' },
          items: [
            'administration/users',
            'administration/registration',
            'administration/backups',
            'administration/restore',
            'administration/updating',
            'administration/startup-failures',
            {
              label: 'Advanced procedures',
              translations: { fr: 'Procédures avancées' },
              collapsed: true,
              items: [
                'administration/reload-dump',
                'administration/encryption-key',
                'administration/backup-drill',
                'administration/postgresql-major',
                'administration/old-server',
              ],
            },
          ],
        },
        {
          label: 'Help',
          translations: { fr: 'Aide' },
          items: [{ autogenerate: { directory: 'help' } }],
        },
        {
          // The same arrangement as Automation above, for the same reason. The
          // architecture note is `docs/architecture.md`, which three test files in this
          // repository cite by that path; a copy carried here would be the one nothing
          // holds against the code, so the section links out to it instead of holding one.
          label: 'Contributing',
          translations: { fr: 'Contribuer' },
          items: [
            { autogenerate: { directory: 'contributing' } },
            {
              label: 'Architecture',
              translations: { fr: 'Architecture' },
              link: 'https://github.com/Metalhearf/badlen/blob/main/docs/architecture.md',
              attrs: { target: '_blank' },
            },
          ],
        },
      ],
    }),
  ],
});
