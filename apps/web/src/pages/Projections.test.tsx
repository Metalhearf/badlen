import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn().mockResolvedValue({});

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch, del: vi.fn() },
}));

const { Projections } = await import('./Projections');
const { adoptServerPreferences, clearPreferences } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

/** recharts measures a box jsdom never lays out; without these it draws nothing. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 288, top: 0, left: 0, right: 640, bottom: 288, x: 0, y: 0 }) as DOMRect;

interface Rung {
  threshold: number;
  reached: string | null;
  projected: string | null;
  share: number | null;
  custom: boolean;
}

/**
 * The ladder as the server hands it over, with a net worth of 8 200 euros behind it: the
 * reader this page was failing, whose whole scale used to start at a figure four times
 * out of reach.
 */
function payload(milestones: Rung[], latestNet = 8200) {
  return {
    rate: 5,
    milestones,
    series: [{ date: '2026-08-31', total: latestNet }],
  };
}

const decile = (threshold: number, share: number, reached: string | null): Rung => ({
  threshold,
  share,
  reached,
  projected: reached ? null : '2036-05',
  custom: false,
});

const LADDER: Rung[] = [
  decile(4600, 10, '2025-07'),
  decile(13200, 20, null),
  decile(148100, 50, null),
];

/** The two requests this page makes, answered by path. */
function answer(body: unknown) {
  get.mockImplementation((path: string) =>
    path.startsWith('/budget')
      ? Promise.resolve({ income: '0', expenses: '0', available: '0' })
      : Promise.resolve(body),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Projections />
    </QueryClientProvider>,
  );
}

/**
 * react-query batches its notifications through `setTimeout(cb, 0)`, so the render
 * carrying the answer is a macrotask behind the promise. Ticks, not a poll: the page
 * makes two requests and the first render of a run also waits on i18next handing over the
 * analytics namespace, which is one tick more than the second render needs. Bounded, and
 * it costs no wall clock -- a `waitFor` here would spend a second of a loaded box's CPU
 * to learn the same thing.
 */
async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  clearPreferences();
  vi.clearAllMocks();
});

describe('Projections : les jalons disent ce qu ils valent', () => {
  it('met sous chaque palier la part des menages qu il depasse', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    // The figure is exact, and formatted with the locale's own narrow space, so the
    // matcher tolerates whichever space `Intl` chose rather than hard-coding one.
    expect(screen.getByText(/^4\s?600\s?€$/)).toBeTruthy();
    expect(screen.getByText('devant 10 % des ménages')).toBeTruthy();
    expect(screen.getByText('devant 20 % des ménages')).toBeTruthy();
    // The median rung is named as a half and not as a percentage, which is how anyone
    // says it out loud.
    expect(screen.getByText('devant la moitié des ménages')).toBeTruthy();
  });

  it('dit en une phrase ou se situe le lecteur, sur le dernier palier franchi', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect(screen.getByText(/vous place devant 10 % des ménages/)).toBeTruthy();
  });

  it('ne dit rien de la position quand aucun palier n est derriere le lecteur', async () => {
    // Told they are ahead of nobody, a reader starting out learns nothing they wanted to
    // know. The ladder still draws; only the sentence stays away.
    answer(payload([decile(4600, 10, null), decile(13200, 20, null)], 900));
    renderPage();
    await settle();

    // The caption, not the figure: at this net worth the projection curve labels its own
    // reference lines with the same amounts, and two matches prove nothing about which.
    expect(screen.getByText('devant 10 % des ménages')).toBeTruthy();
    expect(screen.queryByText(/vous place devant/)).toBeNull();
  });

  it('cite sa source et previent que le logement fait la difference', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect(screen.getByText(/Insee, enquête Histoire de vie et Patrimoine/)).toBeTruthy();
    expect(screen.getAllByText(/résidence principale/).length).toBeGreaterThan(0);
  });

  it('donne le repere par age, de 20 a 80 ans', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect(screen.getByText('Avant 30 ans')).toBeTruthy();
    expect(screen.getByText('70 ans et plus')).toBeTruthy();
    // Read off Insee's figure 3a, not rounded into a figure nobody can look up.
    expect(screen.getByText(/^26\s?100\s?€$/)).toBeTruthy();
    expect(screen.getByText(/^254\s?100\s?€$/)).toBeTruthy();
  });

  it('dit noir sur blanc que ce repere est brut quand le reste de la page est net', async () => {
    // The trap this sentence exists to close: Insee publishes the by-age breakdown of
    // GROSS wealth only, and the page's own figures are net. Side by side and unexplained
    // they would read as a score the reader is losing.
    answer(payload(LADDER));
    renderPage();
    await settle();

    const warning = screen.getByText(/ne se lisent pas comme les paliers/);
    expect(warning.textContent).toContain('patrimoines bruts');
    expect(warning.textContent).toContain('résidence principale comprise');
    expect(warning.textContent).toContain('dettes non déduites');
    expect(warning.textContent).toContain('sont nets');
    expect(warning.textContent).toContain('ne se comparent pas terme à terme');
  });
});

