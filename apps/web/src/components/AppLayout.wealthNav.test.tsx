import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';

/**
 * The categories, nested under the one entry that opens the wealth screen.
 *
 * PATRIMOINE was a header over three siblings -- Comptes, Positions, Immobilier -- and the
 * screen under the first of them carried a rail of its own listing the same categories.
 * Two navigations for one section. What is held here is the shape that replaced them: one
 * entry, its categories hanging off it, and the two cross-cutting readings as tabs of the
 * screen rather than as entries of the sidebar.
 *
 * The fold is the part worth pinning hardest. It is remembered, it must not close under a
 * reader standing inside the section, and the handle must not offer a gesture that would
 * move nothing -- three rules that pulled against each other until they were written down.
 */

installLocalStorage();

/** Two categories, and one of them holding a single account: the case that used to be a
    shortcut straight past the category. */
const ACCOUNTS = [
  {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    institution: 'Parquet Direct',
    currency: 'EUR',
    assetClass: 'equities',
    valueEur: '8000.00',
    archived: false,
    realEstateKind: null,
  },
  {
    id: 'acc-2',
    name: 'Compte courant',
    type: 'checking',
    institution: 'Banque du Toucan',
    currency: 'EUR',
    assetClass: 'cash',
    valueEur: '1200.00',
    archived: false,
    realEstateKind: null,
  },
  {
    id: 'acc-3',
    name: 'Appartement Lyon',
    type: 'real_estate',
    institution: null,
    currency: 'EUR',
    assetClass: 'real_estate',
    valueEur: '250000.00',
    archived: false,
    realEstateKind: 'residence_principale',
  },
];

const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
  if (path === '/accounts') return Promise.resolve(ACCOUNTS);
  return Promise.resolve({});
});

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
      del: (_path: string) => Promise.resolve({}),
      put: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
      patch: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
    },
  };
});

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }),
}));

/**
 * Mount the shell on one address. The wide sidebar, because the rail draws the entries
 * as icons and this file is about what the words say.
 */
async function mount(at: string) {
  installMatchMedia(false);
  vi.resetModules();
  const { AppLayout } = await import('./AppLayout');
  const { ThemeProvider } = await import('../theme/ThemeProvider');
  const { PrivacyProvider } = await import('../lib/privacy');
  const { queryClient } = await import('../lib/queryClient');
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[at]}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="*" element={<p>page</p>} />
                </Route>
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    ));
  });
  // react-query settles on a macrotask, which `act` alone never lets through, and the
  // categories are drawn from the answer to /accounts.
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return container;
}

/** The sidebar's own links, by their words. */
function navLink(container: HTMLElement, name: string) {
  const aside = container.querySelector('aside.group')!;
  return within(aside as HTMLElement).getByRole('link', { name });
}

const foldHandle = (container: HTMLElement) =>
  within(container.querySelector('aside.group') as HTMLElement).queryByRole('button', {
    name: /les catégories$/,
  });

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

describe('les categories sous l entree Patrimoine', () => {
  it('les niche sous cette entree, chacune vers sa propre categorie', async () => {
    const container = await mount('/');

    expect(navLink(container, 'Patrimoine').getAttribute('href')).toBe('/patrimoine');
    expect(navLink(container, 'Actions & Fonds').getAttribute('href')).toBe('/investissement');
    expect(navLink(container, 'Comptes courants').getAttribute('href')).toBe('/courant');
  });

  /**
   * Une categorie qui ne tient qu un compte mene quand meme a la categorie.
   *
   * L entree menait droit a ce compte tant qu il etait seul: meme nom, meme figure, meme
   * courbe. Mais le lien disait alors "Comptes courants" et l ecran ouvert disait "Compte
   * courant", et laquelle des deux destinations s ouvrait dependait du nombre de comptes
   * du lecteur. Une destination qui change de forme avec les donnees ne s apprend pas.
   */
  it('mene a la categorie meme quand elle ne tient qu un compte', async () => {
    const container = await mount('/');

    const link = navLink(container, 'Comptes courants');
    expect(link.getAttribute('href')).toBe('/courant');
    expect(link.getAttribute('href')).not.toContain('/compte/');
  });

  /** L immobilier a un ecran a lui -- c est la seule categorie dont le corps n est pas
      une table de comptes -- mais pas une forme d adresse a lui: une categorie du
      patrimoine se lit a la racine, sous son propre mot, quelle qu elle soit. */
  it('adresse l immobilier comme les autres categories', async () => {
    const container = await mount('/');

    expect(navLink(container, 'Immobilier').getAttribute('href')).toBe('/immobilier');
  });

  /**
   * L ordre d apparition, et d ou il vient.
   *
   * Les categories sortaient de la liste par leur poids: le lecteur dont l appartement
   * pese vingt fois son livret ouvrait sa barre sur Immobilier, et l ordre changeait le
   * jour ou une valeur changeait. Elles sortent maintenant dans l ordre partage --
   * `ACCOUNT_CATEGORIES` -- du plus courant au plus rare, le meme sur toutes les surfaces
   * qui les listent.
   */
  it('les liste du plus courant au plus rare, et non par leur poids', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;

    const drawn = [...aside.querySelectorAll('a')]
      .filter((a) => ACCOUNT_CATEGORIES.includes(a.getAttribute('href')?.slice(1) ?? ''))
      .map((a) => a.textContent?.trim() ?? '');
    expect(drawn).toEqual(['Comptes courants', 'Actions & Fonds', 'Immobilier']);
  });

  it('n a plus d entree Comptes, Positions ni Transactions', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;

    for (const gone of ['Comptes', 'Positions', 'Transactions']) {
      expect(within(aside).queryByRole('link', { name: gone })).toBeNull();
    }
  });
});

