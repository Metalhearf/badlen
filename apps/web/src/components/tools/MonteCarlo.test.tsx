import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';
import toolsFr from '../../i18n/locales/fr/tools.json';
import toolsEn from '../../i18n/locales/en/tools.json';
import { stubElementRect } from '../../test/rect';
import { amountsOnScreen } from '../../test/text';

installLocalStorage();

const { get } = await import('../../test/doubles/api');

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { MonteCarlo, toneOf } = await import('./MonteCarlo');
const { PrivacyProvider } = await import('../../lib/privacy');
const { adoptServerPreferences, clearPreferences } = await import('../../lib/preferences');

stubElementRect(640, 208);

function renderPage(financial: string, home = '0') {
  get.mockResolvedValue({
    accounts: [
      { assetClass: 'equities', valueEur: financial },
      { assetClass: 'real_estate', valueEur: home },
      { assetClass: 'other', valueEur: '-154700' },
    ],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PrivacyProvider>
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <MonteCarlo />
        </QueryClientProvider>
      </MemoryRouter>
    </PrivacyProvider>,
  );
}

/** Percentages come out with a narrow no-break space; compare on a plain one. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ');

/**
 * The headline percentage, found through the label beside it. A bare match on a
 * percentage would also catch the six in the calibration table and the ticks of the
 * ruin curve's axis.
 */
const successRate = () => {
  // The same words label the table column, so the headline is named by its tag.
  const headline = screen.getByText('Scénarios qui tiennent', { selector: 'span' }).parentElement!;
  return plain(within(headline).getByText(/^\d+\s*%$/).textContent).trim();
};

const rateSlider = () => document.querySelectorAll('input[type=range]')[0]!;

/**
 * Let the deferred results land.
 *
 * The page defers the simulation so a slider thumb stays on the finger, and it seeds
 * its capital from the query in an effect. Neither settles inside the act() that
 * `fireEvent` and `render` already wrap: a transition needs the macrotask after it, so
 * reading the figure straight away caught the 100 % of a capital still at zero.
 */
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/**
 * Waits for a text to be on screen, in a bounded run of macrotask turns.
 *
 * `findByText` carries a wall clock of its own, which is a budget nobody declared and one
 * a fast test can exhaust while its own is barely spent, so the test that fails is a
 * different test from the one that is slow. It also sleeps between tries, so its shortest
 * wait costs more than the render it is waiting for.
 *
 * The wait is counted in turns instead: the page is one turn behind the render that mounts
 * it and never more. Bounded rather than open, and asserted rather than merely exhausted,
 * so a page that never arrives fails on the missing text rather than on a clock.
 */
async function drawn(text: string) {
  for (let turn = 0; turn < 20 && screen.queryByText(text) === null; turn++) await settle();
  expect(screen.getByText(text)).toBeTruthy();
}

/**
 * Mounts the page once here, at file load, and throws it away.
 *
 * The same one-off cost the sibling fix on the privacy toggle moved out of its first
 * test, and on this page it is the largest single number in the file. The first mount
 * of a run pays React's and jsdom's warm-up and, above all, the first execution of
 * three recharts trees: on a calm machine the first test ran at 837 ms against 214 ms
 * for a later test doing the same mount, and the whole of that gap is paid here once,
 * where no test's clock is running. On a busy one the gap was 2.3 s, which is what put
 * that test at 79-88 % of its 5 s budget and over it whenever another suite shared the
 * machine.
 *
 * Nothing carries over and nothing is claimed here. Each `renderPage` builds its own
 * QueryClient, the component draws its markets from a seed rather than from module
 * state, and this mount is cleaned up before the first test runs.
 */
renderPage('220000.00');
await drawn('Le faisceau des trajectoires');
await settle();
cleanup();
get.mockReset();

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  clearPreferences();
  vi.clearAllMocks();
});

