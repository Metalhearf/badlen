import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';
import { amountsOnScreen } from '../test/text';

installLocalStorage();

const { get, patch } = await import('../test/doubles/api');

beforeEach(() => {
  patch.mockResolvedValue({});
});

const { Projections } = await import('./Projections');
const { PrivacyProvider } = await import('../lib/privacy');
const { legShare } = await import('./projections/MilestoneRail');
const { projectionCurve } = await import('./projections/ForwardCurveCard');
const { adoptServerPreferences, clearPreferences } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

stubElementRect(640, 288);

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

/**
 * The requests this page makes, answered by path.
 *
 * The budget answers zero unless a test asks otherwise, and zero expenses is what hides
 * the independence card altogether: there is nothing to be independent of. A test that
 * wants that card has to say what the reader spends. The average month of `/profile` is
 * that year's twelfth unless the test says otherwise.
 */
function answer(
  body: unknown,
  budget = { income: '0', expenses: '0', available: '0' },
  monthlyExpenses = Number(budget.expenses) / 12,
  loanMonthly = 0,
) {
  get.mockImplementation((path: string) =>
    path.startsWith('/budget')
      ? Promise.resolve(budget)
      : path === '/profile'
        ? Promise.resolve({ monthlyExpenses, loanMonthly })
        : Promise.resolve(body),
  );
}

/** A year of accounts with something spent in it, so the independence card renders. */
const SPENT = { income: '48000', expenses: '30000', available: '18000' };

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The empty state offers a way out, so the page has a link in it on a book with
  // nothing to project: without a router that branch cannot render at all.
  return render(
    <PrivacyProvider>
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Projections />
        </QueryClientProvider>
      </MemoryRouter>
    </PrivacyProvider>,
  );
}

/**
 * react-query batches its notifications through `setTimeout(cb, 0)`, so the render
 * carrying the answer is a macrotask behind the promise. Ticks, not a poll: the page
 * makes two requests and the first render of a run also waits on i18next handing over the
 * analytics namespace, which is one tick more than the second render needs. Bounded, and
 * it costs no wall clock, a `waitFor` here would spend a second of a loaded box's CPU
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
 * The first decile was copied by hand into both locale files, beside a ladder that already
 * carries it. The next wave of the survey moves the thresholds, and the sentence would
 * have stayed on the old one.
 */
describe('Projections: the empty page names the first rung of its ladder', () => {
  it('reads the decile out of the answer rather than repeating it', async () => {
    answer(payload([decile(5100, 10, null), decile(14000, 20, null)], 0));
    renderPage();
    await settle();

    // Intl separates the thousands with a narrow no-break space, so the sentence is
    // compared with its spaces flattened rather than with a hand-typed one.
    const help = (screen.getByText(/au rythme que vous choisissez/).textContent ?? '').replace(
      /\s/g,
      ' ',
    );
    expect(help).toContain('5 100 €');
    expect(help).not.toContain('4 600 €');
  });
});

