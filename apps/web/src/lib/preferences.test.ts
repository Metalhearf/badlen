// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorage } from '../test/localStorage';
import { reloadModuleGraph } from '../test/modules';

installLocalStorage();

const { patch } = await import('../test/doubles/api');

/**
 * The preferences store, which carries the whole risk of moving these values to the
 * account: a synchronous first paint, adopting what the server holds without erasing a
 * local choice the server has never heard of, and the legacy shapes already sitting in
 * readers' browsers.
 *
 * The module is re-imported per test because it seeds itself from localStorage at import
 * time, which is exactly the behaviour under test, and cannot be observed any other way.
 */
async function freshStore(seed: Record<string, string> = {}) {
  localStorage.clear();
  for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  await reloadModuleGraph();
  return import('./preferences');
}

beforeEach(() => {
  patch.mockResolvedValue({});
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the preferences store: the synchronous cache', () => {
  it('is already filled at import time, without waiting for the server', async () => {
    // Quoted, as an older build left it: the store has to keep reading that shape.
    const store = await freshStore({ 'badlen:pref:lang': '"en"' });
    // No await between import and read: this is what keeps the first paint correct.
    expect(store.getPreferences().lang).toBe('en');
  });

  it('reads the two keys older builds wrote as bare strings', async () => {
    const store = await freshStore({ 'badlen-skin': 'dracula', 'badlen-theme-mode': 'dark' });
    expect(store.getPreferences().skin).toBe('dracula');
    expect(store.getPreferences().themeMode).toBe('dark');
  });

  it('has the gradient on the first paint, read from the bare string it is cached as', async () => {
    const store = await freshStore({ 'badlen-gradient': 'ribbon' });
    expect(store.getPreferences().gradient).toBe('ribbon');
  });

  it('reads the sidebar key, which held a word and not a boolean', async () => {
    expect((await freshStore({ 'badlen-sidebar': 'collapsed' })).getPreferences()).toMatchObject({
      sidebarCollapsed: true,
    });
    expect((await freshStore({ 'badlen-sidebar': 'expanded' })).getPreferences()).toMatchObject({
      sidebarCollapsed: false,
    });
  });

  it('ignores an unreadable value instead of throwing', async () => {
    // hiddenTiles is the one stored as JSON, so it is where a broken value can appear.
    const store = await freshStore({ 'badlen:insights:hidden': '{pas du json' });
    expect(store.getPreferences().hiddenTiles).toBeUndefined();
  });

  it('reads a window an older build left JSON-encoded', async () => {
    // The shape that made readDefaultWindow fall back to 1y for everyone who set it.
    const store = await freshStore({ 'badlen:pref:window': '"3m"' });
    expect(store.getPreferences().window).toBe('3m');
  });

  it('does not read badlen-theme, the older key ThemeProvider migrates itself', async () => {
    // Reading it here would resurrect a light/dark choice the reader has since replaced.
    const store = await freshStore({ 'badlen-theme': 'light' });
    expect(store.getPreferences().themeMode).toBeUndefined();
  });
});

