import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';

/**
 * Two controls, one truth.
 *
 * Masking the amounts is offered twice: from the user menu at the foot of the sidebar,
 * where it has always been, and from the headline net-worth figure, where a reader of
 * a banking application looks for it. Two entry points onto one setting is only worth
 * having while they cannot disagree, and the way they come to disagree is that the
 * second one is given a state of its own. So each direction is driven from one control
 * here and read back from the other, plus from the stored preference underneath both.
 */

installLocalStorage();
installMatchMedia();

const post = vi.fn((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));
const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
  return Promise.resolve({});
});

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (path: string, body?: unknown) => post(path, body),
      del: (_path: string) => Promise.resolve({}),
      put: (path: string, body?: unknown) => post(path, body),
      patch: (path: string, body?: unknown) => post(path, body),
    },
  };
});

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }),
}));

/**
 * The shell's modules, fresh.
 *
 * Each test is a page load and has to be one. Three of the modules below keep state in
 * module scope that a page load is what clears: `lib/preferences` seeds its store from
 * localStorage once at import, `lib/queryClient` is one client for the whole app, and
 * `lib/achievements` reports a signal at most once per load, which is the very thing the
 * last test asserts happens.
 */
async function shellModules() {
  vi.resetModules();
  return {
    AppLayout: (await import('./AppLayout')).AppLayout,
    NetWorthChartCard: (await import('./NetWorthChartCard')).NetWorthChartCard,
    ThemeProvider: (await import('../theme/ThemeProvider')).ThemeProvider,
    PrivacyProvider: (await import('../lib/privacy')).PrivacyProvider,
    queryClient: (await import('../lib/queryClient')).queryClient,
  };
}

/**
 * Runs that graph once here, at file load, and this is the larger half of what this file
 * costs. Transforming and first-running the shell's modules measures 1660 ms, and inside
 * a test it is billed to whichever one mounts first: 1762 ms in that test against ~100 ms
 * for each later run of the same bodies. Nothing is skipped by moving it, because
 * `vi.resetModules()` re-runs every body either way; only vite's transform and the first
 * execution are paid twice, and now they are paid where no test's clock is running.
 */
await shellModules();

/** The shell (menu control) with the net-worth card (figure control) inside it. */
async function mountBoth() {
  const { AppLayout, NetWorthChartCard, ThemeProvider, PrivacyProvider, queryClient } =
    await shellModules();
  const card = (
    <NetWorthChartCard
      mode="net"
      onModeChange={() => {}}
      netWorthValue="123456.78"
      changeAbs={0}
      changePct={0}
      window="1y"
      chartData={[]}
      gradientId="t"
      chartHeightClass="h-0"
    />
  );
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={card} />
                </Route>
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

/**
 * The trigger under the reader's name, found by its text rather than by its accessible
 * name.
 *
 * A measured trade, and the same one the walk down the operations list makes: a `*ByRole`
 * query walks the whole document and works out a role, a visibility and an accessible name
 * for every candidate it meets, which over the shell's buttons measured 114-189 ms against
 * under 5 ms for the sweep below. Here the trigger is only the door to the menu, never the
 * subject.
 *
 * Nothing is given up by it. `depuis le menu` opens that door for a living, so it is where
 * the claim now rests: it finds the trigger by role, reads the reader's name off it, and
 * checks this lookup returns the same element, so the two cannot drift onto different
 * buttons. The shell draws the menu twice (sidebar and mobile drawer); the first is the
 * sidebar's, which is the one this file is about.
 */
const menuTrigger = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('lecteur')) ?? null;

/** Opens the menu under the reader's name, where the sidebar's control lives. */
const openMenu = async () => {
  await act(async () => {
    fireEvent.click(menuTrigger()!);
  });
};

/**
 * The dropdown, scoped by the one entry only it has. Both controls carry the same
 * accessible name on purpose (it is the same setting), so the menu's has to be reached
 * through its container rather than by name, or the test would be free to click either
 * and prove nothing about which one it drove.
 */
const menuPanel = () => screen.getByRole('button', { name: 'Se déconnecter' }).parentElement!;

