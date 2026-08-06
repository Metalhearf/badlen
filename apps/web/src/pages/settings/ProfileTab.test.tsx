import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import type { Situation } from '../../lib/profile';

installLocalStorage();

const get = vi.fn();
const put = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    put: (path: string, body: unknown) => put(path, body),
    post: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
  },
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { firstName: 'Demo', lastName: 'Compte' }, refresh: vi.fn() }),
}));

const i18n = (await import('../../i18n')).default;
const { ProfileTab } = await import('./ProfileTab');

/**
 * What the settings ask, now that the safety cushion has left them.
 *
 * The cushion used to be a field here, "Matelas de sécurité visé (mois)", sitting above
 * the withholding rate and the dependents. It is a goal now and lives on /objectifs with
 * its two figures, its funding account and its states, so this form is one field shorter
 * and the two that follow it moved up into its place. That shift is what these tests
 * hold: the questionnaire keeps the withholding rate and the dependents, and asks for no
 * emergency fund of any kind.
 *
 * The derived target the removed field named is untouched and still on the Dashboard
 * tile, computed by `lib/profile` from the same questionnaire, which is why the
 * dependents below matter to more than themselves.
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

function mount(profile: typeof PROFILE = PROFILE) {
  get.mockResolvedValue(profile);
  // Echo the saved questionnaire back the way the route does, ownership included: it is
  // re-derived server side from the real-estate section, not taken from the form.
  put.mockImplementation((_path: string, body: Situation) =>
    Promise.resolve({ ...profile, situation: { ...body, owner: profile.situation.owner } }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProfileTab />
    </QueryClientProvider>,
  );
}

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
    fireEvent.blur(dependents);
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
