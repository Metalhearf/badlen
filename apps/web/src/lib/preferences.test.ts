// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

vi.mock('./api', () => ({ api: { patch: vi.fn(async () => ({})) } }));

/**
 * The preferences store, which carries the whole risk of moving these values to the
 * account: a synchronous first paint, adopting what the server holds without erasing a
 * local choice the server has never heard of, and the legacy shapes already sitting in
 * readers' browsers.
 *
 * The module is re-imported per test because it seeds itself from localStorage at import
 * time — which is exactly the behaviour under test, and cannot be observed any other way.
 */
async function freshStore(seed: Record<string, string> = {}) {
  localStorage.clear();
  for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  vi.resetModules();
  return import('./preferences');
}

let api: { patch: ReturnType<typeof vi.fn> };

beforeEach(async () => {
  api = (await import('./api')).api as never;
  api.patch.mockClear();
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('le magasin de preferences : le cache synchrone', () => {
  it('est deja peuple a l import, sans attendre le serveur', async () => {
    // Quoted, as an older build left it: the store has to keep reading that shape.
    const store = await freshStore({ 'badlen:pref:lang': '"en"' });
    // No await between import and read: this is what keeps the first paint correct.
    expect(store.getPreferences().lang).toBe('en');
  });

  it('lit les deux cles ecrites en chaine nue par les anciennes versions', async () => {
    const store = await freshStore({ 'badlen-skin': 'dracula', 'badlen-theme-mode': 'dark' });
    expect(store.getPreferences().skin).toBe('dracula');
    expect(store.getPreferences().themeMode).toBe('dark');
  });

  it('lit la barre laterale, qui tenait un mot et non un booleen', async () => {
    expect((await freshStore({ 'badlen-sidebar': 'collapsed' })).getPreferences()).toMatchObject({
      sidebarCollapsed: true,
    });
    expect((await freshStore({ 'badlen-sidebar': 'expanded' })).getPreferences()).toMatchObject({
      sidebarCollapsed: false,
    });
  });

  it('ignore une valeur illisible au lieu de lever', async () => {
    // hiddenTiles is the one stored as JSON, so it is where a broken value can appear.
    const store = await freshStore({ 'badlen:insights:hidden': '{pas du json' });
    expect(store.getPreferences().hiddenTiles).toBeUndefined();
  });

  it('lit une fenetre laissee en JSON par une version anterieure', async () => {
    // The shape that made readDefaultWindow fall back to 1y for everyone who set it.
    const store = await freshStore({ 'badlen:pref:window': '"3m"' });
    expect(store.getPreferences().window).toBe('3m');
  });

  it('ne lit pas badlen-theme, l ancienne cle que ThemeProvider migre lui-meme', async () => {
    // Reading it here would resurrect a light/dark choice the reader has since replaced.
    const store = await freshStore({ 'badlen-theme': 'light' });
    expect(store.getPreferences().themeMode).toBeUndefined();
  });
});

describe('le magasin de preferences : ce que dit le serveur', () => {
  it('adopte les valeurs du serveur et les met en cache', async () => {
    const store = await freshStore();
    store.adoptServerPreferences({ skin: 'nord', window: '3m' });
    expect(store.getPreferences()).toMatchObject({ skin: 'nord', window: '3m' });
    expect(localStorage.getItem('badlen-skin')).toBe('nord');
    // Bare, not JSON: readDefaultWindow compares the raw value.
    expect(localStorage.getItem('badlen:pref:window')).toBe('3m');
  });

  it('n efface pas un choix local que le serveur ne connait pas', async () => {
    // The reader picked a palette before this ever synced; the server has only their
    // language. An adopt that overwrote everything would lose the palette.
    const store = await freshStore({ 'badlen-skin': 'gruvbox' });
    store.adoptServerPreferences({ lang: 'en' });
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
  });

  it('ne fait rien quand le serveur n a pas de preferences du tout', async () => {
    const store = await freshStore({ 'badlen-skin': 'ayu' });
    store.adoptServerPreferences(undefined);
    expect(store.getPreferences().skin).toBe('ayu');
  });

  it('previent ses abonnes a chaque adoption', async () => {
    const store = await freshStore();
    const vu = vi.fn();
    const stop = store.subscribeToPreferences(vu);
    store.adoptServerPreferences({ lang: 'en' });
    expect(vu).toHaveBeenCalledTimes(1);
    stop();
    store.adoptServerPreferences({ lang: 'fr' });
    expect(vu).toHaveBeenCalledTimes(1);
  });
});

describe('le magasin de preferences : ecrire', () => {
  it('applique la valeur, la met en cache, puis avertit le serveur', async () => {
    const store = await freshStore();
    store.setPreference('window', '7d');
    expect(store.getPreferences().window).toBe('7d');
    expect(localStorage.getItem('badlen:pref:window')).toBe('7d');
    expect(api.patch).toHaveBeenCalledWith('/auth/me/preferences', { window: '7d' });
  });

  it('n envoie que la cle changee, le serveur fusionnant le reste', async () => {
    const store = await freshStore();
    store.setPreference('lang', 'en');
    store.setPreference('skin', 'nord');
    expect(api.patch).toHaveBeenLastCalledWith('/auth/me/preferences', { skin: 'nord' });
  });

  it('garde la valeur meme si le serveur refuse', async () => {
    const store = await freshStore();
    api.patch.mockRejectedValueOnce(new Error('hors ligne'));
    store.setPreference('dateFormat', 'iso');
    // The reader can see the choice took effect; undoing it would be worse than a write
    // that lands on the next attempt.
    expect(store.getPreferences().dateFormat).toBe('iso');
    expect(localStorage.getItem('badlen:pref:date')).toBe('iso');
  });

  it('oublie tout a la deconnexion', async () => {
    const store = await freshStore({ 'badlen-skin': 'nord' });
    expect(store.getPreferences().skin).toBe('nord');
    store.clearPreferences();
    expect(store.getPreferences()).toEqual({});
  });

  it('efface aussi le cache, sinon le lecteur suivant relit celui du precedent', async () => {
    // The store alone is not enough: the seed at import time is what the next reader on
    // this browser gets, and it reads localStorage.
    const store = await freshStore({
      'badlen-skin': 'nord',
      'badlen:pref:lang': 'en',
      'badlen:insights:hidden': '["fees"]',
      'badlen:pref:hideAmounts': 'true',
    });
    store.clearPreferences();
    for (const key of [
      'badlen-skin',
      'badlen:pref:lang',
      'badlen:insights:hidden',
      'badlen:pref:hideAmounts',
    ]) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    // And the seed a reload runs finds nothing left, which is the actual guarantee: the
    // module is re-imported here for the same reason as above, because that is the reload.
    vi.resetModules();
    expect((await import('./preferences')).getPreferences()).toEqual({});
  });

  it('n oublie aucune cle : ce qu il efface est ce que le module ecrit', async () => {
    // The guard against drift. Every preference is written through the module's own setter,
    // so a key added to Preferences and to CACHE_KEY without being cleared fails here
    // rather than leaking to the next reader unnoticed.
    const store = await freshStore();
    store.setPreference('skin', 'nord');
    store.setPreference('themeMode', 'dark');
    store.setPreference('lang', 'en');
    store.setPreference('window', '3m');
    store.setPreference('dateFormat', 'iso');
    store.setPreference('hiddenTiles', ['fees']);
    store.setPreference('sidebarCollapsed', true);
    store.setPreference('amountsHidden', true);
    expect(localStorage.length).toBe(8);

    store.clearPreferences();
    expect(localStorage.length).toBe(0);
  });

  it('n a rien a effacer quand le stockage refuse, et ne leve pas', async () => {
    const store = await freshStore({ 'badlen-skin': 'nord' });
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('stockage indisponible');
    });
    expect(() => store.clearPreferences()).not.toThrow();
    expect(store.getPreferences()).toEqual({});
  });
});
