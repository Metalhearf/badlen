import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
 * The field left empty to take the computed target never said what that target was, so
 * the only way to learn the figure being accepted was to go and read the dashboard tile.
 * The number is not on the server: `deriveProfile` computes it in the browser from the
 * situation this very form holds, so it can also follow the inputs that move it.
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

const field = () => screen.getByLabelText('Matelas de sécurité visé (mois)');

/** The line the field points at with aria-describedby. */
function hint(): string {
  const id = field().getAttribute('aria-describedby')!;
  return document.getElementById(id)?.textContent ?? '';
}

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

describe('ProfileTab : la cible de matelas calculee', () => {
  it('nomme la cible calculee sous le champ laisse vide', async () => {
    mount();
    await screen.findByLabelText('Matelas de sécurité visé (mois)');

    // A permanent contract, no dependents, not an owner, under 55: four months.
    expect(field()).toHaveProperty('value', '');
    expect(hint()).toBe(
      "Vide : l'objectif calculé depuis votre situation, soit 4 mois aujourd'hui.",
    );
    // The figure is not in the field, so the field cannot read as filled.
    expect(field().getAttribute('placeholder')).toBeNull();
  });

  it('suit la situation en direct, sans la demander au serveur', async () => {
    mount();
    await screen.findByLabelText('Matelas de sécurité visé (mois)');
    get.mockClear();

    // Self-employed: eight. Unemployed: nine. Neither figure is fetched.
    pickPro('Indépendant');
    expect(hint()).toContain('soit 8 mois');

    pickPro('Sans emploi');
    expect(hint()).toContain('soit 9 mois');

    // Dependents move it too, and this one is not even saved yet: three of them add a
    // month and a half on top of the nine.
    fireEvent.change(screen.getByLabelText('Personnes à charge'), { target: { value: '3' } });
    expect(hint()).toContain('soit 11 mois');
    expect(get).not.toHaveBeenCalled();
  });

  it('compte la residence principale, que le formulaire ne demande pas', async () => {
    // Ownership is derived server side from holding a residence principale, so it comes
    // off the loaded copy rather than from an input, and still has to count.
    mount({ ...PROFILE, situation: { ...PROFILE.situation, owner: true } });
    await screen.findByLabelText('Matelas de sécurité visé (mois)');
    expect(hint()).toContain('soit 5 mois');
  });

  it('distingue « vide, donc calcule » de « decide par moi »', async () => {
    mount();
    await screen.findByLabelText('Matelas de sécurité visé (mois)');

    fireEvent.change(field(), { target: { value: '9' } });
    // The stated figure wins, and the line says which number is whose rather than
    // disappearing, so what is being replaced stays readable.
    expect(hint()).toBe(
      "L'objectif calculé depuis votre situation est de 4 mois. Le vôtre le remplace.",
    );

    fireEvent.change(field(), { target: { value: '' } });
    expect(hint()).toContain('Vide :');
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    mount();
    const input = await screen.findByLabelText('Emergency fund target (months)');
    const id = input.getAttribute('aria-describedby')!;
    expect(document.getElementById(id)?.textContent).toBe(
      'Empty: the target derived from your situation, 4 months today.',
    );
    await i18n.changeLanguage('fr');
  });
});
