// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import './bundles';

/**
 * The Learn chunk fetches only the language in use (both would be 48 % of 433 kB more),
 * which is safe only if the text is registered before render and a switch brings the other
 * in. The bare import above is the page's own, top-level await included.
 */
describe('the bundles of the Learn area', () => {
  it('has registered the active language before the module can be imported', () => {
    // No await: without the top-level await this would run before the JSON lands.
    expect(i18n.hasResourceBundle(i18n.language, 'course')).toBe(true);
    expect(i18n.hasResourceBundle(i18n.language, 'learn')).toBe(true);
  });

  it('does not load the language that is not in use', () => {
    const other = i18n.language === 'en' ? 'fr' : 'en';
    expect(i18n.hasResourceBundle(other, 'course')).toBe(false);
  });

  it('fetches the second language on a switch, and answers a translated key', async () => {
    const depart = i18n.language;
    const other = depart === 'en' ? 'fr' : 'en';

    await i18n.changeLanguage(other);
    // Several ticks: wait on the condition, not a delay.
    await vi.waitFor(() => expect(i18n.hasResourceBundle(other, 'course')).toBe(true));

    // A real key, so an empty bundle fails.
    const title = i18n.t('chapters.0.title', { ns: 'course', lng: other });
    expect(title).not.toBe('chapters.0.title');
    expect(title.length).toBeGreaterThan(0);

    await i18n.changeLanguage(depart);
  });
});
