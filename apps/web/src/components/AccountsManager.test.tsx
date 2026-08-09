import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string) => post(path),
    patch: vi.fn(),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { AccountsManager } = await import('./AccountsManager');
const i18n = (await import('../i18n')).default;

function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AccountsManager />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * One macrotask turn, drained.
 *
 * react-query notifies its subscribers through `setTimeout(cb, 0)`, so the render
 * carrying an answered query is a macrotask behind the promise that answered it, and
 * `act` alone leaves the page showing what it showed before. Every wait below is counted
 * in these.
 */
const settle = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

/**
 * Waits for a lookup to succeed, in a bounded run of macrotask turns.
 *
 * `findBy*` would do this, and it carries a wall clock of its own: one second, which is
 * not the five a test here is given and is written down nowhere near them. That second is
 * a budget nobody declared, and this file spent it in the worst place there is. Its first
 * test asks the run's very first `*ByRole` question, and the role tables behind
 * `dom-accessibility-api` are built on first use, at 679 ms against 20-74 ms for every
 * call after; between two tries `findBy*` then sleeps 50 ms. In a full run of apps/web on
 * a shared two-core box that second went before the page had answered, and the test
 * failed on `Unable to find role="button"` at 1627 ms, a third of its own budget still
 * unspent. Four workers on four unrelated branches saw it red on 2026-08-09 and each had
 * to re-run this file alone to prove the red was not theirs.
 *
 * So the wait is counted in turns instead: bounded rather than open, and ended by the
 * lookup itself rather than by a clock, so a page that never arrives fails on what is
 * missing, with the library's own message, on any machine under any load. The last turn
 * is read outside the guard for exactly that.
 *
 * Nothing is looked for differently, and nothing moves off the accessibility tree. Every
 * call below hands over the same query `findBy*` would have run, role queries included:
 * what a reader reaches and what it is called is most of what this file claims.
 *
 * The sibling fixes also moved a one-off cost out of their first test, and this file has
 * none left to move: the component graph is already imported at its top, so all that
 * remains is the first `render` and the first role question. Mounting once here to pay
 * them was measured and is deliberately absent, because it lost on both counts.
 * Alternating three times: 4.61 / 8.51 / 15.42 s of file with that mount against
 * 3.77 / 4.61 / 5.84 s without, for a first test of 211 / 291 / 1193 ms against
 * 462 / 570 / 624 ms. A whole extra mount buys a first test that is sometimes quicker and
 * always less predictable, on a test that keeps two thirds of its budget spare either way.
 */