describe('Projections : le jalon que le lecteur se fixe', () => {
  it('part vide et enregistre le montant saisi comme chaine decimale', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    const field = screen.getByLabelText('Montant en euros') as HTMLInputElement;
    expect(field.value).toBe('');

    fireEvent.change(field, { target: { value: '25000' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Enregistrer'));
    });

    // A decimal string on the preferences route, never a JSON number.
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { customMilestone: '25000' });
  });

  it('refuse un montant hors d echelle sans rien enregistrer, et le dit tout haut', async () => {
    // A negative is refused by the field itself (`min={0}`), which is the browser's own
    // guard and never reaches this code. What only this code can catch is a figure past
    // the top of the scale: a typo, and one that would leave the ladder undrawable.
    answer(payload(LADDER));
    renderPage();
    await settle();

    fireEvent.change(screen.getByLabelText('Montant en euros'), {
      target: { value: '2000000000000' },
    });
    await act(async () => {
      fireEvent.click(screen.getByText('Enregistrer'));
    });

    expect(patch).not.toHaveBeenCalled();
    // A refusal a screen reader never hears is a refusal that did not happen.
    expect(screen.getByRole('alert').textContent).toContain('mille milliards');
  });

  it('reprend le montant deja enregistre sur le compte', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect((screen.getByLabelText('Montant en euros') as HTMLInputElement).value).toBe('250000');
  });

  it('montre la progression vers un jalon encore devant, jamais au-dela de son terme', async () => {
    adoptServerPreferences({ customMilestone: '16400' });
    answer(
      payload([
        ...LADDER,
        { threshold: 16400, share: null, reached: null, projected: '2034-01', custom: true },
      ]),
    );
    renderPage();
    await settle();

    expect(screen.getByText('votre jalon')).toBeTruthy();
    // 8 200 sur 16 400 : la moitie, dite en toutes lettres.
    expect(screen.getByText('Vous êtes à 50 % de votre jalon.')).toBeTruthy();
  });

  it('dit calmement qu un jalon deja franchi est derriere, au lieu d une barre au-dela de 100 %', async () => {
    adoptServerPreferences({ customMilestone: '5000' });
    answer(
      payload([
        ...LADDER,
        { threshold: 5000, share: null, reached: '2025-09', projected: null, custom: true },
      ]),
    );
    renderPage();
    await settle();

    expect(screen.getByText(/Vous avez déjà dépassé ce jalon/)).toBeTruthy();
    expect(screen.queryByText(/Vous êtes à/)).toBeNull();
  });

  it('rend le jalon au compte quand le lecteur le retire', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();

    await act(async () => {
      fireEvent.click(screen.getByText('Retirer'));
    });

    // The empty string, which is what clears the column: not an absent key, which would
    // merge as "no change" and leave the old figure standing.
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { customMilestone: '' });
  });
});
