// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// English is served at the root and French under /fr/, which is what `root` as the
// default locale buys: the repository stays English-only, and the bilingual half of
// the product lives here.
export default defineConfig({
  integrations: [
    starlight({
      title: 'Badlen',
      description: 'Self-hosted open-source personal wealth manager',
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
        { label: 'Start here', items: [{ autogenerate: { directory: 'start-here' } }] },
        { label: 'Install', items: [{ autogenerate: { directory: 'install' } }] },
        { label: 'First steps', items: [{ autogenerate: { directory: 'first-steps' } }] },
        { label: 'Your wealth', items: [{ autogenerate: { directory: 'your-wealth' } }] },
        { label: 'Planning', items: [{ autogenerate: { directory: 'planning' } }] },
        {
          label: 'Settings and security',
          items: [{ autogenerate: { directory: 'settings-and-security' } }],
        },
        {
          // The one section with an entry that is not a page of this site. The /api/v1
          // reference is generated from the controller by `tools/api-reference.mjs` and
          // held against it by `public-api-reference.test.ts`; a copy carried here would
          // drift the day a route changes, with no test watching the copy. So the section
          // links out to the generated file instead of holding one.
          label: 'Automation',
          items: [
            { autogenerate: { directory: 'automation' } },
            {
              label: 'REST API',
              link: 'https://github.com/Metalhearf/badlen/blob/main/docs/api-v1.md',
              attrs: { target: '_blank' },
            },
          ],
        },
        {
          label: 'Administration',
          items: [{ autogenerate: { directory: 'administration' } }],
        },
        { label: 'Help', items: [{ autogenerate: { directory: 'help' } }] },
        {
          // The same arrangement as Automation above, for the same reason. The
          // architecture note is `docs/architecture.md`, which three test files in this
          // repository cite by that path; a copy carried here would be the one nothing
          // holds against the code, so the section links out to it instead of holding one.
          label: 'Contributing',
          items: [
            { autogenerate: { directory: 'contributing' } },
            {
              label: 'Architecture',
              link: 'https://github.com/Metalhearf/badlen/blob/main/docs/architecture.md',
              attrs: { target: '_blank' },
            },
          ],
        },
      ],
    }),
  ],
});