describe('the preferences store: what the server says', () => {
  it('adopts the server values and caches them', async () => {
    const store = await freshStore();
    store.adoptServerPreferences({ skin: 'nord', window: '3m' });
    expect(store.getPreferences()).toMatchObject({ skin: 'nord', window: '3m' });
    expect(localStorage.getItem('badlen-skin')).toBe('nord');
    // Bare, not JSON: readDefaultWindow compares the raw value.
    expect(localStorage.getItem('badlen:pref:window')).toBe('3m');
  });

  it('adopts the gradient the server holds and caches it bare for the next first paint', async () => {
    const store = await freshStore();
    store.adoptServerPreferences({ gradient: 'satin' });
    expect(store.getPreferences().gradient).toBe('satin');
    expect(localStorage.getItem('badlen-gradient')).toBe('satin');
  });

  it('does not erase a local choice the server does not know about', async () => {
    // The reader picked a palette before this ever synced; the server has only their
    // language. An adopt that overwrote everything would lose the palette.
    const store = await freshStore({ 'badlen-skin': 'gruvbox' });
    store.adoptServerPreferences({ lang: 'en' });
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
  });

  it('does nothing when the server holds no preferences at all', async () => {
    const store = await freshStore({ 'badlen-skin': 'ayu' });
    store.adoptServerPreferences(undefined);
    expect(store.getPreferences().skin).toBe('ayu');
  });

  it('tells its subscribers on every adoption', async () => {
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

describe('the preferences store: writing', () => {
  it('applies the value, caches it, then tells the server', async () => {
    const store = await freshStore();
    store.setPreference('window', '7d');
    expect(store.getPreferences().window).toBe('7d');
    expect(localStorage.getItem('badlen:pref:window')).toBe('7d');
    // Awaited, not asserted straight away: the store fetches the transport when the first
    // write needs it, so the PATCH leaves a tick after the value is already on screen.
    await vi.waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { window: '7d' }),
    );
  });

  it('sends only the key that changed, the server merging the rest', async () => {
    const store = await freshStore();
    store.setPreference('lang', 'en');
    store.setPreference('skin', 'nord');
    await vi.waitFor(() =>
      expect(patch).toHaveBeenLastCalledWith('/auth/me/preferences', { skin: 'nord' }),
    );
  });

  it('keeps the value even when the server refuses', async () => {
    const store = await freshStore();
    patch.mockRejectedValueOnce(new Error('hors ligne'));
    store.setPreference('dateFormat', 'iso');
    // The reader can see the choice took effect; undoing it would be worse than a write
    // that lands on the next attempt.
    expect(store.getPreferences().dateFormat).toBe('iso');
    expect(localStorage.getItem('badlen:pref:date')).toBe('iso');
  });

  it('forgets everything on sign-out', async () => {
    const store = await freshStore({ 'badlen-skin': 'nord' });
    expect(store.getPreferences().skin).toBe('nord');
    store.clearPreferences();
    expect(store.getPreferences()).toEqual({});
  });

  it('clears the cache too, or the next reader reads the previous one back', async () => {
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
    await reloadModuleGraph();
    expect((await import('./preferences')).getPreferences()).toEqual({});
  });

  /**
   * The residue the eleven-key inventory left for the next account on the browser.
   *
   * The calculators under Outils and the held-lines tables write through
   * `usePersistentState`, outside the preferences table, and they hold figures the
   * reader typed and the server never saw. The clear named what it wrote, so all of it
   * survived a sign-out and was seeded straight back into the forms.
   */
  it('forgets what the reader typed into the calculators and the tables', async () => {
    const store = await freshStore({
      'badlen:tools:salary:monthlyGross': '9999',
      'badlen:tools:loan:amount': '250000',
      'badlen:accounts:assets:account:filter': '{"search":"secret-search"}',
      'badlen:nav:sections': '{"patrimoine":true}',
      'badlen:course:read': '{"les-bases":[0,1]}',
      'badlen-skin': 'nord',
    });

    store.clearPreferences();

    expect(localStorage.length).toBe(0);
  });

  it('keeps the short list that survives a sign-out on purpose', async () => {
    // Device state rather than the reader's: the next person is served the same build,
    // and showing them a notice somebody already waved away says nothing about who was
    // here. Anything not on that list goes, which is the direction of the default.
    const store = await freshStore({
      'badlen:update:dismissed': '1.4.0',
      'badlen:tools:salary:monthlyGross': '9999',
    });

    store.clearPreferences();

    expect(localStorage.getItem('badlen:update:dismissed')).toBe('1.4.0');
    expect(localStorage.getItem('badlen:tools:salary:monthlyGross')).toBeNull();
  });

  it('leaves alone what this application did not write', async () => {
    const store = await freshStore({ 'autre-app:token': 'pas-le-notre', 'badlen-skin': 'nord' });

    store.clearPreferences();

    expect(localStorage.getItem('autre-app:token')).toBe('pas-le-notre');
    expect(localStorage.getItem('badlen-skin')).toBeNull();
  });

  it('forgets no key: what it clears is what the module writes', async () => {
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

  it('has nothing to clear when storage refuses, and does not throw', async () => {
    const store = await freshStore({ 'badlen-skin': 'nord' });
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('stockage indisponible');
    });
    expect(() => store.clearPreferences()).not.toThrow();
    expect(store.getPreferences()).toEqual({});
  });
});

describe('the preferences store: a browser another account left', () => {
  const stored = () =>
    Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map((k) => [
        k,
        localStorage.getItem(k),
      ]),
    );
  const left = {
    'badlen:owner': 'reader-a',
    'badlen:tools:salary:gross': '"4321"',
    'badlen:course:lessons': '{"done":["regle-des-72"]}',
    'badlen-skin': 'dracula',
    'badlen:pref:lang': 'en',
    'badlen:update:dismissed': '1.2.3',
  };

  it('is emptied for the next reader, but the language and what belongs to the browser', async () => {
    const store = await freshStore(left);
    store.claimStoreFor('reader-b');
    expect(stored()).toEqual({
      'badlen:owner': 'reader-b',
      'badlen:pref:lang': 'en',
      'badlen:update:dismissed': '1.2.3',
    });
    expect(store.getPreferences()).toEqual({ lang: 'en' });
  });

  it('is left as it is for the account that wrote it', async () => {
    const store = await freshStore(left);
    store.claimStoreFor('reader-a');
    expect(stored()).toEqual(left);
    expect(store.getPreferences().skin).toBe('dracula');
  });

  it('tells a tab still on one reader that another has signed in elsewhere', async () => {
    // A window that only dispatches events, which is all this needs of a browser.
    vi.stubGlobal('window', new EventTarget());
    const store = await freshStore(left);
    const other = vi.fn();
    const stop = store.watchOwner('reader-a', other);
    const claimed = (newValue: string) =>
      window.dispatchEvent(Object.assign(new Event('storage'), { key: 'badlen:owner', newValue }));
    claimed('reader-a');
    expect(other).not.toHaveBeenCalled();
    claimed('reader-b');
    expect(other).toHaveBeenCalledTimes(1);
    stop();
    claimed('reader-c');
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('is adopted whole when no account has claimed it yet', async () => {
    const { 'badlen:owner': _, ...unclaimed } = left;
    const store = await freshStore(unclaimed);
    store.claimStoreFor('reader-b');
    expect(stored()).toEqual({ ...unclaimed, 'badlen:owner': 'reader-b' });
    expect(store.getPreferences().skin).toBe('dracula');
  });
});

describe('dateFormatter', () => {
  // The overview built one Intl.DateTimeFormat per row of a 5 841-row history: 785 ms
  // on a phone slowed four times (audit of every screen).
  it('builds one formatter per locale and options, and a new one for another language', async () => {
    const { dateFormatter } = await freshStore();
    const opts = { day: '2-digit', month: 'short', year: 'numeric' } as const;
    expect(dateFormatter('fr-FR', opts)).toBe(dateFormatter('fr-FR', { ...opts }));
    expect(dateFormatter('fr-FR', opts)).not.toBe(dateFormatter('en-GB', opts));
    expect(dateFormatter('fr-FR', opts)).not.toBe(dateFormatter('fr-FR', { month: 'short' }));
    expect(dateFormatter('fr-FR', opts).format(new Date(2026, 0, 12))).toBe('12 janv. 2026');
    expect(dateFormatter('en-GB', opts).format(new Date(2026, 0, 12))).toBe('12 Jan 2026');
  });
});
