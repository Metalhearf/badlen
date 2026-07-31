import i18n from '../../i18n';

/**
 * The Learn area carries the course text and the glossary, several hundred
 * kilobytes of JSON that nothing else reads. Both namespaces are therefore left
 * out of the eager locale glob in `i18n/index.ts` and registered here, from a
 * module only the lazily loaded Learn chunk imports.
 *
 * Only the language in use is fetched. Importing both put 433 kB in the Learn
 * chunk, 48% of it text the reader was not reading — the same duplication the
 * eager glob already avoids for the rest of the app. Splitting by language costs no
 * extra round trip here, because this chunk sits behind a dynamic import the route
 * already waits for: it becomes two smaller fetches instead of one large one.
 *
 * The top-level await keeps the guarantee the static imports gave for free — that
 * the bundles are registered before the page first renders. The bare
 * `import './bundles'` at each call site now waits for this module, and those call
 * sites are themselves inside a `lazy()` route, so Suspense already covers it.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>([
  '../../i18n/locales/*/course.json',
  '../../i18n/locales/*/learn.json',
]);

async function register(lng: string): Promise<void> {
  if (i18n.hasResourceBundle(lng, 'course')) return;
  const load = (ns: string) => modules[`../../i18n/locales/${lng}/${ns}.json`];
  const [course, learn] = await Promise.all([load('course')?.(), load('learn')?.()]);
  // A language with no course file leaves the namespaces empty rather than
  // throwing: i18next then falls back the way it does for any missing key.
  if (course) i18n.addResourceBundle(lng, 'course', course.default);
  if (learn) i18n.addResourceBundle(lng, 'learn', learn.default);
}

await register(i18n.language);

/**
 * Switching language inside the Learn area needs the other language fetched, and
 * needs the tree to re-render once it lands. react-i18next binds to
 * `languageChanged` and not to store additions, so adding the bundle after that
 * event has already fired would leave the chapter showing raw keys. Re-selecting
 * the same language once the text is in emits the event again; `register` returns
 * immediately the second time, which is what stops this recurring.
 */
i18n.on('languageChanged', (lng: string) => {
  if (i18n.hasResourceBundle(lng, 'course')) return;
  void register(lng).then(() => i18n.changeLanguage(lng));
});
