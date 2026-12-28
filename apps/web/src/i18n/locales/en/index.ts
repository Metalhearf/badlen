/**
 * Every English namespace, as one module, so a language is one request.
 *
 * See `../fr/index.ts` for why this is a module per language rather than a glob
 * over the JSON files from `localeBundles.ts`.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>(
  ['./*.json', '!./course.json', '!./learn.json', '!./whatsNew.json'],
  { eager: true },
);

export default Object.fromEntries(
  Object.entries(modules).map(([path, m]) => [path.slice(2, -'.json'.length), m.default]),
) as Record<string, Record<string, unknown>>;
