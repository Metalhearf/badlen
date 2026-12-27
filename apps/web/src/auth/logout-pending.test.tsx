import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { reloadModuleGraph } from '../test/modules';

installLocalStorage();

/**
 * Security audit of 26 December 2026, low finding: a sign-out whose request failed cleared
 * the screen and left the session alive, so the next load signed the same reader back in
 * on a shared household machine.
 */
const { get, post, ApiError } = await import('../test/doubles/api');

const OWNER = {
  id: 'owner-id',
  email: 'owner@badlen.test',
  username: 'owner',
  firstName: null,
  lastName: null,
  role: 'user',
  isDemo: false,
  preferences: {},
};

/** One page load: a fresh module graph, the way a reload is. */
async function load() {
  await reloadModuleGraph();
  const { AuthProvider, useAuth } = await import('./AuthProvider');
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
  await act(async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
}

afterEach(() => {
  cleanup();
  get.mockReset();
  post.mockReset();
  localStorage.clear();
});

describe('signing out while the API does not answer', () => {
  it('ends the session on the next load instead of restoring it', async () => {
    // The server session is alive until /auth/logout reaches it.
    let sessionAlive = true;
    get.mockImplementation(async () => {
      if (sessionAlive) return OWNER;
      throw new ApiError(401, 'unauthorized');
    });
    post.mockRejectedValue(new TypeError('fetch failed'));
    await load();
    expect(screen.getByTestId('who').textContent).toBe('owner');

    await act(async () => screen.getByRole('button', { name: 'logout' }).click());
    expect(screen.getByTestId('who').textContent).toBe('anonymous');

    // The API is back for the next load.
    cleanup();
    post.mockReset();
    post.mockImplementation(async (path: string) => {
      if (path === '/auth/logout') sessionAlive = false;
      return {};
    });
    await load();
    expect(post).toHaveBeenCalledWith('/auth/logout');
    expect(screen.getByTestId('who').textContent).toBe('anonymous');

    // Once done it is not asked again.
    cleanup();
    post.mockClear();
    await load();
    expect(post).not.toHaveBeenCalledWith('/auth/logout');
  });

  it('asks for nothing more after a sign-out the server answered', async () => {
    get.mockResolvedValue(OWNER);
    post.mockResolvedValue({});
    await load();
    await act(async () => screen.getByRole('button', { name: 'logout' }).click());
    expect(post).toHaveBeenCalledWith('/auth/logout');
    cleanup();
    post.mockClear();
    get.mockRejectedValue(new ApiError(401, 'unauthorized'));
    await load();
    expect(post).not.toHaveBeenCalledWith('/auth/logout');
  });
});
