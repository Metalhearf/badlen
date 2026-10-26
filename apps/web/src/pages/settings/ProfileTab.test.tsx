import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';
import type { Situation } from '../../lib/profile';

installLocalStorage();

const { get, put, patch, ApiError } = await import('../../test/doubles/api');

const refresh = vi.fn();
// Which account is reading. Mutable, because the demonstration suite at the foot of
// this file asks the same card to answer the other way.
let isDemo = false;
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({
  user: { id: 'u1', firstName: 'Demo', lastName: 'Compte', isDemo },
  refresh,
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

function mount(profile: { situation: Partial<Situation> } = PROFILE, client = fresh()) {
  get.mockResolvedValue(profile);
  // Echo the saved questionnaire back the way the route does, ownership included: it is
  // re-derived server side from the real-estate section, not taken from the form.
  put.mockImplementation((_path: string, body?: unknown) =>
    Promise.resolve({
      ...profile,
      situation: { ...(body as Situation), owner: profile.situation.owner },
    }),
  );
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ProfileTab />
      </QueryClientProvider>
    </MemoryRouter>,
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

/** What a screen reader calls a control that is named by a `<label>`. */
const labelOf = (el: Element) => document.querySelector(`label[for="${el.id}"]`)?.textContent ?? '';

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

describe('ProfileTab, once the cushion has left', () => {
  it('asks for no safety cushion, under any name', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    expect(screen.queryByLabelText('Matelas de sécurité visé (mois)')).toBeNull();
    // And not under another wording either: the whole subject left this tab. The word
    // is on the card, in the marks and the legend naming what these fields feed, so what
    // is held is that nothing here asks for it: no control carries it in its name.
    const named = [...document.querySelectorAll('input, button')].map(
      (el) => el.getAttribute('aria-label') ?? labelOf(el),
    );
    expect(named.filter((n) => n.includes('Matelas'))).toEqual([]);
  });

  it('keeps exactly the two fields, in that order', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    const fields = [...document.querySelectorAll('input[inputmode]:not(#p-birth)')].map(
      (el) => document.querySelector(`label[for="${el.id}"]`)?.textContent,
    );
    expect(fields).toEqual([
      'Salaire net mensuel',
      'Dépenses mensuelles incompressibles',
      'Taux de prélèvement à la source (%)',
      'Personnes à charge',
      'Âge de départ à la retraite',
    ]);
  });

  it('saves the rate and the dependents, and nothing more', async () => {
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

  it('reads a French salary, and refuses a count it would have to guess', async () => {
    mount();
    const dependents = await screen.findByLabelText('Personnes à charge');

    fireEvent.change(screen.getByLabelText('Salaire net mensuel'), {
      target: { value: '2\u202f500,50 €' },
    });
    fireEvent.change(dependents, { target: { value: '1,5' } });
    fireEvent.click(saveButton());
    await settled();
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Personnes à charge\u202f: saisissez un nombre entier, comme 3.',
    );

    fireEvent.change(dependents, { target: { value: '1' } });
    fireEvent.click(saveButton());
    await settled();
    expect(put).toHaveBeenCalledWith(
      '/profile',
      expect.objectContaining({ salary: 2500.5, dependents: 1 }),
    );
  });

  it('keeps the rest of the questionnaire alive', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    pickPro('Indépendant');
    fireEvent.click(saveButton());
    await settled();
    expect(put).toHaveBeenCalledWith('/profile', expect.objectContaining({ pro: 'independant' }));
  });

  it('says the same thing in English', async () => {
    await i18n.changeLanguage('en');
    mount();
    await screen.findByLabelText('Dependents');
    expect(screen.getByLabelText('Withholding tax rate (%)')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Emergency fund');
  });
});

/**
 * The three cases the explicit save exists for: nothing leaves before the click, one
 * click sends everything that changed whichever route it belongs to, and a refusal is
 * met on the card rather than swallowed.
 */
describe('ProfileTab, enregistrement explicite', () => {
  it('sends nothing while the button has not been clicked', async () => {
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.blur(salary);
    await settled();

    expect(put).not.toHaveBeenCalled();
    // And the card says so, or the button is only the opposite trap.
    expect(screen.getByText('Modifications non enregistrées')).toBeTruthy();
  });

  it('sends everything on the click, the questionnaire and the names together', async () => {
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

  it('says everything went once the questionnaire is saved', async () => {
    mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.click(saveButton());
    await settled();

    expect(screen.queryByText('Modifications non enregistrées')).toBeNull();
    expect(screen.getByText('Modifications enregistrées')).toBeTruthy();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the refusal and keeps what was typed', async () => {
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

  it('finds the unsaved typing back on returning to the tab', async () => {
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
 * would move the numbers the next visitor arrives to look at, which is why the eight
 * fields go under the veil and the title and the two sentences above them do not.
 */
describe('the personal situation on the demonstration account', () => {
  it('leaves the eight fields visible and lets none of them be reached', async () => {
    isDemo = true;
    const { container } = mount();
    await screen.findByLabelText('Salaire net mensuel');

    // Legible: the fields are drawn, filled, and named.
    expect((screen.getByLabelText('Salaire net mensuel') as HTMLInputElement).value).toBe(
      String(PROFILE.situation.salary),
    );
    expect(screen.getByText(i18n.t('demoLock.note'))).toBeTruthy();
    // And unreachable, the save button with them. The legend's three doors are outside
    // the veil with the title and the sentences, for the reason they are: a visitor
    // reading what a field feeds is not editing the demonstration's figures.
    expect(reachable(container).map((el) => el.getAttribute('href'))).toEqual([
      '/',
      '/objectifs#matelas',
      '/',
    ]);
    expect(put).not.toHaveBeenCalled();
  });

  it('changes nothing for an ordinary account', async () => {
    isDemo = false;
    const { container } = mount();
    const salary = await screen.findByLabelText('Salaire net mensuel');

    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container)).toContain(salary);
  });
});

/**
 * What the card says about each field, now that the word beside the symbol is gone.
 *
 * A symbol says which figure reads the field, the legend names it once and opens the
 * screen that shows it at work, and a field no figure reads says so in a word. The
 * blanket "everything is optional" left with them: it was the sentence the employment
 * status quietly contradicted.
 */
describe('ProfileTab, what each field is for', () => {
  it('marks every field, with a figure or with the word for none', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');
    const grid = document.querySelector('.grid')!;

    expect(grid.querySelectorAll('[role="img"][aria-label="Matelas"]')).toHaveLength(4);
    expect(grid.querySelectorAll('[role="img"][aria-label="Endettement"]')).toHaveLength(1);
    expect(
      [...grid.querySelectorAll('span')].filter((s) => s.textContent === 'Facultatif'),
    ).toHaveLength(4);
    // Nine fields, each one answered: no field is left saying nothing. The sixth mark is
    // the retirement age's explanation.
    expect(grid.querySelectorAll('[role="img"]')).toHaveLength(6);
    expect(document.body.textContent).not.toContain('Tout est facultatif');
    // The legend used to gloss "Facultatif", which the word says on its own where it is
    // posted, so the gloss was a line of the card explaining a line of the card.
    expect(document.body.textContent).not.toContain('marque un champ');
  });

  it('lays each link on the screen name the sentence already wrote', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');
    const links = [...document.querySelectorAll('a')];

    // The cushion is read on two screens and its sentence names both, so it carries two
    // links where the single pill before it opened one of them and ignored the other.
    expect(links.map((a) => a.textContent)).toEqual(['Synthèse', 'Objectifs', 'Synthèse']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/', '/objectifs#matelas', '/']);
    // Underlined and not only tinted: a word mid-sentence that differs from the text
    // beside it by its colour alone is not a link to a reader who cannot see the colour.
    for (const a of links) expect(a.className).toContain('underline');
    // A word reading "Objectifs" out of context says nothing about what opens it, so the
    // accessible name carries the figure as well. Read back through i18n rather than
    // retyped: the separator before the colon is a narrow no-break space.
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual([
      i18n.t('profile:situation.uses.open', { figure: 'Matelas', screen: 'Synthèse' }),
      i18n.t('profile:situation.uses.open', { figure: 'Matelas', screen: 'Objectifs' }),
      i18n.t('profile:situation.uses.open', { figure: 'Endettement', screen: 'Synthèse' }),
    ]);
  });
});

/**
 * The employment status nobody stated.
 *
 * `EMPTY_FORM.pro` was 'cdi' and `toSituation` sent it whatever happened, so a reader who
 * never touched the field declared a permanent contract on their first save: a cushion
 * target computed on three months, and "Target based on your situation: Permanent
 * contract" under a tile. The guard in `CushionDialog` is `situation.pro !== undefined`,
 * and this form was what made it never fire.
 */
describe('ProfileTab, the employment status nobody stated', () => {
  const noPro = { ...PROFILE, situation: { ...PROFILE.situation, pro: undefined } };
  /** What actually leaves the browser: `JSON.stringify` drops an undefined value. */
  const sent = () => JSON.parse(JSON.stringify(put.mock.calls[0]![1]));

  it('opens on an answer that is not a contract', async () => {
    mount(noPro);
    await screen.findByLabelText('Personnes à charge');

    const row = screen.getByText('Situation professionnelle').closest('label')!;
    expect(row.querySelector('button')!.textContent).toContain('Non précisée');
  });

  it('sends no status when none was picked', async () => {
    mount(noPro);
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.click(saveButton());
    await settled();
    expect(sent()).not.toHaveProperty('pro');
  });

  it('takes a stated status back', async () => {
    mount();
    await screen.findByLabelText('Personnes à charge');

    pickPro('Non précisée');
    fireEvent.click(saveButton());
    await settled();
    expect(sent()).not.toHaveProperty('pro');
  });

  it('sends no dependents either, for the same reason', async () => {
    // The other figure the form used to answer for the reader. Zero reads the same as
    // nothing everywhere `lib/profile` looks at it, so it was never a false sentence, but
    // it was still a number nobody typed.
    mount({ ...PROFILE, situation: { ...PROFILE.situation, dependents: undefined } });
    const salary = await screen.findByLabelText('Salaire net mensuel');

    fireEvent.change(salary, { target: { value: '4200' } });
    fireEvent.click(saveButton());
    await settled();
    expect(sent()).not.toHaveProperty('dependents');
  });
});
