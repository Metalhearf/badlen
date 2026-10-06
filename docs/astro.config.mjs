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
      sidebar: [
        {
          label: 'Guides',
          translations: { fr: 'Guides' },
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        {
          label: 'Reference',
          translations: { fr: 'Référence' },
          items: [{ autogenerate: { directory: 'reference' } }],
        },
      ],
    }),
  ],
});
