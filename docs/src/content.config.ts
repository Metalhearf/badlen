import { defineCollection } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // Where a French override of a Starlight UI string would go. Starlight already ships
  // its own French, so nothing of its vocabulary is overridden here, and this site's one
  // string of its own -- the footer line that said the site was measured -- is gone: the
  // maintainer judged it unhelpful. So both dictionaries are empty objects.
  //
  // Empty, and not absent. Starlight reads this collection on every page it renders, and
  // Astro warns on every build about a collection that is declared nowhere or holds
  // nothing. Two `{}` files are what keeps a build that has nothing to say silent, and
  // they are where the next string belonging to this site rather than to Starlight goes.
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
