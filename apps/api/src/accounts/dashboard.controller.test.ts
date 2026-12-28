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
 * heading of one SCPI. The word was missing; what made it a defect nobody could see was
 * the fallback, which answered a question nobody asked and said nothing about it.
 *
 * So none of the three falls back any more, and the missing word is not the fix: the
 * accepted set is `ACCOUNT_CATEGORIES`, derived from the finer of the two groupings, so a
 * category added tomorrow is served rather than replaced.
 */
function makeController() {
  const dashboard = { build: vi.fn().mockResolvedValue({}) };
  const controller = new DashboardController(dashboard as never);
  const user = { id: 'u1' } as never;
  const call = async (
    window?: string,
    category?: string,
    composition?: string,
    series?: string,
  ) => {
    await controller.get(user, window, undefined, undefined, category, composition, series);
    return dashboard.build.mock.calls.at(-1)!;
  };
  /** The shortcut the route resolved, off the period it handed the service. */
  const windowOf = (args: unknown[]) => (args[1] as { window: string | null }).window;
  /** What the route refuses, as the sentence it refuses with. */
  const refusal = async (
    window?: string,
    category?: string,
    composition?: string,
    series?: string,
  ) => {
    const thrown = await controller
      .get(user, window, undefined, undefined, category, composition, series)
      .then(() => null)
      .catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(BadRequestException);
    const before = dashboard.build.mock.calls.length;
    // A refusal that has already asked the service for an answer is not a refusal.
    expect(before).toBe(0);
    return (thrown as BadRequestException).message;
  };
  return { call, refusal, windowOf, dashboard };
}

describe('DashboardController: filtering the parameters', () => {
  it('accepts the six categories the selector offers', async () => {
    const { call } = makeController();
    for (const c of ['investissement', 'courant', 'livret', 'crypto', 'crowdlending', 'autre']) {
      expect((await call('1y', c))[2]).toEqual([c]);
    }
  });

  it('accepts the categories only the API exposes too', async () => {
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
  it('accepts paper real estate, which has a screen of its own', async () => {
    const { call } = makeController();
    expect((await call('1y', 'papier'))[2]).toEqual(['papier']);
  });

  /* And every other one, one by one, from the derived list itself: whichever category is
     added next is in this loop the moment `accountCategoryOf` can return it. */
  it('accepts every category the application displays, one by one', async () => {
    const { call } = makeController();
    for (const c of ACCOUNT_CATEGORIES) {
      expect((await call('1y', c))[2], c).toEqual([c]);
    }
  });

  it('refuses an unknown category instead of serving the whole portfolio', async () => {
    const { refusal } = makeController();
    // It names what was sent and what is accepted, and the accepted set is the derived
    // one: a refusal cannot come to advertise a category the route no longer serves.
    const message = await refusal('1y', 'nimportequoi');
    expect(message).toContain('nimportequoi');
    for (const c of ACCOUNT_CATEGORIES) expect(message, c).toContain(c);
    // Case matters: these are keys, not words.
    expect(await makeController().refusal('1y', 'Investissement')).toContain('Investissement');
  });

  it('reads all as no category, and an empty parameter the same way', async () => {
    const { call } = makeController();
    expect((await call('1y', 'all'))[2]).toBeNull();
    expect((await call('1y', ''))[2]).toBeNull();
    expect((await call('1y'))[2]).toBeNull();
  });

  // The multi-select's own request: the reader ticks two boxes and the route has to
  // read them as one filter rather than as one category with a strange name.
  it('accepts several comma-separated categories', async () => {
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
  it('reads a list as a set, with no order and no repeat', async () => {
    const { call } = makeController();
    expect((await call('1y', 'crypto,livret'))[2]).toEqual(['crypto', 'livret']);
    expect((await call('1y', 'livret,crypto,livret'))[2]).toEqual(['crypto', 'livret']);
  });

  /**
   * A list this route cannot honour is refused whole, including the two shapes that used
   * to be quietly narrowed: one name in a list being a typo dropped that name, and `all`
   * beside a category dropped the `all`, a request for everything answered with one
   * category, silently.
   */
  it('refuses a list holding an unknown name, and all mixed with a category', async () => {
    expect(await makeController().refusal('1y', 'livret,nimportequoi')).toContain('nimportequoi');
    expect(await makeController().refusal('1y', 'nimportequoi,,autrechose')).toContain(
      'nimportequoi',
    );
    expect(await makeController().refusal('1y', 'all,livret')).toContain('all');
    // A trailing comma names an empty category, which is no category.
    expect(await makeController().refusal('1y', 'livret,')).toBeTruthy();
  });

  it('filters the window with 1y by default, and refuses an unknown word', async () => {
    const { call, windowOf } = makeController();
    expect(windowOf(await call('7d'))).toBe('7d');
    // Absent is not unknown: naming no window asks for this route's default.
    expect(windowOf(await call())).toBe('1y');
    expect(windowOf(await call(''))).toBe('1y');
    for (const w of TIME_WINDOWS) expect(windowOf(await call(w)), w).toBe(w);

    const message = await makeController().refusal('nimportequoi');
    expect(message).toContain('nimportequoi');
    for (const w of TIME_WINDOWS) expect(message, w).toContain(w);
  });

  /**
   * The third of the three. A caller asking for bands and handed a curve without them has
   * no way to tell that from a curve with nothing to decompose, which is the same silence
   * as the other two.
   */
  it('accepts one decomposition, and refuses another word rather than reading it as no', async () => {
    const { call } = makeController();
    expect((await call('1y', 'livret', 'accounts'))[3]).toBe(true);
    expect((await call('1y', 'livret'))[3]).toBe(false);
    expect((await call('1y', 'livret', ''))[3]).toBe(false);
    expect(await makeController().refusal('1y', 'livret', 'categories')).toContain('categories');
  });

  // The Evolution page read a 1 MB daily history for three figures (audit of every screen).
  it('hands the first point alone to a caller that asks for it, and refuses another cut', async () => {
    const { call } = makeController();
    expect((await call('all', 'all', undefined, 'first'))[4]).toBe(true);
    expect((await call('all'))[4]).toBe(false);
    expect(await makeController().refusal('all', 'all', undefined, 'last')).toContain('last');
  });
});