/**
 * How the two controls read right now. Named the same way when they agree, which is
 * the whole point: two doors, one setting.
 *
 * By role, and it stays by role whatever it costs: what the file claims is that a reader
 * reaches both doors and finds them called the same thing, and a `querySelectorAll` would
 * not be claiming it. It is the dearest call left here, at 20-230 ms, and the block below
 * takes the first one of a run off a test's hands rather than making this one cheaper.
 *
 * The buttons come back rather than a count so a test that then clicks one clicks what it
 * just asserted about, instead of walking the document a second time to find it again.
 */
const named = (label: string) => screen.queryAllByRole('button', { name: label });

/**
 * Mounts once and asks one role question here, at file load, for the same reason the module
 * graph runs here: both are one-off costs of the tooling rather than work any test does.
 * `dom-accessibility-api` and the role tables behind it are built on first use, so the first
 * `*ByRole` call of a run measured 679 ms against 20 ms for the next one on the same
 * document, and React and jsdom warm up on a first `render` the same way. Paid here, every
 * test gets the warm price; the first one no longer pays for all of them.
 *
 * Nothing carries over. The mount is thrown away by `cleanup`, the next `mountBoth` resets
 * the modules again, and this asserts nothing, so what it drew and what it found are not
 * anybody's subject.
 */
await mountBoth();
named('Masquer les montants');
cleanup();

/** `formatEur` groups thousands with a narrow no-break space. Queries normalise it away,
 * a raw `textContent` read does not, so anything compared by hand goes through here. */
const plain = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  post.mockClear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('the two controls of privacy mode', () => {
  it('puts the sidebar menu in the same state when driven from the headline figure', async () => {
    await mountBoth();
    // The menu is shut, so the only control offering to hide is the figure's.
    const toHide = named('Masquer les montants');
    expect(toHide).toHaveLength(1);
    // Two copies of the amount: the one on show and the invisible one holding the
    // cell open (see the width test below).
    expect(screen.getAllByText('123 456,78 €')).toHaveLength(2);

    await click(toHide[0]!);

    expect(localStorage.getItem('badlen:pref:hideAmounts')).toBe('true');
    await openMenu();
    // Both of them, and nothing still offering to hide what is already hidden.
    expect(named('Afficher les montants')).toHaveLength(2);
    expect(named('Masquer les montants')).toHaveLength(0);
  });

  it('puts the headline control in the same state when driven from the menu', async () => {
    await mountBoth();
    // By role here and by text in `menuTrigger`, which is where this file's claim on the
    // sidebar's door rests: this is the test that goes through it, so this is where a
    // trigger that stopped being a reachable button, or stopped carrying the reader's
    // name, has to be caught. The second line ties the cheap lookup to it, so the two can
    // never drift onto different buttons.
    const trigger = screen.getAllByRole('button', { name: /lecteur/i })[0]!;
    expect(menuTrigger()).toBe(trigger);
    await openMenu();

    await click(within(menuPanel()).getByRole('button', { name: 'Masquer les montants' }));

    expect(localStorage.getItem('badlen:pref:hideAmounts')).toBe('true');
    expect(named('Afficher les montants')).toHaveLength(2);
    expect(named('Masquer les montants')).toHaveLength(0);
  });

  it('masks the figure without changing the width of its line', async () => {
    await mountBoth();
    const figure = screen.getAllByText('123 456,78 €')[0]!.closest('p')!;
    const stack = figure.firstElementChild!;

    await click(screen.getByRole('button', { name: 'Masquer les montants' }));

    // The amount is gone from view, but a copy of it stays in the stack to hold the
    // cell open, so the button beside it does not slide left under the cursor.
    expect(plain(figure.textContent)).toContain('••••');
    expect(plain(stack.textContent)).toContain('123 456,78 €');
    expect(plain(stack.querySelector('[aria-hidden]')?.textContent ?? null)).toBe('123 456,78 €');
  });

  it('reports the achievement from the headline figure as from the menu', async () => {
    await mountBoth();

    await click(screen.getByRole('button', { name: 'Masquer les montants' }));

    expect(
      post.mock.calls.filter(([path]) => path === '/achievements/signal').map(([, b]) => b),
    ).toEqual([{ key: 'privacy_tried' }]);
  });
});
