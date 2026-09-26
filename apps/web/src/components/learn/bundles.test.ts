// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import './bundles';

/**
 * The Learn chunk fetches the language in use rather than both languages of the
 * course text, which would be 48% of 433 kB the reader is not reading. That is only
 * safe if two things hold: the text is registered before the page renders, and
 * switching language brings the other one in rather than showing raw keys.
 *
 * Both are asserted here rather than in a browser, because both are decided by
 * this module alone. The bare `import './bundles'` above is the same one the page
 * makes, so its top-level await is what these tests observe.
 */
describe('the bundles of the Learn area', () => {
  it('has registered the active language before the module can be imported', () => {
    // No await here on purpose: if the top-level await did not hold the import,
    // this assertion runs before the JSON lands and fails.
    expect(i18n.hasResourceBundle(i18n.language, 'course')).toBe(true);
    expect(i18n.hasResourceBundle(i18n.language, 'learn')).toBe(true);
  });

  it('does not load the language that is not in use', () => {
    const autre = i18n.language === 'en' ? 'fr' : 'en';
    expect(i18n.hasResourceBundle(autre, 'course')).toBe(false);
  });

  it('fetches the second language on a switch, and answers a translated key', async () => {
    const depart = i18n.language;
    const autre = depart === 'en' ? 'fr' : 'en';

    await i18n.changeLanguage(autre);
    // The listener fetches the JSON as a module, so this resolves over several
    // ticks rather than one: wait on the condition, not on a delay.
    await vi.waitFor(() => expect(i18n.hasResourceBundle(autre, 'course')).toBe(true));

    // A real key, so this fails if the bundle is registered but empty.
    const titre = i18n.t('chapters.0.title', { ns: 'course', lng: autre });
    expect(titre).not.toBe('chapters.0.title');
    expect(titre.length).toBeGreaterThan(0);

    await i18n.changeLanguage(depart);
  });
});
