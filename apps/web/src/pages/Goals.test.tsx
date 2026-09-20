import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';
import type { Goal, GoalsResponse } from '../lib/goals';
import type { ProfileData } from '../lib/profile';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
const del = vi.fn();

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (path: string, body: unknown) => post(path, body),
      put: (path: string, body: unknown) => put(path, body),
      patch: vi.fn(),
      del: (path: string) => del(path),
    },
  };
});

const i18n = (await import('../i18n')).default;
const { Goals } = await import('./Goals');

const account = (id: string, name: string, type: string, valueEur: string): AccountRow =>
  ({
    id,
    name,
    type,
    institution: 'Banque du Toucan',
    assetClass: type === 'pea' ? 'equities' : 'cash',
    valueEur,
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
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
  }) as AccountRow;

const ACCOUNTS = [
  account('acc-courant', 'Compte Courant', 'checking', '2300.00'),
  account('acc-livret', 'Livret A', 'savings', '20000.00'),
  account('acc-pea', 'PEA', 'pea', '41000.00'),
  account('acc-pret', 'Prêt immobilier', 'loan', '-150000.00'),
];

/**
 * The questionnaire the cushion form opens on. A permanent contract starts the scale at
 * three months, owning a home adds one and two dependents add one more: five, which is
 * the figure the Synthèse tile targets for the same reader, from the same function.
 */
const PROFILE: ProfileData = {
  risk: { score: 50, byClass: [] },
  monthlyExpenses: 1_400,
  loanMonthly: 0,
  situation: { pro: 'cdi', owner: true, dependents: 2, fixedExpenses: 1_400 },
};

