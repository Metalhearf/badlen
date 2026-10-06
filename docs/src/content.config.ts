import { defineCollection } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // Where a French override of a Starlight UI string goes. Starlight already ships
  // its own French, so `src/content/i18n/fr.json` is an empty object: it states that
  // nothing is overridden, and it is what keeps the collection from being empty --
  // an absent or empty i18n collection warns on every build.
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
