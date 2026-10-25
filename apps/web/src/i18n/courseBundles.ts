import i18n from './index';

/**
 * Fetching the course text and the glossary for one language, without the top-level
 * await of `components/learn/bundles.ts`, so Settings can start a fetch without blocking
 * or pulling in the Learn chunk.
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
  // A language with no course file leaves the namespaces empty; i18next falls back.
  if (course) i18n.addResourceBundle(lng, 'course', course.default);
  if (learn) i18n.addResourceBundle(lng, 'learn', learn.default);
}
