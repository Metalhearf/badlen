import i18n from '../../i18n';
import { courseLoaded, registerCourse } from '../../i18n/courseBundles';

/**
 * The Learn area carries the course text and the glossary, several hundred kilobytes of
 * JSON that nothing else reads, so both namespaces are left out of the eager locale glob
 * in `i18n/index.ts` and registered here, from a module only the lazily loaded Learn chunk
 * imports.
 *
 * Only the language in use is fetched, since importing both puts half the chunk's weight
 * into text the reader is not reading. Splitting by language costs no extra round trip:
 * this chunk already sits behind a dynamic import the route waits for.
 *
 * The top-level await keeps the guarantee static imports gave for free, that the bundles
 * are registered before the page first renders; the call sites are inside a `lazy()`
 * route, so Suspense already covers the wait.
 */
await registerCourse(i18n.language);

/**
 * Switching language inside the Learn area needs the other language fetched and the tree
 * re-rendered once it lands. react-i18next binds to `languageChanged` and not to store
 * additions, so adding the bundle after that event has fired would leave the chapter
 * showing raw keys. Re-selecting the same language emits the event again, and
 * `registerCourse` returns immediately the second time, which stops this recurring.
 *
 * The top-level await above covers only the language in use when Learn was first opened;
 * every later change is this listener's business.
 */
i18n.on('languageChanged', (lng: string) => {
  if (courseLoaded(lng)) return;
  void registerCourse(lng).then(() => {
    // The event again rather than the language again, and only if that language is still
    // the one on screen. Several hundred kilobytes take their time: re-selecting the
    // language here would carry a reader who clicked EN then FR back to English, and it
    // would cancel a switch they had asked for in the meantime -- i18next drops the
    // result of a change once a later one has been requested.
    if (i18n.language === lng) i18n.emit('languageChanged', lng);
  });
});
