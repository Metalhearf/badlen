import i18n from './index';

/**
 * Fetching the course text and the glossary for one language.
 *
 * This lives apart from `components/learn/bundles.ts` for one reason: that module
 * has a top-level await, so anything importing it waits for a language to load.
 * The Learn route wants exactly that. The language selector in Settings wants the
 * opposite — to start a fetch without blocking on it — and importing `bundles.ts`
 * from there would also pull the Learn chunk into Settings. The glob and the
 * registration therefore sit here, with no top-level await, and both callers reach
 * for what they need.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>([
  './locales/*/course.json',
  './locales/*/learn.json',
]);

/** True once a language's course text is in the store, i.e. Learn has been opened. */
export function courseLoaded(lng: string): boolean {
  return i18n.hasResourceBundle(lng, 'course');
}

export async function registerCourse(lng: string): Promise<void> {
  if (courseLoaded(lng)) return;
  const load = (ns: string) => modules[`./locales/${lng}/${ns}.json`];
  const [course, learn] = await Promise.all([load('course')?.(), load('learn')?.()]);
  // A language with no course file leaves the namespaces empty rather than throwing:
  // i18next then falls back the way it does for any missing key.
  if (course) i18n.addResourceBundle(lng, 'course', course.default);
  if (learn) i18n.addResourceBundle(lng, 'learn', learn.default);
}