describe('MonteCarlo', () => {
  /**
   * The acceptance criterion the whole page turns on: the slider and the success rate
   * work together, and the reader can see the rate move under their finger. Three
   * percent has to be visibly safer than five, on the same drawn markets.
   */
  it('moves the success rate when the withdrawal rate is dragged', async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();

    const at4 = successRate();
    fireEvent.change(rateSlider(), { target: { value: '3' } });
    await settle();
    const at3 = successRate();
    fireEvent.change(rateSlider(), { target: { value: '5' } });
    await settle();
    const at5 = successRate();

    const value = (shown: string) => Number(shown.replace(/[^\d]/g, ''));
    expect(value(at3)).toBeGreaterThan(value(at4));
    expect(value(at4)).toBeGreaterThan(value(at5));
    // Visible, not a rounding wobble: the control has to be worth having.
    expect(value(at3) - value(at5)).toBeGreaterThan(15);
  });

  /** Reproducible: two mounts of the same net worth draw the same picture. */
  it('shows the same draw on every opening', async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();
    const first = successRate();
    cleanup();

    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();
    expect(successRate()).toBe(first);
    // And not the 100 % of a page that has not run yet.
    expect(first).not.toBe('100 %');
  });

  /** The fan starts from the reader's own money, not from a textbook million. */
  it("starts from the reader's own net worth", async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();
    const capital = document.querySelector<HTMLInputElement>('input[inputmode=decimal]');
    expect(plain(capital?.value)).toBe('220 000');
    // 4 % of it, which is what the slider says it withdraws.
    expect(plain(document.body.textContent)).toContain('8 800 € par an');
  });

  /**
   * An account with nothing in it gets a sentence and a way out. An empty pair of
   * axes would be worse than useless: it would look like a forecast of nothing.
   */
  it('offers a sentence and not an empty chart when there is nothing', async () => {
    renderPage('0.00');
    await drawn("Rien à simuler pour l'instant");
    expect(screen.queryByText('Le faisceau des trajectoires')).toBeNull();
    expect(screen.getByRole('link', { name: 'Ajouter un compte' })).toBeTruthy();
  });

  /* Audit finding: the capital was seeded with the net worth, 244 410 € of which a home
     and its loan, against 114 110 € of financial assets. */
  it('seeds the capital from financial assets and says so, home and loans left out', async () => {
    renderPage('114110.00', '285000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();
    expect((screen.getByLabelText(/Capital de départ/) as HTMLInputElement).value).toMatch(
      /^114\s?110$/,
    );
    expect(screen.getByText(/placements financiers \(114\s110\s€\)/)).toBeTruthy();
  });

  /**
   * The honesty requirements, which matter more than the charts: the assumptions and
   * the omissions are on screen, and the success rate is never sold as a promise.
   */
  it('shows its assumptions and its omissions, and refuses to promise', async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();
    const text = plain(document.body.textContent);

    expect(text).toContain('5 % par an, en médiane composée');
    expect(text).toContain('15 % par an');
    expect(text).toContain("prélevé en début d'année");
    expect(text).toContain("euros d'aujourd'hui");
    expect(text).toContain('graine fixe');
    expect(text).toContain('Non pris en compte : la fiscalité, les frais');
    expect(text).toContain('Il ne prédit pas votre avenir');
    expect(text).toContain('Badlen ne donne aucun conseil en investissement');
  });

  /**
   * The order of the two middle blocks is an editorial decision, not an accident of the
   * file: a reader who has just moved the sliders asks "and what would another rate
   * give?", which the calibration table answers at once. The two orders are the deeper
   * point about sequence and land after that practical comparison.
   */
  it('puts the calibration table before the two orderings', async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();

    const table = screen.getByText(toolsFr.monteCarlo.table.title);
    const ordering = screen.getByText(toolsFr.monteCarlo.ordering.title);
    expect(table.compareDocumentPosition(ordering) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * The five limits are an array in the locale files, which the parity sweep treats as
   * one leaf: it cannot see one language carrying four of them and the other five.
   */
  it('lists the same limits in both languages', async () => {
    const fr = toolsFr.monteCarlo.limits.list;
    const en = toolsEn.monteCarlo.limits.list;
    expect(fr).toHaveLength(5);
    expect(en).toHaveLength(fr.length);
    expect(fr.map((l) => l.title)).not.toEqual(en.map((l) => l.title));

    renderPage('220000.00');
    await drawn("Quand ne pas s'y fier");
    for (const limit of fr) expect(screen.getByText(limit.title)).toBeTruthy();
  });
});

/**
 * The only calculator reading the reader's own book: its capital is the net worth, so the
 * line under the withdrawal slider says what that rate takes out per year. It was the one
 * figure of this page the switch did not reach.
 */
describe('MonteCarlo with the switch on', () => {
  it('draws no amount anywhere on the page', async () => {
    adoptServerPreferences({ amountsHidden: true });
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();

    expect(amountsOnScreen()).toEqual([]);
  });

  it('draws the yearly withdrawal again with the switch off', async () => {
    renderPage('220000.00');
    await drawn('Le faisceau des trajectoires');
    await settle();

    expect(amountsOnScreen().length).toBeGreaterThan(0);
  });
});

describe('MonteCarlo: one figure, one colour', () => {
  it('colours a success shown as 90 % alike, whatever the fraction behind it', () => {
    expect(toneOf(0.898)).toBe(toneOf(0.9));
    expect(toneOf(0.744)).toBe('text-negative');
    expect(toneOf(0.745)).toBe('text-gold');
  });
});
