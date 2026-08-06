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

/** The shell (menu control) with the net-worth card (figure control) inside it. */
async function mountBoth() {
  vi.resetModules();
  const { AppLayout } = await import('./AppLayout');
  const { NetWorthChartCard } = await import('./NetWorthChartCard');
  const { ThemeProvider } = await import('../theme/ThemeProvider');
  const { PrivacyProvider } = await import('../lib/privacy');
  const { queryClient } = await import('../lib/queryClient');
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

/** Opens the menu under the reader's name, where the sidebar's control lives. */
const openMenu = async () => {
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name: /lecteur/i })[0]!);
  });
};

/**
 * The dropdown, scoped by the one entry only it has. Both controls carry the same
 * accessible name on purpose (it is the same setting), so the menu's has to be reached
 * through its container rather than by name, or the test would be free to click either
 * and prove nothing about which one it drove.
 */
const menuPanel = () => screen.getByRole('button', { name: 'Se déconnecter' }).parentElement!;

/** How the two controls read right now. Named the same way when they agree, which is
 * the whole point: two doors, one setting. */
const named = (label: string) => screen.queryAllByRole('button', { name: label }).length;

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

describe('les deux commandes du mode prive', () => {
  it('depuis le gros chiffre, met le menu de la barre laterale dans le meme etat', async () => {
    await mountBoth();
    // The menu is shut, so the only control offering to hide is the figure's.
    expect(named('Masquer les montants')).toBe(1);
    // Two copies of the amount: the one on show and the invisible one holding the
    // cell open (see the width test below).
    expect(screen.getAllByText('123 456,78 €')).toHaveLength(2);

    await click(screen.getByRole('button', { name: 'Masquer les montants' }));

    expect(localStorage.getItem('badlen:pref:hideAmounts')).toBe('true');
    await openMenu();
    // Both of them, and nothing still offering to hide what is already hidden.
    expect(named('Afficher les montants')).toBe(2);
    expect(named('Masquer les montants')).toBe(0);
  });

  it('depuis le menu, met la commande du gros chiffre dans le meme etat', async () => {
    await mountBoth();
    await openMenu();

    await click(within(menuPanel()).getByRole('button', { name: 'Masquer les montants' }));

    expect(localStorage.getItem('badlen:pref:hideAmounts')).toBe('true');
    expect(named('Afficher les montants')).toBe(2);
    expect(named('Masquer les montants')).toBe(0);
  });

  it('masque le chiffre sans changer la largeur de sa ligne', async () => {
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

  it('rapporte le succes depuis le gros chiffre comme depuis le menu', async () => {
    await mountBoth();

    await click(screen.getByRole('button', { name: 'Masquer les montants' }));

    expect(
      post.mock.calls.filter(([path]) => path === '/achievements/signal').map(([, b]) => b),
    ).toEqual([{ key: 'privacy_tried' }]);
  });
});