describe('le pliage de cette liste', () => {
  it('replie les categories quand le lecteur le demande, et s en souvient', async () => {
    const container = await mount('/');
    expect(navLink(container, 'Actions & Fonds')).toBeTruthy();

    await act(async () => {
      fireEvent.click(foldHandle(container)!);
    });

    const aside = container.querySelector('aside.group') as HTMLElement;
    expect(within(aside).queryByRole('link', { name: 'Actions & Fonds' })).toBeNull();
    // L entree elle-meme reste: c est la liste sous elle qui se replie.
    expect(navLink(container, 'Patrimoine')).toBeTruthy();
    // Et le choix est ecrit la ou les en-tetes de section ecrivent le leur.
    expect(localStorage.getItem('badlen:nav:sections')).toContain('nav.entry.wealth');
  });

  /**
   * Un lecteur qui est DANS la section voit ses categories, quoi qu il ait replie.
   *
   * Sans cela, replier la liste puis ouvrir une categorie laissait le lecteur sur un ecran
   * dont l entree de menu ne montrait rien: la page ou il se trouve n a plus de place dans
   * la barre.
   */
  it('rouvre la liste sur une route de la section, quel que soit le pli garde', async () => {
    localStorage.setItem('badlen:nav:sections', JSON.stringify({ 'nav.entry.wealth': true }));
    const container = await mount('/investissement');

    expect(navLink(container, 'Actions & Fonds')).toBeTruthy();
  });

  /**
   * Et l entree Patrimoine se sait ouverte sur une page qui n est pas sous son adresse.
   *
   * La section a son accueil a /patrimoine et chacune de ses pages a la racine: un prefixe
   * ne suffit plus a dire qu on y est, et un lecteur dans son PEA voyait l entree eteinte.
   */
  it('marque l entree Patrimoine sur une page de la section', async () => {
    const container = await mount('/investissement/compte/acc-1');

    expect(navLink(container, 'Patrimoine').className).toContain('bg-brand-soft');
    cleanup();
    expect(navLink(await mount('/budget'), 'Patrimoine').className).not.toContain('bg-brand-soft');
  });

  /** Et sur l immobilier, qui a un ecran a lui sans avoir d adresse a lui. */
  it('la rouvre aussi sur la categorie immobiliere', async () => {
    localStorage.setItem('badlen:nav:sections', JSON.stringify({ 'nav.entry.wealth': true }));
    const container = await mount('/immobilier');

    expect(navLink(container, 'Immobilier')).toBeTruthy();
  });

  /**
   * Et la poignee disparait tant que cette ouverture forcee tient.
   *
   * Elle etait dessinee, et la presser ecrivait "replie" sans rien bouger a l ecran; le
   * groupe se refermait alors tout seul des que le lecteur quittait la section, ce qui se
   * lit comme un pli que personne n a demande.
   */
  it('ne dessine pas la poignee tant que la route force l ouverture', async () => {
    expect(foldHandle(await mount('/'))).toBeTruthy();
    cleanup();
    expect(foldHandle(await mount('/patrimoine'))).toBeNull();
    cleanup();
    expect(foldHandle(await mount('/immobilier'))).toBeNull();
  });
});

describe('le menu du compte, en bas de la barre', () => {
  /**
   * Trois points, et non un chevron.
   *
   * Il portait le meme dessin que les poignees de pliage juste au-dessus, dans la meme
   * colonne, alors qu il n ouvre pas un pli: il ouvre cinq actions dont la deconnexion.
   * Pas l engrenage non plus -- promettre les reglages pour rendre aussi la deconnexion
   * serait mentir sur le geste.
   */
  it('ne porte pas le dessin d un pliage', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;
    const account = within(aside).getByRole('button', { name: /lecteur/ });

    const marks = [...account.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    const handle = foldHandle(container)!.querySelector('svg')!.innerHTML;
    expect(marks).not.toContain(handle);
  });
});
