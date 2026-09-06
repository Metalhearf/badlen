import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn().mockResolvedValue({});

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch, del: vi.fn() },
}));

const { Projections, legShare, projectionCurve } = await import('./Projections');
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
 * The ladder as the server hands it over, with a net worth of 8 200 euros behind it: a
 * reader whose whole scale would otherwise start at a figure four times out of reach.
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
  // The empty state offers a way out, so the page has a link in it on a book with
  // nothing to project: without a router that branch cannot render at all.
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Projections />
      </QueryClientProvider>
    </MemoryRouter>,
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

/**
 * Le premier decile Insee etait recopie a la main dans les deux fichiers de langue, a
 * cote d une echelle qui le porte deja. La prochaine vague de l enquete deplacera les dix
 * seuils ; la phrase, elle, serait restee sur l ancien.
 */
describe('Projections : la page vide nomme le premier barreau de son echelle', () => {
  it('lit le decile dans la reponse au lieu de le repeter', async () => {
    answer(payload([decile(5100, 10, null), decile(14000, 20, null)], 0));
    renderPage();
    await settle();

    // Intl separates the thousands with a narrow no-break space, so the sentence is
    // compared with its spaces flattened rather than with a hand-typed one.
    const help = (screen.getByText(/date au passage les jalons/).textContent ?? '').replace(
      /\s/g,
      ' ',
    );
    expect(help).toContain('5 100 €');
    expect(help).not.toContain('4 600 €');
  });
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

  it('parle au present : un palier franchi puis reperdu ne place plus le lecteur', async () => {
    // `reached` est un fait sur le passe et le serveur ne le retire jamais : le mois ou
    // l historique a touche le palier pour la premiere fois. Lu tel quel, un lecteur
    // redescendu sous 148 100 s entendait dire, au present, qu il devance la moitie du
    // pays. La coche sous le point dit toujours juin 2025 ; la phrase, elle, demande le
    // chiffre d aujourd hui.
    answer(payload([decile(4600, 10, '2019-03'), decile(148100, 50, '2025-06')], 120000));
    renderPage();
    await settle();

    expect(screen.queryByText(/vous place devant la moitié des ménages/)).toBeNull();
    expect(screen.getByText(/vous place devant 10 % des ménages/)).toBeTruthy();
    // Le palier reste marque atteint, avec son mois : c est l autre moitie de la regle.
    expect(screen.getByText(/juin 2025/)).toBeTruthy();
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

  it('cite sa source et previent que le logement fait la difference, derriere la marque', async () => {
    // Three paragraphs of method left the foot of the card for the information mark beside
    // its heading. Behind a gesture, but not lost: the mark is a control, so what it holds
    // has to be its name as well as its card.
    answer(payload(LADDER));
    renderPage();
    await settle();

    const mark = screen.getByLabelText(/Insee, enquête Histoire de vie et Patrimoine/);
    expect(mark.getAttribute('tabindex')).toBe('0');
    expect(mark.getAttribute('aria-label')).toContain('résidence principale');
    expect(mark.getAttribute('aria-label')).toContain('croissance annuelle constante');

    // And it opens on the focus a keyboard gives it, not on a pointer only.
    await act(async () => {
      fireEvent.focus(mark);
    });
    expect(screen.getByRole('tooltip').textContent).toContain('part du temps déjà passé');

    // Beside the heading and not inside it. Inside, the mark's name joins the heading's
    // own, and a screen reader announcing the section reads four paragraphs of method as
    // the title of the card.
    expect(screen.getByRole('heading', { name: 'Jalons' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Patrimoine brut des ménages par âge' }),
    ).toBeTruthy();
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

    // The word that closes the trap stays on the heading, in plain sight and costing no
    // line of its own. A reader who never opens anything still cannot make the mistake.
    expect(screen.getByText('Patrimoine brut des ménages par âge')).toBeTruthy();

    const warning = screen.getByLabelText(/ne se lisent pas comme les paliers/);
    const said = warning.getAttribute('aria-label')!;
    expect(said).toContain('patrimoines bruts');
    expect(said).toContain('résidence principale comprise');
    expect(said).toContain('dettes non déduites');
    expect(said).toContain('sont nets');
    expect(said).toContain('ne se comparent pas terme à terme');
    // The source of the figures went behind the same mark rather than into a second one.
    expect(said).toContain('Patrimoine brut médian selon l');
  });
});

/**
 * The rail between two rungs, and the share of it the reader has covered.
 *
 * A ladder of powers of ten is what makes these figures readable by hand: from 1 000 to
 * 1 000 000 is three decades, so 10 000 is exactly one of them and 100 000 exactly two.
 * Read in euros the same two positions would be 0,9 % and 9,9 %, which is the reading this
 * rail does not use and the numbers below say so.
 */
describe('La part du chemin entre deux jalons', () => {
  /** The percentages a piece of rail is painted with, in the order they are written. */
  function fillOf(el: Element): number[] {
    const bg = (el as HTMLElement).style.background;
    return [...bg.matchAll(/([\d.]+)%/g)].map((m) => Number(m[1]));
  }
  /** Every piece of rail lying down, in reading order. */
  function lyingRules(): HTMLElement[] {
    const row = document.querySelector('.min-w-max')!;
    return [...row.children].filter((c) => c.classList.contains('h-0.5')) as HTMLElement[];
  }
  /** The two half-rules standing up, above and below each dot. */
  function standingHalves(): { above: HTMLElement; below: HTMLElement }[] {
    return [...document.querySelectorAll('ol li > div:first-child')].map((column) => {
      const halves = column.querySelectorAll<HTMLElement>('div');
      return { above: halves[0]!, below: halves[1]! };
    });
  }

  const at = (threshold: number, reached: string | null): Rung => ({
    threshold,
    share: null,
    reached,
    projected: reached ? null : '2039-11',
    custom: false,
  });

  it('compte la part sur l echelle du rail, et non en euros', () => {
    // One decade of three, then two of three. In euros the same reader would be at 0,9 %
    // and 9,9 % of a leg the rail draws as one slot: the colour would say "barely started"
    // to someone two thirds of the way there in every sense the rest of the card uses.
    expect(legShare(1000, 1_000_000, 10_000) * 100).toBeCloseTo(33.333, 3);
    expect(legShare(1000, 1_000_000, 100_000) * 100).toBeCloseTo(66.667, 3);

    // The share of the leg is the share of the *time* the projection itself counts, at any
    // constant rate: the rate cancels, which is why moving the growth field never moves
    // the colour. Held here against the server's own formula.
    for (const rate of [3, 7, 21]) {
      const g = Math.log(1 + rate / 100);
      const whole = Math.log(1_000_000 / 1000) / g;
      const done = Math.log(10_000 / 1000) / g;
      expect(legShare(1000, 1_000_000, 10_000)).toBeCloseTo(done / whole, 10);
    }
  });

  it('encadre le central par les deux scenarios, a n importe quel taux', () => {
    // La legende annonce « ± 2 % ». Le taux prudent etait plafonne a zero et l optimiste
    // ne l etait pas, donc la bande ne valait ± 2 qu au-dessus de 2 %/an. A 1 % elle
    // valait + 2 / - 1 ; a - 3 % le prudent, ramene a 0 %, tracait une droite plate
    // AU-DESSUS du central qui descend et de l optimiste qui descend moins vite : les
    // trois scenarios sortaient dans l ordre inverse de leurs noms.
    for (const rate of [12, 5, 2, 1, 0, -3, -20]) {
      const curve = projectionCurve(100_000, rate, 1_000_000);
      for (const point of curve) {
        expect(point.low).toBeLessThanOrEqual(point.value);
        expect(point.value).toBeLessThanOrEqual(point.high);
      }
    }
    // Et la bande est bien de deux points de part et d autre, pas d un seul.
    const at1 = projectionCurve(100_000, 1, 1_000_000)[10]!;
    expect(at1.value).toBe(Math.round(100_000 * 1.01 ** 10));
    expect(at1.low).toBe(Math.round(100_000 * 0.99 ** 10));
    expect(at1.high).toBe(Math.round(100_000 * 1.03 ** 10));
  });

  it('ne fait pas changer de signe un patrimoine chaque annee', () => {
    // En dessous de - 98 %/an le facteur prudent passerait sous zero et le patrimoine
    // alternerait positif et negatif d une annee sur l autre. C est le facteur qui est
    // tenu a zero, pas le taux : un portefeuille efface reste efface.
    const curve = projectionCurve(100_000, -99, 1_000_000);
    expect(curve.every((p) => p.low >= 0 && p.value >= 0 && p.high >= 0)).toBe(true);
    expect(curve[1]!.low).toBe(0);
  });

  it('ne sort jamais de la portion, quoi qu il arrive au patrimoine', () => {
    // A rung is reached the day the history first crosses it, so a drawdown leaves a
    // reader below the rung behind them; and a leg cannot be more than covered.
    expect(legShare(1000, 1_000_000, 500)).toBe(0);
    expect(legShare(1000, 1_000_000, 5_000_000)).toBe(1);
    // Neither a rung at zero nor a pair in the wrong order paints anything absurd.
    expect(legShare(0, 1000, 250)).toBeCloseTo(0.25, 10);
    expect(legShare(1000, 1000, 1000)).toBe(0);
  });

  it('colorise la portion parcourue de la regle, rangee couchee', async () => {
    answer(payload([at(1000, '2024-02'), at(1_000_000, null)], 10_000));
    renderPage();
    await settle();

    const rules = lyingRules();
    expect(rules).toHaveLength(1);
    // Both stops on the same percentage: a hard edge the eye can read a position off.
    expect(fillOf(rules[0]!)).toEqual([33.33, 33.33]);
    expect((rules[0] as HTMLElement).style.background).toContain('to right');
    // And the same figure in words, with the rung it leads to named.
    expect(screen.getByText(/33 % du chemin vers 1 M€/)).toBeTruthy();
  });

  it('lit la meme position pres de zero et pres de cent', async () => {
    answer(payload([at(1000, '2024-02'), at(1_000_000, null)], 1200));
    const first = renderPage();
    await settle();
    expect(fillOf(lyingRules()[0]!)[0]).toBeCloseTo(2.64, 2);
    first.unmount();

    answer(payload([at(1000, '2024-02'), at(1_000_000, null)], 900_000));
    renderPage();
    await settle();
    expect(fillOf(lyingRules()[0]!)[0]).toBeCloseTo(98.47, 2);
    expect(screen.getByText(/98 % du chemin/)).toBeTruthy();
  });

  /**
   * Standing up, one leg is cut in two by the dot it runs into: the rule under the rung
   * behind the reader, then the rule over the rung ahead. So a third of a leg fills two
   * thirds of the first half and none of the second, and two thirds of a leg fills the
   * first half whole and a third of the second.
   */
  it('remplit les deux moities de la regle dans le bon ordre, rangee debout', async () => {
    // Five rungs ask for 656 px and the card measures 640: the strip stands up.
    const standing = [at(500, '2020-01'), at(700, '2021-01'), at(1000, '2022-01')];
    answer(payload([...standing, at(1_000_000, null), at(2_000_000, null)], 10_000));
    const third = renderPage();
    await settle();

    expect(screen.getByRole('list', { name: 'Jalons' })).toBeTruthy();
    let halves = standingHalves();
    expect(fillOf(halves[2]!.below)).toEqual([66.67, 66.67]);
    expect(halves[2]!.below.style.background).toContain('to bottom');
    expect(fillOf(halves[3]!.above)).toEqual([0, 0]);
    // The legs already behind keep the house green, and the ones ahead the plain line.
    expect(halves[1]!.below.className).toContain('bg-positive/50');
    expect(halves[4]!.above.className).toContain('bg-line');
    third.unmount();

    answer(payload([...standing, at(1_000_000, null), at(2_000_000, null)], 100_000));
    renderPage();
    await settle();

    halves = standingHalves();
    expect(fillOf(halves[2]!.below)).toEqual([100, 100]);
    expect(fillOf(halves[3]!.above)).toEqual([33.33, 33.33]);
  });

  it('ne peint rien avant le premier jalon, et dit la part en toutes lettres', async () => {
    // Below the first rung there is no leg: no rule joins two dots there, and zero is not
    // a rung the ladder has. The figure is still given, read off the rung itself.
    answer(payload([at(1000, null), at(1_000_000, null)], 250));
    renderPage();
    await settle();

    expect(lyingRules().every((r) => r.style.background === '')).toBe(true);
    expect(screen.getByText(/25 % du chemin vers 1 000 €/)).toBeTruthy();
  });

  it('ne peint ni ne promet rien au-dela du dernier jalon', async () => {
    answer(payload([at(1000, '2020-01'), at(1_000_000, '2024-02')], 1_500_000));
    renderPage();
    await settle();

    expect(lyingRules().every((r) => r.style.background === '')).toBe(true);
    expect(screen.queryByText(/du chemin vers/)).toBeNull();
    expect(screen.getByText(/Tous les jalons de l'échelle sont derrière vous/)).toBeTruthy();
  });
});

describe('Projections : le jalon que le lecteur se fixe', () => {
  /**
   * The panel is asked for, so every test of it starts with the gesture that opens it:
   * a named button beside the growth field.
   */
  async function openOwn() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /jalon/i }));
    });
  }

  it('ne prend aucune place tant que le lecteur ne le demande pas', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    // No field, no help sentence, no heading: a button, and what it will open.
    expect(screen.queryByLabelText('Montant en euros')).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Ajouter votre jalon' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await openOwn();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const panel = screen.getByLabelText('Montant en euros').closest('form')!;
    // The button says which panel it opened, and the panel answers to that name.
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.id).not.toBe('');
    // Opened, it is already where the reader was going.
    expect(document.activeElement).toBe(screen.getByLabelText('Montant en euros'));
  });

  it('porte le jalon deja fixe sur le bouton, pour le retrouver sans le chercher', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();

    // The locale's own narrow spaces, whichever `Intl` chose, rather than one hard-coded.
    expect(screen.getByRole('button', { name: /^Votre jalon : 250\s?000\s?€$/ })).toBeTruthy();
  });

  it('accepte un montant qui n est pas un millier rond', async () => {
    // The field carried `step={1000}`, and its spinner is hidden, so the step bought no
    // arrows: what it bought was the browser refusing to submit any figure that was not a
    // round thousand, with no request, no refusal and nothing on screen to say why.
    // Measured in a browser on 323 800. jsdom does not enforce the step, so what is held
    // here is the attribute that made a real browser silent.
    answer(payload(LADDER));
    renderPage();
    await settle();
    await openOwn();

    expect(screen.getByLabelText('Montant en euros').getAttribute('step')).toBe('any');
  });

  it('part vide et enregistre le montant saisi comme chaine decimale', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();
    await openOwn();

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
    await openOwn();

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
    await openOwn();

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
    await openOwn();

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
    await openOwn();

    expect(screen.getByText(/Vous avez déjà dépassé ce jalon/)).toBeTruthy();
    expect(screen.queryByText(/de votre jalon/)).toBeNull();
  });

  it('rend le jalon au compte quand le lecteur le retire', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();
    await openOwn();

    await act(async () => {
      fireEvent.click(screen.getByText('Retirer'));
    });

    // The empty string, which is what clears the column: not an absent key, which would
    // merge as "no change" and leave the old figure standing.
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { customMilestone: '' });
  });
});
