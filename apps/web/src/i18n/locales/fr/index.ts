/**
 * Every French namespace, as one module, so a language is one request: globbed from
 * `localeBundles.ts`, rolldown would fetch a tiny re-export module per namespace.
 * `course` and `learn` are left out (`courseBundles.ts`), and `whatsNew` (`whatsNewBundles.ts`). The English twin is not shared:
 * a shared helper would be a third chunk to fetch.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>(
  ['./*.json', '!./course.json', '!./learn.json', '!./whatsNew.json'],
  { eager: true },
);

export default Object.fromEntries(
  Object.entries(modules).map(([path, m]) => [path.slice(2, -'.json'.length), m.default]),
) as Record<string, Record<string, unknown>>;
