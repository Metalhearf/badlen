// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pages, preloadRoute } from './routeChunks';

afterEach(() => {
  vi.restoreAllMocks();
});

const spyAll = () =>
  Object.fromEntries(
    Object.keys(pages).map((name) => [
      name,
      vi.spyOn(pages, name as keyof typeof pages).mockResolvedValue({} as never),
    ]),
  );

describe('preloadRoute', () => {
  it.each([
    ['/', 'Dashboard'],
    ['/operations', 'Accounts'],
    ['/livret/compte/a1/operations', 'Accounts'],
    ['/immobilier', 'RealEstate'],
    ['/immobilier/compte/a1', 'Accounts'],
    ['/reglages/securite', 'Settings'],
  ])('fetches the chunk %s mounts, and only that one', (path, page) => {
    const spies = spyAll();
    preloadRoute(path);
    for (const [name, spy] of Object.entries(spies)) {
      expect(spy).toHaveBeenCalledTimes(name === page ? 1 : 0);
    }
  });

  it('fetches nothing for an address outside the protected pages', () => {
    const spies = spyAll();
    preloadRoute('/connexion');
    preloadRoute('/nulle-part');
    // Names every object inherits, which a lookup must not mistake for a page.
    for (const name of ['constructor', 'toString', '__proto__']) preloadRoute(`/${name}`);
    for (const spy of Object.values(spies)) expect(spy).not.toHaveBeenCalled();
  });
});
