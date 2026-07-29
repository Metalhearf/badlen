import i18n from '../../i18n';
import courseFr from '../../i18n/locales/fr/course.json';
import courseEn from '../../i18n/locales/en/course.json';
import learnFr from '../../i18n/locales/fr/learn.json';
import learnEn from '../../i18n/locales/en/learn.json';

/**
 * The Learn area carries the course text and the glossary, several hundred
 * kilobytes of JSON that nothing else reads. Both namespaces are therefore left
 * out of the eager locale glob in `i18n/index.ts` and registered here, from a
 * module only the lazily loaded Learn chunk imports. Importing this file for its
 * side effect is enough: it runs before the first render of the page.
 */
if (!i18n.hasResourceBundle('fr', 'course')) {
  i18n.addResourceBundle('fr', 'course', courseFr);
  i18n.addResourceBundle('en', 'course', courseEn);
  i18n.addResourceBundle('fr', 'learn', learnFr);
  i18n.addResourceBundle('en', 'learn', learnEn);
}