const cushion = (patch: Partial<Goal> = {}): Goal => ({
  id: 'cushion-1',
  kind: 'cushion',
  name: 'cushion',
  icon: null,
  targetAmount: '9000.00',
  monthlyExpenses: '1500.00',
  monthsCovered: 6,
  horizonMonths: null,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: ['acc-livret'],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

const project = (patch: Partial<Goal> = {}): Goal => ({
  id: 'goal-1',
  kind: 'project',
  name: 'Préparer des vacances',
  icon: 'Umbrella',
  targetAmount: '3000.00',
  monthlyExpenses: null,
  monthsCovered: null,
  horizonMonths: 10,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: ['acc-courant'],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

function mount(payload: GoalsResponse, path = '/objectifs', profile: ProfileData = PROFILE) {
  get.mockImplementation((p: string) =>
    Promise.resolve(
      p === '/goals' ? payload : p === '/profile' ? (profile as unknown) : (ACCOUNTS as unknown),
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Goals />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * react-query settles a query past the microtask queue, so `act` alone never sees the
 * answer arrive. Two macrotasks rather than one: this page runs three queries, the goals,
 * the accounts and the questionnaire, and the cushion waits on all three.
 */
const settled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(async () => {
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Objectifs, le matelas de sécurité', () => {
  it('part vide, avec son invitation', async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();

    expect(screen.getByText('Renseigner mon matelas de sécurité')).toBeTruthy();
    // Nothing is claimed about a cushion that does not exist yet.
    expect(screen.queryByText(/mois sur/)).toBeNull();
  });

  it('collecte deux chiffres, et calcule sa cible sous le curseur', async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();

    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));
    fireEvent.change(screen.getByLabelText('Dépenses mensuelles'), { target: { value: '1500' } });
    fireEvent.change(screen.getByLabelText('Mois couverts'), { target: { value: '6' } });

    expect(screen.getByText(/Cible : 9\s?000,00\s?€/)).toBeTruthy();

    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();
    expect(put).toHaveBeenCalledWith('/goals/cushion', {
      monthlyExpenses: '1500',
      monthsCovered: 6,
      accountIds: [],
    });
  });

  /**
   * One truth, shown twice. The estimate, the sentence explaining it and the figure the
   * two controls open on all come from `lib/profile`, which is what the Synthèse tile
   * targets: nothing here recomputes a scale of its own, and the reader is told the
   * estimate is indicative because the figure they leave is the one that is stored.
   */
  it("ouvre sur l'estimation du profil, la phrase qui l'explique, et la dit indicative", async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    expect(screen.getByText('Estimation : 5 mois')).toBeTruthy();
    expect(
      screen.getByText('Cible selon votre situation : CDI, propriétaire, 2 à charge'),
    ).toBeTruthy();
    expect(screen.getByText(/à titre indicatif/)).toBeTruthy();

    // Les deux champs ouvrent sur ce que le questionnaire dit déjà, plutôt que sur des
    // chiffres écrits dans le formulaire : cinq mois, et le coût d'un mois.
    expect(screen.getByLabelText('Mois couverts')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Dépenses mensuelles')).toHaveProperty('value', '1400');
  });

  it("laisse gagner le chiffre du lecteur, et continue d'afficher l'estimation", async () => {
    mount({ cushion: cushion(), goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    // Six mois enregistrés contre cinq estimés : c'est le sien qui tient le curseur.
    expect(screen.getByLabelText('Mois couverts')).toHaveProperty('value', '6');
    expect(screen.getByText('Estimation : 5 mois')).toBeTruthy();
    expect(screen.getByText(/Cible selon votre situation/)).toBeTruthy();
  });

  it("n'estime rien tant que la situation n'a pas été renseignée", async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas', { ...PROFILE, situation: null });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    // Le barème retomberait sur « autre », et annoncer une cible « selon votre
    // situation » à quelqu'un qui n'en a déclaré aucune serait une citation inventée.
    expect(screen.queryByText(/Estimation :/)).toBeNull();
    expect(screen.getByText(/Renseignez votre situation/)).toBeTruthy();
    expect(screen.getByText(/à titre indicatif/)).toBeTruthy();
  });

  /**
   * The three bands, each with its own message, and the two boundaries the ranges left
   * open: three months is reassuring and nine is still fine.
   */
  it('dit une chose différente dans chacune des trois bandes', async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));
    const slider = screen.getByLabelText('Mois couverts');

    fireEvent.change(slider, { target: { value: '2' } });
    expect(screen.getByText('Vous êtes exposé')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '3' } });
    expect(screen.getByText('Vous êtes couvert')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '9' } });
    expect(screen.getByText('Vous êtes couvert')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '10' } });
    expect(screen.getByText("C'est beaucoup")).toBeTruthy();
  });

  it("porte, dans la bande haute, un lien vers le passage qui l'explique", async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    fireEvent.change(screen.getByLabelText('Mois couverts'), { target: { value: '6' } });
    expect(screen.queryByRole('link')).toBeNull();

    fireEvent.change(screen.getByLabelText('Mois couverts'), { target: { value: '11' } });
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('/apprendre/cours/arithmetique-du-long-terme#section-1');
  });

  /**
   * Opens the cushion's account dropdown and returns what it offers, in order.
   *
   * `option` and not `button`: the list carries `role="listbox"`, and a listbox whose
   * children carry no `option` role is handed to a screen reader with no options in it.
   * They are the same buttons either way; the role is what they announce.
   */
  const cushionAccounts = () => {
    fireEvent.click(screen.getByLabelText('Compte qui le finance'));
    return within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((el) => el.textContent ?? '');
  };

  it("n'offre au matelas que le capital garanti et disponible", async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    const offered = cushionAccounts();
    expect(offered.some((n) => n.includes('Compte Courant'))).toBe(true);
    expect(offered.some((n) => n.includes('Livret A'))).toBe(true);
    // A PEA can be worth less on the day it is called; a loan is a debt.
    expect(offered.some((n) => n.includes('PEA'))).toBe(false);
    expect(offered.some((n) => n.includes('Prêt immobilier'))).toBe(false);
  });

  /**
   * One account, chosen from a closed list rather than ticked in an open one. Two
   * things are being held here at once: the dialog stays one line tall whatever the
   * reader holds, and a second choice replaces the first instead of adding to it,
   * which is what "the cushion sits on one account" means once it is saved.
   */
  it('ne fait tenir le matelas que sur un compte, le second remplaçant le premier', async () => {
    mount({ cushion: null, goals: [] }, '/objectifs/matelas');
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    // Nothing is ticked here: a list of boxes is exactly the height this replaces.
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);

    fireEvent.click(screen.getByLabelText('Compte qui le finance'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText(/Compte Courant/));
    fireEvent.click(screen.getByLabelText('Compte qui le finance'));
    fireEvent.click(within(screen.getByRole('listbox')).getByText(/Livret A/));

    fireEvent.change(screen.getByLabelText('Dépenses mensuelles'), { target: { value: '1500' } });
    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();

    expect(put).toHaveBeenCalledWith('/goals/cushion', {
      monthlyExpenses: '1500',
      monthsCovered: 5,
      accountIds: ['acc-livret'],
    });
  });

  /**
   * The rule survives the shorter control: an account funding a goal is still offered,
   * still named with the goal holding it, and choosing it still says what it costs that
   * goal rather than moving the funding in silence.
   */
  it("nomme l'objectif qui détient déjà un compte, et dit ce que le choisir lui prend", async () => {
    mount(
      { cushion: null, goals: [project({ accountIds: ['acc-livret'] })] },
      '/objectifs/matelas',
    );
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    expect(
      cushionAccounts().some(
        (n) => n.includes('Livret A') && n.includes('déjà lié à « Préparer des vacances »'),
      ),
    ).toBe(true);

    fireEvent.click(within(screen.getByRole('listbox')).getByText(/Livret A/));
    expect(screen.getByText(/Ce compte quittera « Préparer des vacances »/)).toBeTruthy();
  });

  /** A cushion stored before the rule keeps its first account, and only that one. */
  it("ne retient que le premier compte d'un matelas qui en portait plusieurs", async () => {
    mount(
      { cushion: cushion({ accountIds: ['acc-livret', 'acc-courant'] }), goals: [] },
      '/objectifs/matelas',
    );
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();
    expect(put).toHaveBeenCalledWith('/goals/cushion', {
      monthlyExpenses: '1500.00',
      monthsCovered: 6,
      accountIds: ['acc-livret'],
    });
  });

  it('une fois rempli, dit les mois couverts et son état chiffré', async () => {
    mount({ cushion: cushion(), goals: [] }, '/objectifs/matelas');
    await settled();

    // 20 000 € on a 1 500 € month: 13,3 months held against a target of 6.
    expect(screen.getByText(/Matelas de sécurité, 13,3 mois sur 6 couverts/)).toBeTruthy();
    expect(screen.getByText('Surfinancé')).toBeTruthy();
    expect(screen.getByText(/vous dépassez votre cible de 11\s?000,00\s?€/)).toBeTruthy();
  });

  /**
   * The mark beside the heading, and the scale it reads.
   *
   * It used to band the target itself against the course's fixed three to nine, so a
   * reader who asked for twelve months wore the "that is a lot" colour with a bar beside
   * it saying underfunded. It now reads what the linked account covers against the months
   * that reader asked for, which is `emergencyFundStatus` -- the scale the Synthèse tile
   * has drawn this same cushion with all along.
   *
   * Read off the style attribute rather than a class: the three colours are tokens picked
   * from a table, and a generated class per status would be three strings a build could
   * not see.
   */
  const cushionMarkColour = () =>
    document.querySelector('span[aria-hidden="true"]')?.getAttribute('style') ?? '';

  it('place la réserve contre la cible déclarée, pas contre la bande du cours', async () => {
    // 2 300 € on a 1 000 € month: 2,3 months held, whichever target is set beside them.
    const held = { monthlyExpenses: '1000.00', accountIds: ['acc-courant'] };

    mount({ cushion: cushion({ ...held, monthsCovered: 12 }), goals: [] }, '/objectifs/matelas');
    await settled();
    // A fifth of what this reader asked for. The course would have called twelve months
    // ample and painted the mark in the chart hue kept for that band.
    expect(cushionMarkColour()).toContain('--negative');
    expect(cushionMarkColour()).not.toContain('--c-cash');
    cleanup();

    mount({ cushion: cushion({ ...held, monthsCovered: 2 }), goals: [] }, '/objectifs/matelas');
    await settled();
    // The same 2,3 months, and this reader asked for two: they are past their own target.
    expect(cushionMarkColour()).toContain('--positive');
  });

  it('ne place rien quand aucun compte ne finance le matelas', async () => {
    // Nothing is held, so there is nothing to place against the target, and a mark that
    // picked one of the three anyway would be a verdict about no money at all.
    mount({ cushion: cushion({ accountIds: [] }), goals: [] }, '/objectifs/matelas');
    await settled();
    expect(cushionMarkColour()).toContain('--ink-faint');
  });

  it('sous-financé, motive et renvoie au passage sur la réserve', async () => {
    mount({ cushion: cushion({ accountIds: ['acc-courant'] }), goals: [] }, '/objectifs/matelas');
    await settled();

    expect(screen.getByText('Sous-financé')).toBeTruthy();
    expect(screen.getByText(/il vous manque 6\s?700,00\s?€/)).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/apprendre/cours/flux-reserve-et-discipline#section-2',
    );
  });

  it('se modifie et se supprime', async () => {
    mount({ cushion: cushion(), goals: [] }, '/objectifs/matelas');
    await settled();

    fireEvent.click(screen.getByLabelText('Modifier'));
    expect(screen.getByText('Modifier mon matelas de sécurité')).toBeTruthy();
    fireEvent.click(screen.getByText('Annuler'));

    fireEvent.click(screen.getByLabelText('Supprimer'));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Supprimer'));
    await settled();
    expect(del).toHaveBeenCalledWith('/goals/cushion');
  });
});

