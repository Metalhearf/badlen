import { defineCollection, z } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // Where a French override of a Starlight UI string goes, and where this site's own
  // strings live. Starlight already ships its own French, so nothing of its vocabulary
  // is overridden here; the dictionaries hold one key of ours.
  //
  // `badlen.analytics` is the footer line that says the site is measured, in the one
  // place Starlight offers for a string that has to exist in two languages. It is
  // required rather than optional on purpose: a dictionary missing it fails the build,
  // which is the whole reason the sentence is here and not written into the component.
  // `en.json` carries the default locale's copy -- the root locale is English.
  i18n: defineCollection({
    loader: i18nLoader(),
    schema: i18nSchema({ extend: z.object({ 'badlen.analytics': z.string() }) }),
  }),
};
