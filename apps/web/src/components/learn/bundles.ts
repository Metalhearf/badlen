import i18n, { i18nReady } from '../../i18n';
import { courseLoaded, registerCourse } from '../../i18n/courseBundles';

/**
 * The course text and the glossary, hundreds of kilobytes nothing else reads, registered
 * from a module only the lazy Learn chunk imports, for the language in use only. The
 * top-level await registers them before the first render; the `lazy()` route's Suspense
 * covers the wait. After the first language: a chunk served from the cache can be evaluated
 * before i18next has one.
 */
await i18nReady;
await registerCourse(i18n.language);

/**
 * A language switch inside Learn: react-i18next re-renders on `languageChanged`, not on
 * store additions, so once the bundle lands the event is emitted again (`registerCourse`
 * returns at once the second time, which stops the recursion).
 */
i18n.on('languageChanged', (lng: string) => {
  if (courseLoaded(lng)) return;
  void registerCourse(lng).then(() => {
    // The event, not the language again, and only if still on screen: re-selecting would
    // undo a switch the reader made meanwhile.
    if (i18n.language === lng) i18n.emit('languageChanged', lng);
  });
});
