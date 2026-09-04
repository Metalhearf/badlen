import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';
import type { Situation } from '../../lib/profile';

installLocalStorage();

const get = vi.fn();
const put = vi.fn();
const patch = vi.fn();

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../../lib/api', () => ({
  ApiError,
  api: {
    get: (path: string) => get(path),
    put: (path: string, body: unknown) => put(path, body),
    post: vi.fn(),
    patch: (path: string, body: unknown) => patch(path, body),
    del: vi.fn(),
  },
}));

const refresh = vi.fn();
// Which account is reading. Mutable, because the demonstration suite at the foot of
// this file asks the same card to answer the other way.
let isDemo = false;
vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'u1', firstName: 'Demo', lastName: 'Compte', isDemo },
    refresh,
  }),
}));

const i18n = (await import('../../i18n')).default;
const { ProfileTab } = await import('./ProfileTab');

/**
 * What the settings ask, the safety cushion excepted.
 *
 * The cushion is not a field here, "Matelas de sécurité visé (mois)" above the
 * withholding rate and the dependents: it is a goal, and it lives on /objectifs with its
 * two figures, its funding account and its states. That is what these tests hold: the
 * questionnaire keeps the withholding rate and the dependents, and asks for no emergency
 * fund of any kind.
 *
 * The derived target is untouched and still on the Dashboard tile, computed by
 * `lib/profile` from the same questionnaire, which is why the dependents below matter to
 * more than themselves.
 */
const PROFILE = {
  risk: { score: 40, byClass: [] },
  cash: 12000,
  monthlyExpenses: 2000,
  monthsCovered: 6,
  loanMonthly: 0,
  situation: {
    birthDate: '1990-05-10',
    pro: 'cdi',
    owner: false,
    dependents: 0,
    salary: 3000,
    fixedExpenses: 1800,
    taxRate: 10,
  },
};

function mount(profile: typeof PROFILE = PROFILE, client = fresh()) {
  get.mockResolvedValue(profile);
  // Echo the saved questionnaire back the way the route does, ownership included: it is
  // re-derived server side from the real-estate section, not taken from the form.
  put.mockImplementation((_path: string, body: Situation) =>
    Promise.resolve({ ...profile, situation: { ...body, owner: profile.situation.owner } }),
  );
  return render(
    <QueryClientProvider client={client}>
      <ProfileTab />
    </QueryClientProvider>,
  );
}

const fresh = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The one control that sends anything now. */
const saveButton = () => screen.getByRole('button', { name: 'Enregistrer' });

/**
 * react-query defers a mutation past the microtask queue, so `act` alone never sees the
 * request go out: one macrotask is what makes the saved body readable here.
 */
const settled = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

/** Pick an employment status. That control is a listbox: open it, then choose. */
function pickPro(optionLabel: string) {
  const row = screen.getByText('Situation professionnelle').closest('label')!;
  fireEvent.click(row.querySelector('button')!);
  fireEvent.click(within(screen.getByRole('listbox')).getByText(optionLabel));
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProfileTab, une fois le matelas parti', () => {
  it('ne demande plus de matelas de sécurité, sous aucun nom', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    expect(screen.queryByLabelText('Matelas de sécurité visé (mois)')).toBeNull();
    // And not under another wording either: the whole subject left this tab.
    expect(document.body.textContent).not.toContain('Matelas');
  });

  it('garde exactement les deux champs, dans cet ordre', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    const fields = [...document.querySelectorAll('input[type="number"]')].map(
      (el) => document.querySelector(`label[for="${el.id}"] span`)?.textContent,
    );
    expect(fields).toEqual([
      'Salaire net mensuel',
      'Dépenses mensuelles incompressibles',
      'Taux de prélèvement à la source (%)',
      'Personnes à charge',
    ]);
  });

  it('enregistre le taux et les personnes à charge, et rien de plus', async () => {
    mount();
    const dependents = await screen.findByLabelText('Personnes à charge');

    fireEvent.change(dependents, { target: { value: '2' } });
    fireEvent.click(saveButton());
    await settled();
    expect(put).toHaveBeenCalledWith(
      '/profile',
      expect.objectContaining({ dependents: 2, taxRate: 10 }),
    );
    // The key the cushion now owns never leaves this form: writing it from here would
    // give the same figure two authors.
    expect(Object.keys(put.mock.calls[0]![1] as object)).not.toContain('targetMonthsOverride');
  });

  it('garde le reste du questionnaire vivant', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    pickPro('Indépendant');
    fireEvent.click(saveButton());
    await settled();
    expect(put).toHaveBeenCalledWith('/profile', expect.objectContaining({ pro: 'independant' }));
  });

  it('dit la même chose en anglais', async () => {
    await i18n.changeLanguage('en');
    mount();
    await screen.findByLabelText('Dependents');
    expect(screen.getByLabelText('Withholding tax rate (%)')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Emergency fund');
    await i18n.changeLanguage('fr');
  });
});