describe('Objectifs, les projets', () => {
  /**
   * The invitation and the action are one thing: the empty card carries the button, and
   * there is no second one above it to compete with. A goal existing puts the button
   * back at the top right, and every state has exactly one.
   */
  it("porte l'appel à l'action dans le cadre vide, et nulle part ailleurs", async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    const buttons = screen.getAllByRole('button', { name: 'Nouvel objectif' });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.closest('article, section, div')?.textContent).toContain(
      "Aucun objectif pour l'instant",
    );
  });

  it('garde le bouton une fois un objectif créé, le cadre vide ayant disparu', async () => {
    mount({ cushion: null, goals: [project()] });
    await settled();

    expect(screen.queryByText("Aucun objectif pour l'instant")).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Nouvel objectif' })).toHaveLength(1);
  });

  it('montre devant chaque exemple la marque qu il préremplit', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    for (const name of ['Sécuriser un apport', 'Acheter une voiture', 'Préparer des vacances']) {
      const button = screen.getByRole('button', { name });
      expect(button.querySelector('svg')).toBeTruthy();
    }
  });

  it('propose trois exemples qui préremplissent le formulaire', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    fireEvent.click(screen.getByText('Préparer des vacances'));
    expect(screen.getByLabelText("Nom de l'objectif")).toHaveProperty(
      'value',
      'Préparer des vacances',
    );
    // The mark that goes with the example is already on the picker's square, and
    // nothing is saved yet.
    expect(screen.getByLabelText('Icône : Parasol')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("garde la grille de vingt icônes, cinq par quatre, derrière le carré de l'en-tête", async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    // Closed, the form shows one square and no grid: the twenty are one press away.
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    const trigger = screen.getByLabelText('Icône : aucune');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(screen.getAllByRole('radio')).toHaveLength(20);
    // Each choice is named, so a keyboard reader hears the mark rather than a glyph.
    expect(screen.getByLabelText('Maison')).toBeTruthy();
  });

  it('ouvre la grille sur la marque choisie, et rend le focus au carré sur Échap', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    const trigger = screen.getByLabelText('Icône : aucune');
    fireEvent.click(trigger);
    // Nothing chosen yet, so the walk starts at the first mark rather than nowhere.
    expect(document.activeElement).toBe(screen.getByLabelText('Maison'));

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
  });

  it('referme la grille sur un choix à la souris, et la laisse ouverte sous les flèches', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));
    fireEvent.click(screen.getByLabelText('Icône : aucune'));

    // A browser dispatches a click with `detail` at 0 for an arrow key, which moves the
    // selection without ending the walk.
    fireEvent.click(screen.getByLabelText('Vélo'));
    expect(screen.getAllByRole('radio')).toHaveLength(20);
    expect(screen.getByLabelText('Icône : Vélo')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Maison'), { detail: 1 });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByLabelText('Icône : Maison')).toBeTruthy();
  });

  it('se crée avec un nom, une cible, un horizon et des comptes liés', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    fireEvent.change(screen.getByLabelText("Nom de l'objectif"), {
      target: { value: 'Sécuriser un apport' },
    });
    fireEvent.change(screen.getByLabelText('Objectif cible'), { target: { value: '40000' } });
    fireEvent.click(screen.getByLabelText('Icône : aucune'));
    fireEvent.click(screen.getByLabelText('Maison'), { detail: 1 });
    // Position 35 is the annual half of the scale: fourteen years out.
    fireEvent.change(screen.getByLabelText('Horizon'), { target: { value: '35' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /PEA/ }));
    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();

    expect(post).toHaveBeenCalledWith('/goals', {
      name: 'Sécuriser un apport',
      icon: 'House',
      targetAmount: '40000',
      horizonMonths: 168,
      contributionAmount: null,
      contributionFrequency: null,
      accountIds: ['acc-pea'],
    });
  });

  it('offre tous les comptes sauf une dette', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    const names = screen.getAllByRole('checkbox').map((el) => el.parentElement?.textContent ?? '');
    expect(names.some((n) => n.includes('PEA'))).toBe(true);
    expect(names.some((n) => n.includes('Livret A'))).toBe(true);
    expect(names.some((n) => n.includes('Prêt immobilier'))).toBe(false);
  });

  it('montre la valeur à côté de chaque compte offert', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    expect(screen.getByText(/Compte Courant \(Banque du Toucan\) - 2\s?300,00\s?€/)).toBeTruthy();
  });

  it('nomme l objectif qui détient déjà un compte, et propose de le déplacer', async () => {
    mount({ cushion: cushion(), goals: [project()] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    expect(screen.getByText(/Déjà lié à votre matelas de sécurité/)).toBeTruthy();
    expect(screen.getByText(/Déjà lié à « Préparer des vacances »/)).toBeTruthy();
  });

  it('vit sans versement régulier', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    fireEvent.change(screen.getByLabelText("Nom de l'objectif"), { target: { value: 'Vélo' } });
    fireEvent.change(screen.getByLabelText('Objectif cible'), { target: { value: '900' } });
    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();

    expect(post.mock.calls[0]![1]).toMatchObject({
      contributionAmount: null,
      contributionFrequency: null,
    });
  });

  it('projette une date depuis le versement, en disant ce qu elle suppose', async () => {
    mount({
      cushion: null,
      goals: [
        project({
          targetAmount: '10000.00',
          contributionAmount: '500.00',
          contributionFrequency: 'month',
        }),
      ],
    });
    await settled();

    expect(screen.getByText(/la cible serait atteinte en/)).toBeTruthy();
    expect(screen.getByText(/aucun rendement n'est supposé/)).toBeTruthy();
  });

  it('dit qu un objectif est atteint, et qu un autre a dépassé son échéance', async () => {
    mount({
      cushion: null,
      goals: [
        project({ id: 'a', name: 'Atteint', targetAmount: '100.00' }),
        project({
          id: 'b',
          name: 'En retard',
          targetAmount: '99999.00',
          horizonMonths: 1,
          createdAt: '2020-01-01T00:00:00.000Z',
        }),
      ],
    });
    await settled();

    expect(screen.getByText('Objectif atteint')).toBeTruthy();
    expect(screen.getByText('Échéance dépassée')).toBeTruthy();
  });

  /**
   * The horizon ceiling came down from fifty years to thirty, so a goal dated before
   * that can hold more months than the slider has positions. The handle lands on the
   * last one, and the form has to say which figure is stored, or saving would shorten
   * the goal by twelve years without the reader ever seeing the number they lost.
   */
  it('dit quelle échéance est enregistrée quand le curseur ne sait pas la montrer', async () => {
    mount({ cushion: null, goals: [project({ horizonMonths: 480 })] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    expect(screen.getByLabelText('Horizon')).toHaveProperty('value', '51');
    expect(screen.getByText(/dans 30 ans/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/enregistré à 480 mois/);
  });

  it('ne dit rien de tel pour une échéance que le curseur porte', async () => {
    mount({ cushion: null, goals: [project({ horizonMonths: 360 })] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    expect(screen.getByLabelText('Horizon')).toHaveProperty('value', '51');
    expect(screen.queryByRole('status')).toBeNull();
  });

  /**
   * The rule stated where a reader could be misled: the picker says it, and the total
   * across the goals counts a shared account once. The API is what makes the double
   * link impossible; this is the page saying so out loud.
   */
  it('affiche la règle du compte unique, et ne double pas le total', async () => {
    mount({ cushion: cushion(), goals: [project()] });
    await settled();

    // The cushion holds the livret (20 000), the project the current account (2 300).
    expect(screen.getByText(/22\s?300,00\s?€/)).toBeTruthy();
    expect(
      screen.getByText(
        /Chaque euro n'est compté qu'une fois, puisqu'un compte ne finance qu'un objectif/,
      ),
    ).toBeTruthy();
  });

  it('se supprime, en disant ce qui ne bouge pas', async () => {
    mount({ cushion: null, goals: [project()] });
    await settled();

    fireEvent.click(screen.getByLabelText('Supprimer'));
    expect(
      screen.getByText("L'objectif est effacé. Vos comptes et leurs soldes ne bougent pas."),
    ).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Supprimer'));
    await settled();
    expect(del).toHaveBeenCalledWith('/goals/goal-1');
  });
});
