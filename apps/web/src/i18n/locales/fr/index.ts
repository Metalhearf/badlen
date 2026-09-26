/**
 * Every French namespace, as one module, so a language is one request.
 *
 * `localeBundles.ts` reaches for this file and not for the JSON files themselves: rolldown
 * gives each dynamic entry its own little re-export module, so globbing the JSON from
 * there fetches a tiny file per namespace alongside the language chunk they all point
 * into. Gathering them here, eagerly, makes them static imports of this module.
 *
 * `course` and `learn` are left out: hundreds of kilobytes only the Learn area reads, and
 * `courseBundles.ts` fetches them on their own.
 *
 * The English file next door is the same five lines. Sharing them would put the shared
 * helper in a third chunk both languages would have to fetch, which is the round trip this
 * file exists to remove.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>(
  ['./*.json', '!./course.json', '!./learn.json'],
  { eager: true },
);

export default Object.fromEntries(
  Object.entries(modules).map(([path, m]) => [path.slice(2, -'.json'.length), m.default]),
) as Record<string, Record<string, unknown>>;
