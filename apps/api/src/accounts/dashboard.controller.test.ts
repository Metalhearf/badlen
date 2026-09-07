import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ACCOUNT_CATEGORIES, TIME_WINDOWS } from '@badlen/shared';
import { DashboardController } from './dashboard.controller';

/**
 * The three query parameters, and the shape all three used to share: a value the route
 * did not understand was silently replaced by another one.
 *
 * On `category` that was a live defect for as long as the Pierre-papier screen existed.
 * `papier` is a category `accountCategoryOf` produces and `ACCOUNT_CATEGORY` does not
 * carry, the route validated against the second, and the fallback served the reader's
 * whole net worth: 234 000 to 247 000 EUR and "+20 995,17 EUR de variation" under the
 * heading of one SCPI. The word was missing; what made it a defect the maintainer could not
 * see was the fallback, which answered a question nobody asked and said nothing about it.
 *
 * So none of the three falls back any more, and the missing word is not the fix: the
 * accepted set is `ACCOUNT_CATEGORIES`, derived from the finer of the two groupings, so a
 * category added tomorrow is served rather than replaced.
 */
function makeController() {
  const dashboard = { build: vi.fn().mockResolvedValue({}) };
  const controller = new DashboardController(dashboard as never);
  const user = { id: 'u1' } as never;
  const call = async (window?: string, category?: string, composition?: string) => {
    await controller.get(user, window, category, composition);
    return dashboard.build.mock.calls.at(-1)!;
  };
  /** What the route refuses, as the sentence it refuses with. */
  const refusal = async (window?: string, category?: string, composition?: string) => {
    const thrown = await controller
      .get(user, window, category, composition)
      .then(() => null)
      .catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(BadRequestException);
    const before = dashboard.build.mock.calls.length;
    // A refusal that has already asked the service for an answer is not a refusal.
    expect(before).toBe(0);
    return (thrown as BadRequestException).message;
  };
  return { call, refusal, dashboard };
}

describe('DashboardController: filtrage des parametres', () => {
  it('accepte les six categories que le selecteur propose', async () => {
    const { call } = makeController();
    for (const c of ['investissement', 'courant', 'livret', 'crypto', 'crowdlending', 'autre']) {
      expect((await call('1y', c))[2]).toEqual([c]);
    }
  });

  it('accepte aussi les categories que seul l API expose', async () => {
    const { call } = makeController();
    // Real categories with real accounts, absent from Dashboard.tsx's selector.
    for (const c of ['passif', 'immobilier', 'objets']) {
      expect((await call('1y', c))[2]).toEqual([c]);
    }
  });

  /**
   * The category of the defect, and the one the whole change is about: a page exists for
   * it, an address exists for it, and the route did not know the word.
   */
  it('accepte la pierre-papier, qui a un ecran et n etait pas dans la liste', async () => {
    const { call } = makeController();
    expect((await call('1y', 'papier'))[2]).toEqual(['papier']);
  });

  /* And every other one, one by one, from the derived list itself: whichever category is
     added next is in this loop the moment `accountCategoryOf` can return it. */
  it('accepte chaque categorie que l application affiche, une par une', async () => {
    const { call } = makeController();
    for (const c of ACCOUNT_CATEGORIES) {
      expect((await call('1y', c))[2], c).toEqual([c]);
    }
  });

  it('refuse une categorie inconnue au lieu de rendre tout le patrimoine', async () => {
    const { refusal } = makeController();
    // It names what was sent and what is accepted, and the accepted set is the derived
    // one: a refusal cannot come to advertise a category the route no longer serves.
    const message = await refusal('1y', 'nimportequoi');
    expect(message).toContain('nimportequoi');
    for (const c of ACCOUNT_CATEGORIES) expect(message, c).toContain(c);
    // La casse compte: ce sont des cles, pas des mots.
    expect(await makeController().refusal('1y', 'Investissement')).toContain('Investissement');
  });

  it('traite all comme aucune categorie, et un parametre vide de meme', async () => {
    const { call } = makeController();
    expect((await call('1y', 'all'))[2]).toBeNull();
    expect((await call('1y', ''))[2]).toBeNull();
    expect((await call('1y'))[2]).toBeNull();
  });

  // The multi-select's own request: the reader ticks two boxes and the route has to
  // read them as one filter rather than as one category with a strange name.
  it('accepte plusieurs categories separees par des virgules', async () => {
    const { call } = makeController();
    expect((await call('1y', 'livret,crypto'))[2]).toEqual(['crypto', 'livret']);
    expect((await call('1y', 'courant,livret,investissement'))[2]).toEqual([
      'courant',
      'investissement',
      'livret',
    ]);
  });

  // One set, one answer, one cache entry: the order the boxes were ticked in is not
  // part of the question, and neither is a name sent twice.
  it('lit une liste comme un ensemble, sans ordre ni doublon', async () => {
    const { call } = makeController();
    expect((await call('1y', 'crypto,livret'))[2]).toEqual(['crypto', 'livret']);
    expect((await call('1y', 'livret,crypto,livret'))[2]).toEqual(['crypto', 'livret']);
  });

  /**
   * A list this route cannot honour is refused whole, including the two shapes that used
   * to be quietly narrowed: one name in a list being a typo dropped that name, and `all`
   * beside a category dropped the `all` -- a request for everything answered with one
   * category, silently.
   */
  it('refuse une liste dont un nom est inconnu, et all melange a une categorie', async () => {
    expect(await makeController().refusal('1y', 'livret,nimportequoi')).toContain('nimportequoi');
    expect(await makeController().refusal('1y', 'nimportequoi,,autrechose')).toContain(
      'nimportequoi',
    );
    expect(await makeController().refusal('1y', 'all,livret')).toContain('all');
    // A trailing comma names an empty category, which is no category.
    expect(await makeController().refusal('1y', 'livret,')).toBeTruthy();
  });

  it('filtre la fenetre comme avant, avec 1y par defaut, mais refuse un mot inconnu', async () => {
    const { call } = makeController();
    expect((await call('7d'))[1]).toBe('7d');
    // Absent is not unknown: naming no window asks for this route's default.
    expect((await call())[1]).toBe('1y');
    expect((await call(''))[1]).toBe('1y');
    for (const w of TIME_WINDOWS) expect((await call(w))[1], w).toBe(w);

    const message = await makeController().refusal('nimportequoi');
    expect(message).toContain('nimportequoi');
    for (const w of TIME_WINDOWS) expect(message, w).toContain(w);
  });

  /**
   * The third of the three. A caller asking for bands and handed a curve without them has
   * no way to tell that from a curve with nothing to decompose, which is the same silence
   * as the other two.
   */
  it('n accepte qu une decomposition, et refuse un autre mot plutot que de dire non', async () => {
    const { call } = makeController();
    expect((await call('1y', 'livret', 'accounts'))[3]).toBe(true);
    expect((await call('1y', 'livret'))[3]).toBe(false);
    expect((await call('1y', 'livret', ''))[3]).toBe(false);
    expect(await makeController().refusal('1y', 'livret', 'categories')).toContain('categories');
  });
});
