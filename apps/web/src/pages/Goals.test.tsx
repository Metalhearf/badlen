import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';
import type { Goal, GoalsResponse } from '../lib/goals';
import type { ProfileData } from '../lib/profile';

installLocalStorage();

const { get, post, put, del } = await import('../test/doubles/api');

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
  // Linked but empty: a goal with no account at all is not projected.
  account('acc-vide', 'Enveloppe vide', 'other', '0.00'),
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

/**
 * The cushion and the projects are one screen, so nothing here picks a subpage: the
 * address `/objectifs/matelas` is a redirect App.tsx answers, and what it lands on is
 * the band's anchor, checked below.
 */
function mount(payload: GoalsResponse, profile: ProfileData = PROFILE, failing?: string) {
  get.mockImplementation((p: string) =>
    p === failing
      ? Promise.reject(new Error('down'))
      : Promise.resolve(
          p === '/goals'
            ? payload
            : p === '/profile'
              ? (profile as unknown)
              : (ACCOUNTS as unknown),
        ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/objectifs']}>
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

describe('Goals: the safety cushion', () => {
  it('starts empty, with its invitation', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    expect(screen.getByText('Renseigner mon matelas de sécurité')).toBeTruthy();
    // Nothing is claimed about a cushion that does not exist yet.
    expect(screen.queryByText(/mois couverts pour/)).toBeNull();
  });

  it('gathers two figures, and computes its target under the handle', async () => {
    mount({ cushion: null, goals: [] });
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
  it("opens on the profile's estimate, the sentence that explains it, and calls it indicative", async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    expect(screen.getByText('Estimation : 5 mois')).toBeTruthy();
    expect(
      screen.getByText('Cible selon votre situation : CDI, propriétaire, 2 à charge'),
    ).toBeTruthy();
    expect(screen.getByText(/^À titre indicatif :/)).toBeTruthy();

    // Both fields open on what the questionnaire already says, rather than on figures
    // written into the form.
    expect(screen.getByLabelText('Mois couverts')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Dépenses mensuelles')).toHaveProperty('value', '1400');
  });

  it("lets the reader's own figure win, and goes on showing the estimate", async () => {
    mount({ cushion: cushion(), goals: [] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    // A stored figure against an estimated one: the reader's is what holds the handle.
    expect(screen.getByLabelText('Mois couverts')).toHaveProperty('value', '6');
    expect(screen.getByText('Estimation : 5 mois')).toBeTruthy();
    expect(screen.getByText(/Cible selon votre situation/)).toBeTruthy();
  });

  it('estimates nothing while the situation has not been stated', async () => {
    mount({ cushion: null, goals: [] }, { ...PROFILE, situation: null });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    // The scale would fall back on its default, and announcing a target "based on your
    // situation" to somebody who declared none would be an invented quotation.
    expect(screen.queryByText(/Estimation :/)).toBeNull();
    expect(screen.getByText(/Renseignez votre situation/)).toBeTruthy();
    expect(screen.getByText(/^À titre indicatif :/)).toBeTruthy();
  });

  /* Audit finding: the dialog told an empty account it was covered, judging the slider.
     What the chosen account holds is its own line, 20 000 € over 1 500 € a month. */
  it('says what the chosen account covers today, apart from the band of the target', async () => {
    mount({ cushion: cushion({ accountIds: ['acc-livret'] }), goals: [] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));
    expect(screen.getByText("Livret A couvre 13,3 mois aujourd'hui.")).toBeTruthy();
    expect(screen.queryByText('Vous êtes couvert')).toBeNull();
  });

  /**
   * The three bands, each with its own message, and the two boundaries the ranges left
   * open: three months is reassuring and nine is still fine.
   */
  it('says something different in each of the three bands', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));
    const slider = screen.getByLabelText('Mois couverts');

    fireEvent.change(slider, { target: { value: '2' } });
    expect(screen.getByText('Une cible trop basse')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '3' } });
    expect(screen.getByText('Une cible confortable')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '9' } });
    expect(screen.getByText('Une cible confortable')).toBeTruthy();

    fireEvent.change(slider, { target: { value: '10' } });
    expect(screen.getByText('Une cible généreuse')).toBeTruthy();
  });

  it('carries, in the top band, a link to the passage that explains it', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    fireEvent.change(screen.getByLabelText('Mois couverts'), { target: { value: '6' } });
    expect(screen.queryByRole('link')).toBeNull();

    fireEvent.change(screen.getByLabelText('Mois couverts'), { target: { value: '11' } });
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(
      '/apprendre/cours/arithmetique-du-long-terme/garantie-nominale',
    );
  });

  /**
   * Opens the cushion's account dropdown and returns what it offers, in order.
   *
   * `option` and not `button`: the list carries `role="listbox"`, and a listbox whose
   * children carry no `option` role is handed to a screen reader with no options in it.
   * They are the same buttons either way; the role is what they announce.
   */
  const cushionAccounts = () => {
    fireEvent.click(screen.getByLabelText(/, Compte qui le finance$/));
    return within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((el) => el.textContent ?? '');
  };

  it('offers the cushion only capital that is guaranteed and available', async () => {
    mount({ cushion: null, goals: [] });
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
  it('rests the cushion on one account only, the second replacing the first', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    // Nothing is ticked here: a list of boxes is exactly the height this replaces.
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);

    fireEvent.click(screen.getByLabelText(/, Compte qui le finance$/));
    fireEvent.click(within(screen.getByRole('listbox')).getByText(/Compte Courant/));
    fireEvent.click(screen.getByLabelText(/, Compte qui le finance$/));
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
  it('names the goal that already holds an account, and says what picking it takes away', async () => {
    mount({ cushion: null, goals: [project({ accountIds: ['acc-livret'] })] });
    await settled();
    fireEvent.click(screen.getByText('Renseigner mon matelas de sécurité'));

    expect(
      cushionAccounts().some(
        (n) => n.includes('Livret A') && n.includes('déjà lié à "Préparer des vacances"'),
      ),
    ).toBe(true);

    fireEvent.click(within(screen.getByRole('listbox')).getByText(/Livret A/));
    expect(screen.getByText(/Ce compte quittera "Préparer des vacances"/)).toBeTruthy();
  });

  /** A cushion stored before the rule keeps its first account, and only that one. */
  it('keeps only the first account of a cushion that carried several', async () => {
    mount({ cushion: cushion({ accountIds: ['acc-livret', 'acc-courant'] }), goals: [] });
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

  it('says the months covered and its standing once it is filled in', async () => {
    mount({ cushion: cushion(), goals: [] });
    await settled();

    // 20 000 € on a 1 500 € month: 13,3 months held against a target of 6.
    expect(screen.getByText(/Matelas de sécurité, 13,3 mois couverts pour 6 visés/)).toBeTruthy();
    expect(screen.getByText('Cible atteinte')).toBeTruthy();
    expect(screen.getByText(/vous dépassez votre cible de 11\s?000,00\s?€/)).toBeTruthy();
  });

  /**
   * The mark beside the heading, and the scale it reads.
   *
   * It reads what the linked account covers against the months that reader asked for, which
   * is `emergencyFundStatus`, the scale the Synthèse tile draws this same cushion with.
   * Banding the target itself against the course's fixed three to nine instead would make a
   * reader who asked for twelve months wear the "that is a lot" colour beside a bar saying
   * underfunded.
   *
   * Read off the style attribute rather than a class: the three colours are tokens picked
   * from a table, and a generated class per status would be three strings a build could
   * not see.
   */
  const cushionMarkColour = () =>
    document.querySelector('span[aria-hidden="true"]')?.getAttribute('style') ?? '';

  it("places the reserve against the stated target, and not against the course's band", async () => {
    // 2 300 € on a 1 000 € month: 2,3 months held, whichever target is set beside them.
    const held = { monthlyExpenses: '1000.00', accountIds: ['acc-courant'] };

    mount({ cushion: cushion({ ...held, monthsCovered: 12 }), goals: [] });
    await settled();
    // A fifth of what this reader asked for. The course would have called twelve months
    // ample and painted the mark in the chart hue kept for that band.
    expect(cushionMarkColour()).toContain('--negative');
    expect(cushionMarkColour()).not.toContain('--c-cash');
    cleanup();

    mount({ cushion: cushion({ ...held, monthsCovered: 2 }), goals: [] });
    await settled();
    // The same 2,3 months, and this reader asked for two: they are past their own target.
    expect(cushionMarkColour()).toContain('--positive');
  });

  it('places nothing when no account funds the cushion', async () => {
    // Nothing is held, so there is nothing to place against the target, and a mark that
    // picked one of the three anyway would be a verdict about no money at all.
    mount({ cushion: cushion({ accountIds: [] }), goals: [] });
    await settled();
    expect(cushionMarkColour()).toContain('--ink-faint');
  });

  it('explains itself when underfunded and points at the passage on the reserve', async () => {
    mount({ cushion: cushion({ accountIds: ['acc-courant'] }), goals: [] });
    await settled();

    expect(screen.getByText('Sous-financé')).toBeTruthy();
    expect(screen.getByText(/il vous manque 6\s?700,00\s?€/)).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/apprendre/cours/flux-reserve-et-discipline/reserve-de-precaution',
    );
  });

  it('can be corrected and deleted', async () => {
    mount({ cushion: cushion(), goals: [] });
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

describe('Goals: the projects', () => {
  /**
   * The invitation and the action are one thing: the empty card carries the button, and
   * there is no second one above it to compete with. A goal existing puts the button
   * back at the top right, and every state has exactly one.
   */
  it('carries the call to action in the empty frame, and nowhere else', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    const buttons = screen.getAllByRole('button', { name: 'Nouvel objectif' });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.closest('article, section, div')?.textContent).toContain(
      "Aucun objectif pour l'instant",
    );
  });

  it('keeps the button once a goal exists, the empty frame being gone', async () => {
    mount({ cushion: null, goals: [project()] });
    await settled();

    expect(screen.queryByText("Aucun objectif pour l'instant")).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Nouvel objectif' })).toHaveLength(1);
  });

  it('shows before every example the mark it prefills', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    for (const name of ['Sécuriser un apport', 'Acheter une voiture', 'Préparer des vacances']) {
      const button = screen.getByRole('button', { name });
      expect(button.querySelector('svg')).toBeTruthy();
    }
  });

  it('offers three examples that prefill the form', async () => {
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

  it('keeps the grid of twenty icons, five by four, behind the square in the header', async () => {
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

  it('opens the grid on the chosen mark, and hands focus back to the square on Escape', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    const trigger = screen.getByLabelText('Icône : aucune');
    fireEvent.click(trigger);
    // Nothing chosen yet, so the walk starts at the first mark rather than nowhere.
    expect(document.activeElement).toBe(screen.getByLabelText('Maison'));

    // Sent from the focused mark, the way a browser sends it: the picker and the dialog
    // around it answer the same key through one stack, and `window` is behind both.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
    // And the dialog the picker sits in is still open: one `Escape` dismisses one layer.
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('closes the grid on a mouse choice, and leaves it open under the arrows', async () => {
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

  it('is created with a name, a target, a horizon and linked accounts', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    fireEvent.change(screen.getByLabelText("Nom de l'objectif"), {
      target: { value: 'Sécuriser un apport' },
    });
    fireEvent.change(screen.getByLabelText('Montant cible'), { target: { value: '40000' } });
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

  it('offers every account but a debt', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    const names = screen.getAllByRole('checkbox').map((el) => el.parentElement?.textContent ?? '');
    expect(names.some((n) => n.includes('PEA'))).toBe(true);
    expect(names.some((n) => n.includes('Livret A'))).toBe(true);
    expect(names.some((n) => n.includes('Prêt immobilier'))).toBe(false);
  });

  it('shows the value beside every account offered', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    expect(screen.getByText(/Compte Courant \(Banque du Toucan\) - 2\s?300,00\s?€/)).toBeTruthy();
  });

  it('names the goal that already holds an account, and offers to move it', async () => {
    mount({ cushion: cushion(), goals: [project()] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    expect(screen.getByText(/Déjà lié à votre matelas de sécurité/)).toBeTruthy();
    expect(screen.getByText(/Déjà lié à "Préparer des vacances"/)).toBeTruthy();
  });

  it('lives without a regular contribution', async () => {
    mount({ cushion: null, goals: [] });
    await settled();
    fireEvent.click(screen.getByText('Nouvel objectif'));

    fireEvent.change(screen.getByLabelText("Nom de l'objectif"), { target: { value: 'Vélo' } });
    fireEvent.change(screen.getByLabelText('Montant cible'), { target: { value: '900' } });
    fireEvent.click(screen.getByText('Enregistrer'));
    await settled();

    expect(post.mock.calls[0]![1]).toMatchObject({
      contributionAmount: null,
      contributionFrequency: null,
    });
  });

  it('projects a date from the contribution, saying once what it assumes', async () => {
    const monthly = { contributionAmount: '500.00', contributionFrequency: 'month' } as const;
    mount({
      cushion: null,
      goals: [
        project({ targetAmount: '10000.00', ...monthly }),
        project({ id: 'goal-2', name: 'Changer de voiture', accountIds: ['acc-vide'], ...monthly }),
      ],
    });
    await settled();

    expect(screen.getAllByText(/la cible serait atteinte en/)).toHaveLength(2);
    expect(screen.getAllByText(/aucun rendement n'est supposé/)).toHaveLength(1);
  });

  /**
   * The three ways a running goal's rhythm can land on its date, on the page.
   *
   * Dated from the month the test runs in rather than from a written day: the months left
   * are counted from today, so a fixture carrying a fixed creation date would have
   * measured a different horizon every month and changed band on its own one day.
   *
   * Twenty months of horizon, because a tenth of twenty is a whole two: the band falls
   * between a slack of two months and a slack of one, where it can be pinned.
   */
  const madeThisMonth = () => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  };
  const plan = (targetAmount: string) =>
    project({
      accountIds: ['acc-vide'],
      createdAt: madeThisMonth(),
      horizonMonths: 20,
      targetAmount,
      contributionAmount: '100.00',
      contributionFrequency: 'month',
    });

  it('says a plan that lands with room to spare is on time, and leaves it at that', async () => {
    // Eighteen months of contributions inside twenty: two months of slack, the band.
    mount({ cushion: null, goals: [plan('1800.00')] });
    await settled();

    expect(screen.getByText('Dans les temps')).toBeTruthy();
    expect(screen.queryByText('En cours')).toBeNull();
    expect(screen.queryByText(/refermerait l'écart/)).toBeNull();
  });

  it('calls the margin thin one month before that, without a word of advice', async () => {
    mount({ cushion: null, goals: [plan('1900.00')] });
    await settled();

    expect(screen.getByText('Marge faible')).toBeTruthy();
    // A thin margin still lands on the date: there is no gap to close, so nothing is
    // said about closing one.
    expect(screen.queryByText(/refermerait l'écart/)).toBeNull();
  });

  it('measures the gap past the date, and names the two figures that close it', async () => {
    mount({ cushion: null, goals: [plan('2100.00')] });
    await settled();

    expect(screen.getByText('En retard sur la cible')).toBeTruthy();
    // The two levers the data supports, and no third one: the page computes and
    // displays, so it states what would close the gap rather than telling anyone to.
    expect(screen.getByText(/Un versement plus élevé ou une échéance plus lointaine/)).toBeTruthy();
  });

  /**
   * A goal that states no rhythm cannot be projected, and missing data is not a state:
   * the row says what it has always said and writes no projection at all.
   */
  it('falls back on the standing when there is no rhythm to project', async () => {
    mount({
      cushion: null,
      goals: [project({ accountIds: ['acc-vide'], createdAt: madeThisMonth(), horizonMonths: 20 })],
    });
    await settled();

    expect(screen.getByText('En cours')).toBeTruthy();
    expect(screen.queryByText(/la cible serait atteinte en/)).toBeNull();
    for (const label of ['Dans les temps', 'Marge faible', 'En retard sur la cible']) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('says one goal is reached, and another has passed its date', async () => {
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
  it('says which horizon is stored when the handle cannot show it', async () => {
    mount({ cushion: null, goals: [project({ horizonMonths: 480, createdAt: madeThisMonth() })] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    expect(screen.getByLabelText('Horizon')).toHaveProperty('value', '51');
    expect(screen.getByText(/dans 30 ans/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/enregistré à 480 mois/);
  });

  it('says nothing of the sort for a horizon the handle does carry', async () => {
    mount({ cushion: null, goals: [project({ horizonMonths: 360, createdAt: madeThisMonth() })] });
    await settled();
    fireEvent.click(screen.getByLabelText('Modifier'));

    expect(screen.getByLabelText('Horizon')).toHaveProperty('value', '51');
    expect(screen.queryByRole('status')).toBeNull();
  });

  /**
   * An account funds one goal, so the total across the projects counts it once. The API is
   * what makes the double link impossible; this is the page adding up accordingly.
   */
  it('does not double an account across two projects', async () => {
    mount({
      cushion: null,
      goals: [project(), project({ id: 'goal-2', accountIds: ['acc-pea'] })],
    });
    await settled();

    // The first project holds the current account (2 300), the second the PEA (41 000).
    expect(screen.getByText(/43\s?300,00\s?€/)).toBeTruthy();
  });

  it('deletes itself, saying what does not move', async () => {
    mount({ cushion: null, goals: [project()] });
    await settled();

    fireEvent.click(screen.getByLabelText('Supprimer'));
    expect(
      screen.getByText("L'objectif sera effacé. Vos comptes et leurs soldes restent inchangés."),
    ).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Supprimer'));
    await settled();
    expect(del).toHaveBeenCalledWith('/goals/goal-1');
  });
});

/**
 * What the tab bar used to hold.
 *
 * The cushion and the projects were two subpages, and the tab bar was what took the
 * reader from one to the other. There is no bar left to click, so the tests that walked
 * it are replaced by the thing that made it unnecessary: both ends are on one screen,
 * the cushion first, and the address the bar's second tab pointed at now lands on the
 * band itself.
 */
describe('Goals: one screen', () => {
  it('shows the cushion and the projects together, with no tab bar', async () => {
    mount({ cushion: cushion(), goals: [project()] });
    await settled();

    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText(/Matelas de sécurité, 13,3 mois couverts pour 6 visés/)).toBeTruthy();
    expect(screen.getByText('Préparer des vacances')).toBeTruthy();
  });

  it('puts the cushion first, the rule under the projects being about both', async () => {
    mount({ cushion: cushion(), goals: [project()] });
    await settled();

    const headings = screen.getAllByRole('heading').map((h) => h.textContent ?? '');
    expect(headings[0]).toBe('Objectifs');
    expect(headings[1]).toMatch(/^Matelas de sécurité/);
    expect(headings[2]).toBe('Vos projets');
  });

  /**
   * `/objectifs/matelas` is an address readers bookmarked. App.tsx redirects it to
   * `/objectifs#matelas`, which is only an address if something on the page answers to
   * that name: this is the half that lives here.
   */
  it('names the cushion band so the old address lands on it', async () => {
    mount({ cushion: cushion(), goals: [] });
    await settled();

    const anchor = document.getElementById('matelas');
    expect(anchor).toBeTruthy();
    expect(anchor?.textContent).toContain('Matelas de sécurité');
  });

  it('names the invitation too, a reader without a cushion having the same bookmark', async () => {
    mount({ cushion: null, goals: [] });
    await settled();

    expect(document.getElementById('matelas')?.textContent).toContain(
      'Renseigner mon matelas de sécurité',
    );
  });

  /** Creation order says nothing; what has slipped is read first. */
  it('reads the projects in the order they press', async () => {
    mount({
      cushion: null,
      goals: [
        project({ id: 'a', name: 'Atteint', targetAmount: '100.00' }),
        project({ id: 'b', name: 'Sans échéance', targetAmount: '99999.00', horizonMonths: null }),
        project({
          id: 'c',
          name: 'En retard',
          targetAmount: '99999.00',
          horizonMonths: 1,
          createdAt: '2020-01-01T00:00:00.000Z',
        }),
        project({ id: 'd', name: 'En cours', targetAmount: '99999.00', horizonMonths: 240 }),
      ],
    });
    await settled();

    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(names).toEqual(['En retard', 'En cours', 'Sans échéance', 'Atteint']);
  });

  /**
   * The share was drawn and never written: it existed as the width of a bar, which is
   * the one reading a list of goals cannot be scanned for.
   */
  it('writes the share of each project as a figure', async () => {
    mount({ cushion: null, goals: [project({ targetAmount: '4600.00' })] });
    await settled();

    // 2 300 € on a 4 600 € target, once beside the name and once at the end of the bar
    // for a phone: CSS shows one, and jsdom has no width to choose.
    expect(screen.getAllByText('50 %')).toHaveLength(2);
  });
});

/**
 * "Réuni sur l'ensemble de vos objectifs : 18 000,00 €" sat under the heading "Vos
 * projets", over two projects holding 0 and 6 000: the reader adds what is in front of
 * them and reads 18 000. Naming the cushion in the sentence was not enough, because the
 * page has already set it apart in a card of its own above, under its own title and
 * described as something else. So the figure came back to what the sentence stands over,
 * and it says the same thing whether or not a cushion exists.
 */
describe('Goals: what the total over the projects counts', () => {
  const total = () => screen.getByText(/Mis de côté pour/).textContent?.replace(/\s/g, ' ') ?? '';

  it('leaves the cushion out, card of its own that it is', async () => {
    mount({
      cushion: cushion({ accountIds: ['acc-livret'] }),
      goals: [project({ accountIds: [] }), project({ id: 'goal-2', accountIds: ['acc-courant'] })],
    });
    await settled();

    // 2 300 on the project's current account, and not the cushion's 20 000 passbook.
    expect(total()).toBe('Mis de côté pour vos projets : 2 300,00 €');
  });

  it('says the same thing when there is no cushion at all', async () => {
    mount({ cushion: null, goals: [project({ accountIds: ['acc-courant'] })] });
    await settled();

    expect(total()).toBe('Mis de côté pour vos projets : 2 300,00 €');
  });
});

/**
 * The reader's own order. The page already arrives sorted by what presses first, which
 * is a choice and not an absence: what is added here is the way to ask for another one.
 */
describe('Goals: the order the reader picks', () => {
  const rowNames = () =>
    screen.getAllByRole('listitem').map((li) => li.querySelector('h3')?.textContent ?? '');

  const three: Goal[] = [
    project({ id: 'g1', name: 'Vacances', horizonMonths: 24, accountIds: ['acc-vide'] }),
    project({ id: 'g2', name: 'Apport', horizonMonths: 3, accountIds: ['acc-vide'] }),
    project({ id: 'g3', name: 'Voiture', horizonMonths: 36, accountIds: ['acc-livret'] }),
  ];

  it('opens on the order that puts what presses first, with no choice made', async () => {
    mount({ cushion: null, goals: three });
    await settled();

    expect(rowNames()).toEqual(['Apport', 'Vacances', 'Voiture']);
  });

  it('re-reads the list under the criterion picked', async () => {
    mount({ cushion: null, goals: three });
    await settled();

    fireEvent.click(screen.getByLabelText(/, Trier par$/));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Avancement'));

    // Voiture is the only one with money behind it; the other two are at zero and keep
    // the order the answer gave them.
    expect(rowNames()).toEqual(['Voiture', 'Vacances', 'Apport']);
  });

  /**
   * The label and the control's own name are one wording, `common:sort.by`, which the
   * operations list already labels its sort bar with. Asserted in both languages: a key
   * that resolved in neither would render itself, and in only one would ship a French
   * word to an English reader.
   */
  it('labels the control in both languages, criteria included', async () => {
    mount({ cushion: null, goals: three });
    await settled();

    expect(screen.getByText('Trier par')).toBeTruthy();
    expect(screen.getByLabelText(/, Trier par$/)).toBeTruthy();
    expect(screen.getByLabelText(/, Trier par$/).textContent).toContain('Par échéance');

    await act(() => i18n.changeLanguage('en'));
    expect(screen.getByText('Sort by')).toBeTruthy();
    expect(screen.getByLabelText(/, Sort by$/).textContent).toContain('By due date');
  });

  it('offers nothing to order while there is one project', async () => {
    mount({ cushion: null, goals: [project()] });
    await settled();

    expect(screen.queryByLabelText(/, Trier par$/)).toBeNull();
  });
});

describe('Goals: a failed load', () => {
  it('says the goals did not arrive rather than drawing skeletons for ever', async () => {
    mount({ cushion: null, goals: [] }, PROFILE, '/goals');
    await settled();
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('loadError.title'));
  });

  it('says so in the cushion band alone when only the questionnaire failed', async () => {
    mount({ cushion: null, goals: [] }, PROFILE, '/profile');
    await settled();
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('loadError.title'));
    expect(screen.getByText(i18n.t('goals:goal.empty.title'))).toBeTruthy();
  });
});