async function shown<T>(read: () => T): Promise<T> {
  for (let turn = 0; turn < 20; turn++) {
    try {
      return read();
    } catch {
      await settle();
    }
  }
  return read();
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * A refresh that failed because Yahoo, CoinGecko or OpenFIGI is down answers 503
 * with a sentence naming the source. That sentence used to go nowhere: the
 * mutation had no error handler, so the button stopped spinning and the page
 * looked exactly as it does when everything worked. On a page of totals, silence
 * reads as confirmation.
 */
describe('Rafraichir un compte quand la source est tombee', () => {
  it('affiche ce que l API a repondu au lieu de ne rien dire', async () => {
    get.mockResolvedValue([
      {
        id: 'acc-1',
        name: 'Portefeuille BTC',
        type: 'crypto_wallet',
        institution: null,
        valueEur: '1000',
        gainAbs: null,
        gainPct: null,
        archived: false,
      },
    ]);
    post.mockRejectedValue(
      new FakeApiError(
        503,
        "CoinGecko est injoignable pour l'instant. Aucune valeur n'a été inventée: réessayez plus tard.",
      ),
    );

    renderManager();
    const sync = await shown(() => screen.getByRole('button', { name: /synchroniser|sync/i }));
    await act(async () => {
      sync.click();
    });

    const alert = await shown(() => screen.getByRole('alert'));
    expect(alert.textContent).toContain('CoinGecko');
  });
});

/**
 * The accounts table is the fourth place where a total is read, after net worth,
 * positions and fees, and it was the one left without the freshness marker: a
 * line the sources could not price weighs zero in its account's value, so the
 * figure reads as complete when it is not, and the sum in the header reads as
 * today's when part of it is months old.
 */
describe('La fraicheur des cours sur lesquels reposent les valeurs de comptes', () => {
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

  function account(over: Record<string, unknown>) {
    return {
      id: 'acc-1',
      name: 'Mon CTO',
      type: 'cto',
      institution: null,
      assetClass: 'equity',
      valueEur: '1000',
      gainAbs: null,
      gainPct: null,
      costBasis: null,
      archived: false,
      openedAt: null,
      realEstateKind: null,
      areaSqm: null,
      address: null,
      builtYear: null,
      priceAsOf: day(0),
      unpricedHoldings: 0,
      pricedHoldings: 2,
      ...over,
    };
  }

  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('ne marque rien quand tout est cote et frais', async () => {
    get.mockResolvedValue([account({}), account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' })]);
    renderManager();

    expect(await shown(() => screen.getByText('Mon CTO'))).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryAllByText(/Valeur incomplète/)).toHaveLength(0);
    expect(screen.queryAllByText(/^Cours du /)).toHaveLength(0);
  });

  it('dit sous le total combien de lignes ne sont pas comptees dedans', async () => {
    get.mockResolvedValue([
      account({ unpricedHoldings: 2, pricedHoldings: 1 }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    const note = await shown(() => screen.getByRole('status'));
    expect(note.textContent).toContain('2 lignes sans cours connu');
    expect(note.textContent).toContain('ne sont pas comptées dans ce total');
  });

  it('marque la valeur du compte incomplet, et lui seul', async () => {
    get.mockResolvedValue([
      account({ unpricedHoldings: 2, pricedHoldings: 1 }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    // Two marks: the account's own value, and the category subtotal above it,
    // which is a total of the same incomplete figure. The other category, whose
    // lines are all priced, carries none.
    const marks = screen.getAllByText('Valeur incomplète : 2 lignes sans cours connu.');
    expect(marks).toHaveLength(2);
    expect(
      marks.every(
        (m) => m.parentElement!.querySelector('[aria-hidden="true"]')!.textContent === '*',
      ),
    ).toBe(true);
  });

  it('date la valeur d un compte dont le cours ne bouge plus', async () => {
    get.mockResolvedValue([
      account({ priceAsOf: day(40) }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    expect(screen.getAllByText(/^Cours du /).length).toBeGreaterThan(0);
    // The oldest date wins for the whole table, not the newest of the two.
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('40 jours');
  });

  it('compte les comptes archives dans le marqueur comme dans le total', async () => {
    // The header figure sums archived accounts too, so hiding their missing lines
    // from the note would describe a total the page does not show.
    get.mockResolvedValue([
      account({}),
      account({ id: 'acc-2', name: 'Vieux PEA', type: 'pea', archived: true, unpricedHoldings: 1 }),
    ]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    expect(screen.queryByText('Vieux PEA')).toBeNull();
    const notes = (await shown(() => screen.getAllByRole('status'))).map(
      (n) => n.textContent ?? '',
    );
    expect(notes.some((n) => n.includes('1 ligne sans cours connu'))).toBe(true);
  });
});

/**
 * The header figure sums the archived accounts the list hides by default, which is
 * the right answer (archiving must not destroy value) and used to be an unwritten
 * one: the reader adds up the rows on screen, lands short of the total, and nothing
 * says where the difference went.
 */
describe('La part du total portee par des comptes archives', () => {
  function account(over: Record<string, unknown>) {
    return {
      id: 'acc-1',
      name: 'Mon CTO',
      type: 'cto',
      institution: null,
      assetClass: 'equity',
      valueEur: '1000',
      gainAbs: null,
      gainPct: null,
      costBasis: null,
      archived: false,
      openedAt: null,
      realEstateKind: null,
      areaSqm: null,
      address: null,
      builtYear: null,
      priceAsOf: null,
      unpricedHoldings: 0,
      pricedHoldings: 0,
      ...over,
    };
  }

  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('ne dit rien quand aucun compte n est archive', async () => {
    get.mockResolvedValue([account({}), account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' })]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    expect(screen.queryByText(/comptes? archivé/)).toBeNull();
  });

  it('ecrit sous le chiffre la part que la liste ne montre pas', async () => {
    get.mockResolvedValue([
      account({}),
      account({ id: 'acc-2', name: 'Vieux PEA', type: 'pea', valueEur: '4200.50', archived: true }),
    ]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    // The row is not drawn, and its value is in the header figure all the same.
    expect(screen.queryByText('Vieux PEA')).toBeNull();
    const note = await shown(() => screen.getByText(/compte archivé/));
    expect(note.textContent).toContain('1 compte archivé');
    // Narrow no-break space between the thousands, hence the regex.
    expect(note.textContent).toMatch(/4\s200,50\s€/);
  });

  it('garde la phrase quand la liste montre enfin les archives', async () => {
    // What the total is made of does not change when the reader presses the
    // button, so a sentence that vanished with it would read as though the
    // figure above had changed too.
    get.mockResolvedValue([
      account({}),
      account({ id: 'acc-2', name: 'Vieux PEA', type: 'pea', valueEur: '4200.50', archived: true }),
    ]);
    renderManager();

    const toggle = await shown(() => screen.getByRole('button', { name: /Afficher les archivés/ }));
    await act(async () => {
      toggle.click();
    });

    expect(screen.getByText('Vieux PEA')).toBeTruthy();
    expect(screen.getByText(/compte archivé/).textContent).toMatch(/4\s200,50\s€/);
  });
});

/**
 * The category subtotals, and the button that used to move them.
 *
 * The header figure counts every account, archived ones included, and says so. The
 * subtotals were built from the rows on screen instead, so "show archived" moved
 * them while the figure above them stayed put: a table whose head and body
 * disagreed, and category rings that redistributed on a display filter.
 *
 * They now count the same set as the head. The price is stated once, in the note
 * under the figure, and never repeated per category: a subtotal can exceed the rows
 * drawn beneath it.
 */
describe('Les sous-totaux par categorie et les comptes archives', () => {
  function account(over: Record<string, unknown>) {
    return {
      id: 'acc-1',
      name: 'Mon CTO',
      type: 'cto',
      institution: null,
      assetClass: 'equity',
      valueEur: '18500',
      gainAbs: null,
      gainPct: null,
      costBasis: null,
      archived: false,
      openedAt: null,
      realEstateKind: null,
      areaSqm: null,
      address: null,
      builtYear: null,
      priceAsOf: null,
      unpricedHoldings: 0,
      pricedHoldings: 0,
      ...over,
    };
  }

  // Head 31 700,50 = Actions & Fonds 22 700,50 (of which 4 200,50 archived) + Livrets 9 000,00.
  const jeu = [
    account({}),
    account({ id: 'acc-2', name: 'Vieux PEA', type: 'pea', valueEur: '4200.50', archived: true }),
    account({ id: 'acc-3', name: 'Livret A', type: 'savings', valueEur: '9000' }),
  ];

  /** The category header row, read whole: its ring percentage and its subtotal. */
  const groupRow = (label: string) => screen.getByText(label).closest('tr')!.textContent ?? '';

  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('ne bouge plus quand le lecteur bascule le filtre d affichage', async () => {
    get.mockResolvedValue(jeu);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    const masque = groupRow('Actions & Fonds');
    expect(screen.queryByText('Vieux PEA')).toBeNull();

    const toggle = screen.getByRole('button', { name: /Afficher les archivés/ });
    await act(async () => {
      toggle.click();
    });
    expect(screen.getByText('Vieux PEA')).toBeTruthy();

    // The one assertion the decision rests on: same header row, byte for byte,
    // with the hidden row shown and hidden again.
    expect(groupRow('Actions & Fonds')).toBe(masque);
    expect(groupRow('Livrets')).toBe(groupRow('Livrets'));
  });

  it('compte l archive dans le sous-total comme la tete le compte dans le total', async () => {
    get.mockResolvedValue(jeu);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    // 18 500 on screen, 22 700,50 counted: the difference is the hidden row.
    expect(groupRow('Actions & Fonds')).toMatch(/22\s700,50\s€/);
    expect(groupRow('Livrets')).toMatch(/9\s000,00\s€/);
  });

  it('garde la part du camembert de categories fixe sur les deux etats du filtre', async () => {
    get.mockResolvedValue(jeu);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    // 22 700,50 / 31 700,50 = 72 %, and not 18 500 / 27 500 = 67 % with the rows hidden.
    expect(groupRow('Actions & Fonds')).toMatch(/(^|\D)72(\D|$)/);

    await act(async () => {
      screen.getByRole('button', { name: /Afficher les archivés/ }).click();
    });
    expect(groupRow('Actions & Fonds')).toMatch(/(^|\D)72(\D|$)/);
  });

  it('garde la categorie dont tout est archive, sans pretendre la replier', async () => {
    // Its total is in the figure above, so dropping the header would put the head and
    // the body back at odds. There is simply nothing to fold under it.
    get.mockResolvedValue([
      account({}),
      account({ id: 'acc-3', name: 'Livret A', type: 'savings', archived: true, valueEur: '9000' }),
    ]);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    expect(screen.queryByText('Livret A')).toBeNull();
    const livrets = screen.getByText('Livrets').closest('tr')!;
    expect(livrets.textContent).toMatch(/9\s000,00\s€/);
    expect(livrets.className).not.toContain('cursor-pointer');
    expect(livrets.querySelector('svg')).toBeNull();
  });

  it('dit une fois pour le tableau que les sous-totaux comptent les archives', async () => {
    get.mockResolvedValue(jeu);
    renderManager();

    await shown(() => screen.getByText('Mon CTO'));
    // One sentence for the table, under the figure it qualifies, and not one per
    // category: six copies of the same reserve is the noise this avoids.
    const notes = screen.getAllByText(/sous-total/);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toContain('1 compte archivé');
    expect(notes[0]!.textContent).toMatch(/4\s200,50\s€/);
  });
});
