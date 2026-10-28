import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { reloadModuleGraph } from '../test/modules';

installLocalStorage();

/**
 * The provider against the preferences store, which is where the two meet badly.
 *
 * The store seeds itself synchronously from localStorage at import time, and the provider
 * starts with no user because `/auth/me` has not answered yet. Those two facts are only
 * observable together, and only if the store is imported after the cache is seeded, hence
 * the re-import per test, and hence this file rather than a case added next to the
 * restore-the-session ones, which import the provider once at the top.
 */
// Resolving rather than bare: `setPreference` chains `.catch` on what this returns, so a
// preference written from a page under test must not trip over an undefined.
const { get, post, patch, ApiError } = await import('../test/doubles/api');

beforeEach(() => {
  patch.mockImplementation(async (_path: string, _body?: unknown) => ({}));
});

const OWNER = {
  id: 'owner-id',
  email: 'owner@badlen.test',
  username: 'owner',
  firstName: null,
  lastName: null,
  role: 'admin',
  isDemo: false,
};

/**
 * Seed the cache, mount the provider, and hand back the very store it is talking to.
 *
 * `useAuth` and `Probe` come from the same fresh import as the provider: taken from a
 * module imported before the reset, the context would be a different object and the hook
 * would throw.
 */
async function mount(seed: Record<string, string> = {}) {
  localStorage.clear();
  for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  await reloadModuleGraph();
  const { AuthProvider, useAuth } = await import('./AuthProvider');
  const store = await import('../lib/preferences');

  function Probe() {
    const { user, loading, logout } = useAuth();
    return (
      <div>
        <span data-testid="who">{user ? user.username : 'anonymous'}</span>
        <span data-testid="settled">{loading ? 'no' : 'yes'}</span>
        {/* What a calculator reads in its first render under the signed-in reader. */}
        <span data-testid="salary">
          {user ? String(localStorage.getItem('badlen:outils:salaire:brut')) : ''}
        </span>
        <button onClick={() => void logout()}>logout</button>
      </div>
    );
  }

  // Mounting inside `act` drains what the provider does on arrival: the `/auth/me` call,
  // the silent refresh a 401 leads to, the state each one settles on and the effect that
  // adopts the preferences, before this returns. What the tests below assert is then
  // already true, so none of them has to poll for it against a wall clock it does not own.
  await act(async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
  return store;
}

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
  patch.mockClear();
  localStorage.clear();
});

describe('AuthProvider and the preferences', () => {
  it('keeps a local choice while the identity is still in flight', async () => {
    // The request never answers, so the provider stays on its initial null user: exactly
    // the first render, when the store holds nothing but what the cache just seeded.
    get.mockReturnValue(new Promise(() => {}));
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(get).toHaveBeenCalledWith('/auth/me');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it('keeps that local choice when nobody is signed in', async () => {
    // Identity settled, and it is nobody: a reader on the sign-in page. Their palette and
    // their language are theirs, and nothing was signed out of.
    get.mockRejectedValue(new ApiError(401, 'unauthorized'));
    post.mockRejectedValue(new ApiError(401, 'unauthorized'));
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(screen.getByTestId('settled').textContent).toBe('yes');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
  });

  it('keeps the local choices of an account the server holds nothing for', async () => {
    // The migration back-filled nothing, so `preferences` is null for every account
    // older than it.
    get.mockResolvedValue({ ...OWNER, preferences: null });
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:date': 'iso' });

    expect(screen.getByTestId('who').textContent).toBe('owner');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', dateFormat: 'iso' });
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it("never shows another account's typed figures, a browser closed without signing out", async () => {
    get.mockResolvedValue({ ...OWNER, preferences: {} });
    const store = await mount({
      'badlen:owner': 'previous-reader',
      'badlen:outils:salaire:brut': '"4321"',
      'badlen-skin': 'gruvbox',
    });

    expect(screen.getByTestId('salary').textContent).toBe('null');
    expect(localStorage.getItem('badlen-skin')).toBeNull();
    expect(store.getPreferences().skin).toBeUndefined();
    expect(localStorage.getItem('badlen:owner')).toBe(OWNER.id);
  });

  it('lets the server win on the keys it does hold', async () => {
    get.mockResolvedValue({ ...OWNER, preferences: { skin: 'nord' } });
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(store.getPreferences().skin).toBe('nord');
    expect(store.getPreferences().lang).toBe('en');
  });

  it('forgets everything, store and cache, on a real sign-out', async () => {
    get.mockResolvedValue({ ...OWNER, preferences: { skin: 'nord', lang: 'en' } });
    post.mockResolvedValue({});
    const store = await mount();

    expect(screen.getByTestId('who').textContent).toBe('owner');
    expect(localStorage.getItem('badlen-skin')).toBe('nord');

    // The clearing happens in an effect, and a committed render is not proof that the
    // effect after it has run, so the store is what gets asserted and not the rendered
    // name. `act` is what makes that assertion safe to write plainly: signing out is a
    // resolved promise, a state update and the effect that follows it, and `act` drains
    // all three before returning. Polling for them instead gave the whole chain a 1000 ms
    // wall-clock budget, and on a machine with other work on it that budget is not
    // anyone's to count on. Nothing here waits on the clock now.
    await act(async () => {
      screen.getByRole('button', { name: 'logout' }).click();
    });
    expect(store.getPreferences()).toEqual({});

    expect(screen.getByTestId('who').textContent).toBe('anonymous');
    expect(post).toHaveBeenCalledWith('/auth/logout');
    expect(localStorage.getItem('badlen-skin')).toBeNull();
    expect(localStorage.getItem('badlen:pref:lang')).toBeNull();
  });
});