/**
 * The three cases the explicit save exists for: nothing leaves before the click, one
 * click sends everything that changed whichever route it belongs to, and a refusal is
 * met on the card rather than swallowed.
 */
describe('ProfileTab, enregistrement explicite', () => {
  it("n'envoie rien tant que le bouton n'est pas cliqué", async () => {
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.blur(salary);
    await settled();

    expect(put).not.toHaveBeenCalled();
    // And the card says so, or the button is only the opposite trap.
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
  });

  it('envoie tout au clic, le questionnaire et les noms ensemble', async () => {
    patch.mockResolvedValue({});
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: 'Alice' } });
    fireEvent.click(saveButton());
    await settled();

    // Two routes, one gesture: the names ride on /auth/me and the rest on /profile.
    expect(patch).toHaveBeenCalledWith('/auth/me', { firstName: 'Alice', lastName: 'Compte' });
    expect(put).toHaveBeenCalledWith('/profile', expect.objectContaining({ salary: 4200 }));
  });

  it('dit que tout est parti une fois le questionnaire enregistré', async () => {
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.click(saveButton());
    await settled();

    expect(screen.queryByText('Modifications non enregistrées')).toBeNull();
    expect(screen.getByText('Modifications enregistrées')).toBeTruthy();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('montre le refus et garde la saisie', async () => {
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');
    // After mount, which installs the echoing implementation this test has to replace.
    put.mockRejectedValue(new ApiError(403, 'Compte de démonstration en lecture seule.'));

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.click(saveButton());
    await settled();

    // In the action row, where the click happened, and in place of the unsaved mark
    // rather than beside it.
    expect(screen.getByRole('alert').textContent).toBe('Compte de démonstration en lecture seule.');
    expect(screen.queryByText('Modifications non enregistrées')).toBeNull();
    // The refusal leaves the card exactly as it was typed, still offering to try again.
    expect((screen.getByLabelText('Salaire net mensuel') as HTMLInputElement).value).toBe('4200');
    expect((saveButton() as HTMLButtonElement).disabled).toBe(false);

    // And it stops describing the card the moment a figure moves.
    fireEvent.change(salary, { target: { value: '4300' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
  });

  it('retrouve la saisie non enregistrée en revenant sur l’onglet', async () => {
    const client = fresh();
    mount(PROFILE, client);
    const salary = await screen.findByLabelText('Salaire net mensuel');
    fireEvent.change(salary, { target: { value: '4200' } });
    await settled();

    // Leaving the tab: the card is unmounted, nothing was sent.
    cleanup();
    expect(put).not.toHaveBeenCalled();

    mount(PROFILE, client);
    const back = await screen.findByLabelText('Salaire net mensuel');
    expect((back as HTMLInputElement).value).toBe('4200');
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
  });
});

/**
 * The questionnaire is the demonstration's own figures: the salary, the fixed expenses,
 * the withholding rate and the dependents are what every projection, every budget and
 * every cushion the visitor reads is computed from. A visitor who rewrote the salary
 * would move the numbers the next visitor arrives to look at — "pour pas niquer les
 * chiffres", in the maintainer's words — which is why the eight fields go under the veil
 * and the title and the two sentences above them do not.
 */
describe('la situation personnelle sur le compte de démonstration', () => {
  it('laisse voir les huit champs et n’en laisse atteindre aucun', async () => {
    isDemo = true;
    const { container } = mount();
    await screen.findByLabelText('Salaire net mensuel');

    // Legible: the fields are drawn, filled, and named.
    expect((screen.getByLabelText('Salaire net mensuel') as HTMLInputElement).value).toBe(
      String(PROFILE.situation.salary),
    );
    expect(screen.getByText(i18n.t('demoLock.note'))).toBeTruthy();
    // And unreachable, the save button with them.
    expect(reachable(container)).toEqual([]);
    expect(put).not.toHaveBeenCalled();
  });

  it('ne change rien pour un compte ordinaire', async () => {
    isDemo = false;
    const { container } = mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container)).toContain(salary);
  });
});
