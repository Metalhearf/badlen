// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { TIME_WINDOWS } from '@badlen/shared';
import { AccountsController } from './accounts.controller';
import { DashboardController } from './dashboard.controller';
import { windowAsked } from './window-param';

/**
 * The three routes that take `?window=`, held against one another.
 *
 * They read one parameter against one list. Read in three places, one of them stops
 * agreeing with the other two: `GET /dashboard` refusing a word it has no window for
 * while `GET /accounts/variations` and `GET /accounts/:id/performance` answer for a year
 * instead is a value nobody could honour replaced by a plausible one, with nothing in the
 * answer saying so. A reader pressing a chip on the Performance tab then compares a
 * figure over a week with a figure over a year and has no way of telling.
 *
 * So the assertion is not that each route refuses something. It is that the three refuse
 * the same values, accept the same values, and say the same sentence, which is what
 * having one function for it buys.
 */

/**
 * Words no window of this application is spelled with. The case ones are deliberate:
 * these are keys and not words, exactly as the categories of `GET /dashboard` are, and
 * `YTD` is the label the chip draws rather than the value it sends. `tout` is `all` in
 * the other language of the interface, which is the shape of mistake a hand-written
 * address really makes. `4y` is a year count the chips do not offer, sitting between two
 * they do.
 */
const INVENTED = ['nimportequoi', '1Y', '7D', 'YTD', '4y', '1y ', ' 1y', 'tout', '0'];

/** A refusal, as the sentence it refuses with. */
function refusalOf(fn: () => unknown): string {
  let thrown: unknown = null;
  try {
    fn();
  } catch (e) {
    thrown = e;
  }
  expect(thrown).toBeInstanceOf(BadRequestException);
  return (thrown as BadRequestException).message;
}

describe('windowAsked: the window asked for, or a refusal', () => {
  it('serves the named window, one by one', () => {
    for (const w of TIME_WINDOWS) expect(windowAsked(w, '1y'), w).toBe(w);
  });

  // Absent is not unknown: naming no window asks for the route's own default, which is
  // the documented behaviour.
  it("serves the route's default when no window is named", () => {
    expect(windowAsked(undefined, '1y')).toBe('1y');
    expect(windowAsked('', '1y')).toBe('1y');
    expect(windowAsked(undefined, '7d')).toBe('7d');
  });

  it('refuses an invented window naming it, with the ones that exist', () => {
    for (const sent of INVENTED) {
      const message = refusalOf(() => windowAsked(sent, '1y'));
      expect(message, sent).toContain(sent);
      for (const w of TIME_WINDOWS) expect(message, `${sent} / ${w}`).toContain(w);
    }
  });
});

/**
 * And the three routes themselves, because a function nobody calls proves nothing. Each
 * is driven with an invented window and asked twice: that it refused, and that it did not
 * reach its service first. A refusal that has already computed the answer is not a
 * refusal, it is a 400 over a figure that was read anyway.
 */
describe('The three routes that take ?window=', () => {
  function dashboard() {
    const service = { build: vi.fn().mockResolvedValue({}) };
    const controller = new DashboardController(service as never);
    return {
      service,
      served: async (window?: string) => {
        await controller.get({ id: 'u1' } as never, window, undefined, undefined, 'all');
        return (service.build.mock.calls.at(-1)![1] as { window: string | null }).window;
      },
      refused: async (window: string) => {
        const thrown = await controller
          .get({ id: 'u1' } as never, window, undefined, undefined, 'all')
          .then(() => null)
          .catch((e: unknown) => e);
        expect(thrown).toBeInstanceOf(BadRequestException);
        expect(service.build).not.toHaveBeenCalled();
        return (thrown as BadRequestException).message;
      },
    };
  }

  function accounts() {
    const performance = {
      forAllAccounts: vi.fn().mockResolvedValue({}),
      forAccount: vi.fn().mockResolvedValue({}),
    };
    const controller = new AccountsController(
      null as never,
      performance as never,
      null as never,
      null as never,
    );
    return { performance, controller };
  }

  it('serves the named window, and the default when none is named', async () => {
    for (const w of TIME_WINDOWS) {
      expect(await dashboard().served(w), w).toBe(w);

      const variations = accounts();
      await variations.controller.variations({ id: 'u1' } as never, w);
      expect(variations.performance.forAllAccounts).toHaveBeenCalledWith('u1', w);

      const one = accounts();
      await one.controller.accountPerformance({ id: 'u1' } as never, 'acc-1', w);
      expect(one.performance.forAccount).toHaveBeenCalledWith(
        'u1',
        'acc-1',
        expect.objectContaining({ window: w }),
      );
    }

    expect(await dashboard().served()).toBe('1y');
    const variations = accounts();
    await variations.controller.variations({ id: 'u1' } as never, undefined);
    expect(variations.performance.forAllAccounts).toHaveBeenCalledWith('u1', '1y');
    const one = accounts();
    await one.controller.accountPerformance({ id: 'u1' } as never, 'acc-1', undefined);
    expect(one.performance.forAccount).toHaveBeenCalledWith(
      'u1',
      'acc-1',
      expect.objectContaining({ window: '1y' }),
    );
  });

  it('refuses an invented window on all three, computing nothing', async () => {
    for (const sent of INVENTED) {
      const onDashboard = await dashboard().refused(sent);

      const variations = accounts();
      expect(
        refusalOf(() => variations.controller.variations({ id: 'u1' } as never, sent)),
        sent,
      ).toBe(onDashboard);
      expect(variations.performance.forAllAccounts, sent).not.toHaveBeenCalled();

      const one = accounts();
      expect(
        refusalOf(() => one.controller.accountPerformance({ id: 'u1' } as never, 'acc-1', sent)),
        sent,
      ).toBe(onDashboard);
      expect(one.performance.forAccount, sent).not.toHaveBeenCalled();
    }
  });
});
