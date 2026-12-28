import i18n from './index';

/**
 * Fetching the What's new text for one language once the first screen is up, so it never
 * weighs on the boot bundle. Registered from the shell after its first paint: until the
 * chunk lands there is simply no card.
 */
const modules = import.meta.glob<{ default: Record<string, unknown> }>('./locales/*/whatsNew.json');

export async function registerWhatsNew(lng: string): Promise<void> {
  if (i18n.hasResourceBundle(lng, 'whatsNew')) return;
  const load = modules[`./locales/${lng}/whatsNew.json`];
  if (load) i18n.addResourceBundle(lng, 'whatsNew', (await load()).default);
}
