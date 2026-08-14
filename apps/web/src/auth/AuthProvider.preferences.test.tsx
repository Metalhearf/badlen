import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

/**
 * The provider against the preferences store, which is where the two meet badly.
 *
 * The store seeds itself synchronously from localStorage at import time, and the provider
 * starts with no user because `/auth/me` has not answered yet. Those two facts are only
 * observable together, and only if the store is imported after the cache is seeded — hence
 * the re-import per test, and hence this file rather than a case added next to the
 * restore-the-session ones, which import the provider once at the top.
 */
class FakeApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const get = vi.fn();
const post = vi.fn();
// Resolving rather than bare: `setPreference` chains `.catch` on what this returns, so a
// preference written from a page under test must not trip over an undefined.
const patch = vi.fn(async (_path: string, _body?: unknown) => ({}));

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
  },
  ApiError: FakeApiError,
  // The provider subscribes on mount; nothing here fires it, so the double is an
  // unsubscribe and nothing else.
  onSessionExpired: () => () => undefined,
}));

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
  vi.resetModules();
  const { AuthProvider, useAuth } = await import('./AuthProvider');
  const store = await import('../lib/preferences');

  function Probe() {
    const { user, loading, logout } = useAuth();
    return (
      <div>
        <span data-testid="who">{user ? user.username : 'anonymous'}</span>
        <span data-testid="settled">{loading ? 'no' : 'yes'}</span>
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

describe('AuthProvider et les preferences', () => {
  it('garde un choix local pendant que l identite est encore en vol', async () => {
    // The request never answers, so the provider stays on its initial null user: exactly
    // the first render, when the store holds nothing but what the cache just seeded.
    get.mockReturnValue(new Promise(() => {}));
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(get).toHaveBeenCalledWith('/auth/me');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it('garde ce choix local quand personne n est connecte', async () => {
    // Identity settled, and it is nobody: a reader on the sign-in page. Their palette and
    // their language are theirs, and nothing was signed out of.
    get.mockRejectedValue(new FakeApiError(401, 'unauthorized'));
    post.mockRejectedValue(new FakeApiError(401, 'unauthorized'));
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(screen.getByTestId('settled').textContent).toBe('yes');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', lang: 'en' });
  });

  it('garde les choix locaux d un compte dont le serveur ne tient rien', async () => {
    // The maintainer's case: the migration back-filled nothing, so `preferences` is null for
    // every account that existed before it.
    get.mockResolvedValue({ ...OWNER, preferences: null });
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:date': 'iso' });

    expect(screen.getByTestId('who').textContent).toBe('owner');
    expect(store.getPreferences()).toMatchObject({ skin: 'gruvbox', dateFormat: 'iso' });
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it('laisse le serveur gagner sur les cles qu il tient', async () => {
    get.mockResolvedValue({ ...OWNER, preferences: { skin: 'nord' } });
    const store = await mount({ 'badlen-skin': 'gruvbox', 'badlen:pref:lang': 'en' });

    expect(store.getPreferences().skin).toBe('nord');
    expect(store.getPreferences().lang).toBe('en');
  });

  it('oublie tout, magasin et cache, a une vraie deconnexion', async () => {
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
    expect(post).toHaveBeenCalledWith('/auth/logout', undefined);
    expect(localStorage.getItem('badlen-skin')).toBeNull();
    expect(localStorage.getItem('badlen:pref:lang')).toBeNull();
  });
});