describe('Projections: the milestones say what they are worth', () => {
  it('puts under every rung the share of households it passes', async () => {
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

  it('says in one sentence where the reader stands, on the last rung passed', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect(screen.getByText(/vous place devant 10 % des ménages/)).toBeTruthy();
  });

  it('speaks in the present: a rung passed and lost again places nobody', async () => {
    // `reached` is a fact about the past and the server never takes it back: the month the
    // history first touched the rung. Read as it stands, a reader who has since fallen back
    // under it is told in the present that they are ahead of half the country. The tick under
    // the point still says that month; the sentence asks for the
    // chiffre d aujourd hui.
    answer(payload([decile(4600, 10, '2019-03'), decile(148100, 50, '2025-06')], 120000));
    renderPage();
    await settle();

    expect(screen.queryByText(/vous place devant la moitié des ménages/)).toBeNull();
    expect(screen.getByText(/vous place devant 10 % des ménages/)).toBeTruthy();
    // The rung stays marked as reached, with its month: that is the other half of the rule.
    expect(screen.getByText(/juin 2025/)).toBeTruthy();
  });

  it('says nothing about the position when no rung is behind the reader', async () => {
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

  it('cites its source and warns that housing makes the difference, behind the mark', async () => {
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
    expect(screen.getByRole('tooltip').textContent).toContain('part du temps déjà écoulé');

    // Beside the heading and not inside it. Inside, the mark's name joins the heading's
    // own, and a screen reader announcing the section reads four paragraphs of method as
    // the title of the card.
    expect(screen.getByRole('heading', { name: 'Jalons' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Patrimoine brut des ménages par âge' }),
    ).toBeTruthy();
  });

  it('gives the benchmark by age, from 20 to 80', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    expect(screen.getByText('Moins de 30 ans')).toBeTruthy();
    expect(screen.getByText('70 ans et plus')).toBeTruthy();
    // Read off Insee's figure 3a, not rounded into a figure nobody can look up.
    expect(screen.getByText(/^26\s?100\s?€$/)).toBeTruthy();
    expect(screen.getByText(/^254\s?100\s?€$/)).toBeTruthy();
  });

  it('says in as many words that the benchmark is gross where the rest of the page is net', async () => {
    // The trap this sentence exists to close: Insee publishes the by-age breakdown of
    // GROSS wealth only, and the page's own figures are net. Side by side and unexplained
    // they would read as a score the reader is losing.
    answer(payload(LADDER));
    renderPage();
    await settle();

    // The word that closes the trap stays on the heading, in plain sight and costing no
    // line of its own. A reader who never opens anything still cannot make the mistake.
    expect(screen.getByText('Patrimoine brut des ménages par âge')).toBeTruthy();

    const warning = screen.getByLabelText(/ne sont pas directement comparables/);
    const said = warning.getAttribute('aria-label')!;
    expect(said).toContain('patrimoines bruts');
    expect(said).toContain('résidence principale comprise');
    expect(said).toContain('dettes non déduites');
    expect(said).toContain('sont nets');
    expect(said).toContain('ne sont pas directement comparables');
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
describe('the share of the way between two milestones', () => {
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

  it("counts the share on the rail's own scale, and not in euros", () => {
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

  it('frames the central scenario with the other two, at any rate', () => {
    // The legend announces a band of two points. With the cautious rate floored at zero and
    // the optimistic one not, the band is only that wide above two points a year. Lower, it
    // valait + 2 / - 1 ; a - 3 % le prudent, ramene a 0 %, tracait une droite plate
    // ABOVE the central one falling and the optimistic one falling more slowly: the three
    // scenarios then come out in the reverse order of their names.
    for (const rate of [12, 5, 2, 1, 0, -3, -20]) {
      const curve = projectionCurve(100_000, rate, 1_000_000);
      for (const point of curve) {
        expect(point.low).toBeLessThanOrEqual(point.value);
        expect(point.value).toBeLessThanOrEqual(point.high);
      }
    }
    // And the band really is two points either side, and not one.
    const at1 = projectionCurve(100_000, 1, 1_000_000)[10]!;
    expect(at1.value).toBe(Math.round(100_000 * 1.01 ** 10));
    expect(at1.low).toBe(Math.round(100_000 * 0.99 ** 10));
    expect(at1.high).toBe(Math.round(100_000 * 1.03 ** 10));
  });

  it('does not flip the sign of a wealth from one year to the next', () => {
    // Far enough below zero the cautious factor would itself go negative and the wealth would
    // alternate positive and negative year on year. It is the factor that is floored at zero
    // and not the rate: a wiped-out portfolio stays wiped out.
    const curve = projectionCurve(100_000, -99, 1_000_000);
    expect(curve.every((p) => p.low >= 0 && p.value >= 0 && p.high >= 0)).toBe(true);
    expect(curve[1]!.low).toBe(0);
  });

  it('never leaves the band, whatever happens to the wealth', () => {
    // A rung is reached the day the history first crosses it, so a drawdown leaves a
    // reader below the rung behind them; and a leg cannot be more than covered.
    expect(legShare(1000, 1_000_000, 500)).toBe(0);
    expect(legShare(1000, 1_000_000, 5_000_000)).toBe(1);
    // Neither a rung at zero nor a pair in the wrong order paints anything absurd.
    expect(legShare(0, 1000, 250)).toBeCloseTo(0.25, 10);
    expect(legShare(1000, 1000, 1000)).toBe(0);
  });

  it('colours the part of the rule already walked, on the flat row', async () => {
    answer(payload([at(1000, '2024-02'), at(1_000_000, null)], 10_000));
    renderPage();
    await settle();

    const rules = lyingRules();
    expect(rules).toHaveLength(1);
    // Both stops on the same percentage: a hard edge the eye can read a position off.
    expect(fillOf(rules[0]!)).toEqual([33.33, 33.33]);
    expect((rules[0] as HTMLElement).style.background).toContain('to right');
    // And the same figure in words, with the rung it leads to named. The million is
    // `formatThreshold`'s compact form, which is `formatEur`'s and so the y-axis's.
    expect(screen.getByText(/33 % du chemin vers 1 M€/)).toBeTruthy();
  });

  /* Audit finding: the million rung was captioned "the big round number". */
  it('captions the million rung as 1 million euros', async () => {
    answer(payload([at(1000, '2024-02'), at(1_000_000, null)], 10_000));
    renderPage();
    await settle();
    expect(screen.getAllByText("1 million d'euros").length).toBeGreaterThan(0);
  });

  it('reads the same position near zero and near a hundred', async () => {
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
  it('fills both halves of the rule in the right order, on the upright row', async () => {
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
    expect(halves[4]!.above.className).toContain('bg-line-strong');
    third.unmount();

    answer(payload([...standing, at(1_000_000, null), at(2_000_000, null)], 100_000));
    renderPage();
    await settle();

    halves = standingHalves();
    expect(fillOf(halves[2]!.below)).toEqual([100, 100]);
    expect(fillOf(halves[3]!.above)).toEqual([33.33, 33.33]);
  });

  it('paints nothing before the first milestone, and says the share in words', async () => {
    // Below the first rung there is no leg: no rule joins two dots there, and zero is not
    // a rung the ladder has. The figure is still given, read off the rung itself.
    answer(payload([at(1000, null), at(1_000_000, null)], 250));
    renderPage();
    await settle();

    expect(lyingRules().every((r) => r.style.background === '')).toBe(true);
    expect(screen.getByText(/25 % du chemin vers 1 000 €/)).toBeTruthy();
  });

  it('paints and promises nothing past the last milestone', async () => {
    answer(payload([at(1000, '2020-01'), at(1_000_000, '2024-02')], 1_500_000));
    renderPage();
    await settle();

    expect(lyingRules().every((r) => r.style.background === '')).toBe(true);
    expect(screen.queryByText(/du chemin vers/)).toBeNull();
    expect(screen.getByText(/Tous les jalons de l'échelle sont derrière vous/)).toBeTruthy();
  });
});

describe('Projections: the milestone the reader sets themselves', () => {
  /**
   * The panel is asked for, so every test of it starts with the gesture that opens it:
   * a named button beside the growth field.
   */
  async function openOwn() {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /jalon/i }));
    });
  }

  it('takes up no room while the reader has not asked for it', async () => {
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

  it('carries the milestone already set on the button, so it is found without hunting', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();

    // The locale's own narrow spaces, whichever `Intl` chose, rather than one hard-coded.
    expect(screen.getByRole('button', { name: /^Votre jalon\u202f: 250\s?000\s?€$/ })).toBeTruthy();
  });

  it('accepts an amount that is not a round thousand, written the French way', async () => {
    // The field carried `step={1000}`, and a real browser refused to submit 323 800 with
    // nothing on screen to say why. It is a text box now, read like every other amount.
    answer(payload(LADDER));
    renderPage();
    await settle();
    await openOwn();

    const field = screen.getByLabelText('Montant en euros');
    expect(field.getAttribute('step')).toBeNull();
    fireEvent.change(field, { target: { value: '323\u202f800,50 €' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Enregistrer'));
    });
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { customMilestone: '323800.50' });
  });

  it('starts empty and saves the typed amount as a decimal string', async () => {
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

  it('refuses an off-scale amount without saving anything, and says so out loud', async () => {
    // A figure past the top of the scale: a typo, and one that would leave the ladder
    // undrawable.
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

  it('takes the amount already stored on the account back', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER));
    renderPage();
    await settle();
    await openOwn();

    expect((screen.getByLabelText('Montant en euros') as HTMLInputElement).value).toBe('250000');
  });

  it('shows the progress towards a milestone still ahead, never past its end', async () => {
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
    // Half of the figure, said in words.
    expect(screen.getByText('Vous êtes à 50 % de votre jalon.')).toBeTruthy();
  });

  it('never says 100 % of a milestone still ahead', async () => {
    adoptServerPreferences({ customMilestone: '8230' });
    answer(
      payload([
        ...LADDER,
        { threshold: 8230, share: null, reached: null, projected: '2027-01', custom: true },
      ]),
    );
    renderPage();
    await settle();
    await openOwn();

    // 8 200 of 8 230 is 99.6 %: rounded to the whole, it would claim the milestone.
    expect(screen.getByText('Vous êtes à 99 % de votre jalon.')).toBeTruthy();
  });

  it('says calmly that a milestone already passed is behind, rather than filling past 100 %', async () => {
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

  it('gives the milestone back to the account when the reader removes it', async () => {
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

/**
 * Where the growth rate is set, and where the cards sit.
 *
 * The rate is read by the curve, the ladder's dates and the independence card, so it is a
 * page setting: it sits in the page header, in no card, and says it reaches all of them.
 */
describe('Projections: the growth rate is a page setting', () => {
  /** The card a node belongs to, named by the heading that card carries. */
  const cardOf = (node: Element) =>
    (node.closest('.rounded-card')?.querySelector('h2')?.textContent ?? '').trim();

  it('puts the field beside the page title and in no card', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    const field = screen.getByRole('textbox', { name: /Croissance/ });
    expect(cardOf(field)).toBe('');
    const header = screen.getByRole('heading', { level: 1 }).closest('div')!.parentElement!;
    expect(header.contains(field)).toBe(true);
    expect(header.contains(screen.getByText(/^S'applique à toute la page/))).toBe(true);
  });

  it('leaves the reader their own rung in the ladder, alone in its header', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    const trigger = screen.getByRole('button', { name: 'Ajouter votre jalon' });
    expect(cardOf(trigger)).toBe('Jalons');
    // The header held two controls and now holds one; the button kept its own row.
    const header = trigger.parentElement!;
    expect(header.querySelector('input')).toBeNull();
    expect(header.querySelectorAll('button')).toHaveLength(1);
  });

  it('redraws the curve from the field, at the rate the reader typed', async () => {
    answer(payload(LADDER));
    renderPage();
    await settle();

    const field = screen.getByRole('textbox', { name: /Croissance/ });
    await act(async () => {
      fireEvent.change(field, { target: { value: '9' } });
    });
    await settle();

    // The curve's legend carries the rate it was set to, and the request that dates the
    // rungs went out at the same figure.
    expect(screen.getByText(/^Central \(9/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/analytics?rate=9');
  });
});

/**
 * The independence card reads a book most readers do not keep, so it is last. The two
 * things it has to say for itself are checked here: the sentence under the heading states
 * the question the figures answer rather than the movement that made the question famous,
 * and the way further names the place it opens.
 */
describe('Projections: the independence card, relegated and named', () => {
  it('comes after the curve and the ladder', async () => {
    answer(payload(LADDER), SPENT);
    renderPage();
    await settle();

    expect([...document.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Projection du patrimoine',
      'Jalons',
      'Indépendance financière',
    ]);
  });

  it('frames the card by the question, not by the movement it came from', async () => {
    answer(payload(LADDER), SPENT);
    renderPage();
    await settle();

    // The sentence has to hold both readers: the one who would stop working, and the one
    // topping up a pension. So it opens on living off an estate, widens to either use of
    // it, and only then names the acronym - a word the card uses, not the movement it
    // belongs to.
    const framing = screen.getByText(/en complément d'un revenu ou à sa place/);
    expect(framing.textContent?.startsWith('Vivre de son patrimoine')).toBe(true);
    expect(framing.textContent).toContain('FIRE');
  });

  it('sizes the target on the average month, not on a year three months long', async () => {
    // Three months of history: 7 500 € spent in the window, 2 500 € a month.
    answer(payload(LADDER), { income: '12000', expenses: '7500', available: '4500' }, 2500);
    renderPage();
    await settle();

    expect(screen.getByText(/^750\s000\s€$/)).toBeTruthy();
    expect(screen.queryByText(/^187\s500\s€$/)).toBeNull();
  });

  /* Audit finding: 1 065 € a month of loan instalments, ending in 2040, were capitalised
     as lifelong spending: 816 700 € of target against about 497 000 €. */
  it('leaves the loan instalments out of the spending the target is sized on', async () => {
    answer(payload(LADDER), { income: '12000', expenses: '7500', available: '4500' }, 2500, 1000);
    renderPage();
    await settle();

    // 1 500 € a month of the 2 500 € is spending: 18 000 / 4 % = 450 000 €.
    expect(screen.getByText(/^450\s000\s€$/)).toBeTruthy();
    expect(screen.getByText(/hors 1\s000\s€ de remboursements de prêts/)).toBeTruthy();
  });

  it('offers the Monte Carlo simulator, by the reference the Learn area holds', async () => {
    answer(payload(LADDER), SPENT);
    renderPage();
    await settle();

    const link = screen.getByRole('link', {
      name: "Ouvrir le simulateur\u202f: Votre patrimoine à l'épreuve des marchés",
    });
    expect(link.getAttribute('href')).toBe('/outils/monte-carlo');
  });
});

/**
 * The ladder dated the million at "avr. 2149" for a reader holding one current account.
 *
 * Arithmetically true at a constant rate, and a forecast nobody can read: the curve right
 * above the rungs stops forty years out, so the page was dating something it does not
 * draw. Past that horizon the rung says the distance instead, which is the only part of
 * the statement that survives.
 */
describe('Projections: a rung nothing reaches in a lifetime', () => {
  const FAR: Rung[] = [
    decile(4600, 10, '2026-10'),
    { threshold: 13200, share: 20, reached: null, projected: '2031-01', custom: false },
    { threshold: 1000000, share: null, reached: null, projected: '2149-04', custom: false },
  ];

  it('says how far out it is rather than dating it', async () => {
    answer(payload(FAR, 2540));
    renderPage();
    await settle();

    expect(screen.queryByText('avr. 2149')).toBeNull();
    expect(screen.getAllByText('au-delà de 40 ans').length).toBeGreaterThan(0);
  });

  it('keeps the date of a rung the curve of this page reaches', async () => {
    answer(payload(FAR, 2540));
    renderPage();
    await settle();

    expect(screen.getAllByText('janv. 2031').length).toBeGreaterThan(0);
  });
});

/**
 * This page writes its euros through `formatThreshold` rather than through a tile, and it
 * writes them in five places: the rungs of the ladder standing up and lying down, the
 * dashed lines over the curve, the sentence that says how far the next rung is, the button
 * carrying the reader's own rung, and the by-age column beside them. The switch reached
 * none of the five.
 */
describe('Projections with the switch on', () => {
  it('draws no amount anywhere on the page', async () => {
    adoptServerPreferences({ amountsHidden: true, customMilestone: '250000' });
    answer(payload(LADDER), SPENT);
    renderPage();
    await settle();

    expect(amountsOnScreen()).toEqual([]);
    // The ladder keeps what gives it its meaning: where the reader stands on it.
    expect(screen.getAllByText(/devant 10 % des ménages/).length).toBeGreaterThan(0);
  });

  it('draws the rungs again with the switch off', async () => {
    adoptServerPreferences({ customMilestone: '250000' });
    answer(payload(LADDER), SPENT);
    renderPage();
    await settle();

    expect(amountsOnScreen().length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^4\s?600\s?€$/).length).toBeGreaterThan(0);
  });
});

describe("the projection's marker reading", () => {
  it('states the rate as the legend does, to the hundredth', async () => {
    const ahead = `${new Date().getUTCFullYear() + 3}-06-01`;
    const marker = {
      key: 'event:1',
      type: 'move',
      category: 'housing',
      date: ahead,
      precision: 'day',
      approximate: false,
      end: null,
      endPrecision: null,
      ongoing: false,
      name: 'Move',
      note: null,
      age: null,
      source: 'stated',
      accountId: null,
      onCharts: true,
      hidden: false,
    };
    get.mockImplementation((path: string) =>
      path === '/timeline'
        ? Promise.resolve({ items: [marker] })
        : path.startsWith('/budget')
          ? Promise.resolve({ income: '0', expenses: '0', available: '0' })
          : path === '/profile'
            ? Promise.resolve({ monthlyExpenses: 0, loanMonthly: 0 })
            : Promise.resolve({ ...payload(LADDER), rate: 5.5 }),
    );
    renderPage();
    await settle(6);
    const mark = document.querySelector('div.absolute.top-0\\.5');
    if (!mark) throw new Error('no marker drawn');
    fireEvent.pointerEnter(mark.firstElementChild!);
    expect(document.body.textContent).toMatch(/Scénario central \(5,5\s%\/an\)/);
  });
});
