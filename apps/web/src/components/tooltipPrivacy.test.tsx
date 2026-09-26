import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';

/**
 * What the reader sees on a hover with the privacy switch on.
 *
 * The switch exists so the holder can show their screen without showing their money.
 * A bubble that reveals an amount on hover empties it of its meaning at the one moment
 * it is wanted -- someone reading over their shoulder, a shared screen -- and that is
 * what « Frais payés par an » did: its formatter wrote `formatEur` plainly while the
 * eleven other charts wrapped theirs. One rule, applied in one place out of ten.
 *
 * So the cases below assert what is on screen, and never that a formatter was called:
 * a bubble is opened by a real hover on a real chart, and the whole page is then read
 * back for anything shaped like an amount. A test on the formatter would have been
 * green on the fees chart the day the audit read 4 242,00 € out of it.
 */

installLocalStorage();

const { get } = await import('../test/doubles/api');

const { Fees } = await import('../pages/Fees');
const { TooltipCard } = await import('./analytics/chartKit');
const { DonutTooltip } = await import('./DonutTooltip');
const { SankeyTooltip } = await import('./SankeyTooltip');
const { PrivacyProvider } = await import('../lib/privacy');
const { adoptServerPreferences, clearPreferences } = await import('../lib/preferences');
const { formatEur, maskedEur } = await import('../lib/format');
const i18n = (await import('../i18n')).default;

stubElementRect(640, 224);

/** Figures a reader would never mistake for a year, a count or a percentage. */
const FEES_2025 = 4242;
const FEES_TOTAL = 8713;

function feesPayload() {
  return {
    totalPaid: FEES_TOTAL,
    holdingsFees: FEES_TOTAL - 13,
    transactionFees: 13,
    investedValue: 731900,
    pctOfInvested: 1.19,
    avgTer: 0.31,
    projected: { years: 20, amount: 53600, ter: 0.31, terAmount: 53600, platformAmount: 0 },
    byAccount: [{ accountId: 'a', name: 'PEA', category: 'investissement', fees: 5471 }],
    byYear: [{ year: 2025, fees: FEES_2025 }],
    funds: [],
    platform: {
      accounts: [],
      undeclared: 0,
      openAccounts: 0,
      annual: null,
      perOperationToDate: null,
      operations: 0,
    },
  };
}

function hidden(children: React.ReactNode) {
  adoptServerPreferences({ amountsHidden: true });
  return render(<PrivacyProvider>{children}</PrivacyProvider>);
}

/** The fees page, with the switch in the state a case is about. */
async function renderFees(amountsHidden: boolean) {
  get.mockResolvedValue(feesPayload());
  adoptServerPreferences({ amountsHidden });
  const { container } = render(
    <PrivacyProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <Fees />
        </MemoryRouter>
      </QueryClientProvider>
    </PrivacyProvider>,
  );
  await settle();
  return container;
}

/**
 * Opens a chart's bubble the way a reader does, and answers what it says.
 *
 * The pointer is moved rather than placed once: recharts answers a move by comparing
 * it to the last position it was told about, and that position outlives the chart that
 * saw it, so the second chart of a file is handed a move it considers already answered
 * and draws an empty bubble.
 *
 * What each step then waits for is the frame, never a number of ticks. recharts hands
 * a pointer move to a `requestAnimationFrame` and cancels that frame as soon as the
 * next move arrives, so a step that only yields a macrotask reads a bubble the chart
 * has not been asked to fill yet: it is a bet on a frame boundary falling inside the
 * step, won on an idle machine and lost on a loaded one, and that is what made the
 * case below red on the GitHub runners and green here.
 */
async function hover(container: HTMLElement): Promise<HTMLElement> {
  const wrapper = container.querySelector('.recharts-wrapper');
  expect(wrapper, 'the chart is drawn').toBeTruthy();
  let bubble: Element | null = null;
  for (let step = 0; step < 8 && !bubble?.textContent; step += 1) {
    await act(async () => {
      fireEvent.mouseOver(wrapper!, { clientX: 300 + step * 4, clientY: 100 });
      fireEvent.mouseMove(wrapper!, { clientX: 300 + step * 4, clientY: 100 });
    });
    bubble = await drawn(container);
  }
  expect(bubble?.textContent, 'the hover bubble is open and says something').toBeTruthy();
  return bubble as HTMLElement;
}

/** Answers on the frame that fills the bubble, and gives up after a few empty ones. */
async function drawn(container: HTMLElement): Promise<Element | null> {
  let bubble = container.querySelector('.recharts-tooltip-wrapper');
  for (let frame = 0; frame < 4 && !bubble?.textContent; frame += 1) {
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    });
    bubble = container.querySelector('.recharts-tooltip-wrapper');
  }
  return bubble;
}

/** react-query hands its answer over a macrotask later; ticks rather than a poll. */
async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Anything shaped like an amount `formatEur` could have written, mask excluded. */
function amountsOnScreen(): string[] {
  const text = (document.body.textContent ?? '').replaceAll(maskedEur(), '');
  return text.match(/\d[\d\u00a0\u202f\s.,]*\s?€/g) ?? [];
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  clearPreferences();
  vi.clearAllMocks();
});

describe('the fees chart, hovered with the switch on', () => {
  it('opens its bubble and shows no amount anywhere on the page', async () => {
    const bubble = await hover(await renderFees(true));

    // It is this chart's bubble: its title is the hovered year and its row is named
    // after the same word the table beside it puts over its own column.
    expect(bubble.textContent).toContain('2025');
    expect(bubble.textContent).toContain('Frais');
    expect(bubble.textContent).toContain(maskedEur());

    // What the reader would have read over their shoulder: the hovered bar's own
    // figure, and the axis ticks the bar was measured against.
    expect(amountsOnScreen()).toEqual([]);
    expect(document.body.textContent).not.toContain(String(FEES_2025));
    expect(document.body.textContent).not.toContain(String(FEES_TOTAL));
    // The scale the bar was measured against goes too -- its tick is drawn empty, so
    // the only word left in the drawing is the year on the other axis. A bare `<YAxis>`
    // here printed 6 000 while every figure around it was masked.
    expect(
      [...document.querySelectorAll('svg text')].map((n) => n.textContent).filter(Boolean),
    ).toEqual(['2025']);
  });

  it('shows the same figure again with the switch off', async () => {
    // Without this the case above would pass on a page that draws no figure at all.
    const bubble = await hover(await renderFees(false));
    expect(bubble.textContent).toContain(formatEur(FEES_2025));
  });
});

describe('TooltipCard, the one place that decides', () => {
  it('masks an amount drawn anywhere inside it', () => {
    hidden(
      <TooltipCard>
        <p>
          <span>Frais</span> <span>{formatEur(FEES_2025)}</span>
        </p>
      </TooltipCard>,
    );
    expect(screen.getByText('Frais')).toBeTruthy();
    expect(amountsOnScreen()).toEqual([]);
  });

  it('masks an amount named inside a sentence, and keeps the sentence', () => {
    hidden(
      <TooltipCard>{`Vous avez payé ${formatEur(FEES_2025)} cette année (1,19 %)`}</TooltipCard>,
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('Vous avez payé');
    expect(text).toContain('1,19 %');
    expect(amountsOnScreen()).toEqual([]);
  });

  it('leaves a percentage and a year alone', () => {
    hidden(
      <TooltipCard>
        <p>2025</p>
        <p>1,19 %</p>
      </TooltipCard>,
    );
    expect(screen.getByText('2025')).toBeTruthy();
    expect(screen.getByText('1,19 %')).toBeTruthy();
  });

  it('keeps the figures of a standalone calculator on screen', () => {
    // `typedInPage` is the whole exception, and it has to keep working: these bubbles
    // plot what the reader has just typed into the field beside the chart, so masking
    // them hides nothing and costs the reader the tool.
    hidden(<TooltipCard typedInPage>{formatEur(FEES_2025)}</TooltipCard>);
    expect(document.body.textContent).toContain(formatEur(FEES_2025));
  });
});

describe('the bubbles drawn slice by slice', () => {
  it('masks a hovered share of a ring, and keeps its share', () => {
    hidden(
      <DonutTooltip
        active
        payload={[{ payload: { label: 'PEA', value: FEES_TOTAL, pct: 42.5 } }]}
      />,
    );
    expect(screen.getByText('PEA')).toBeTruthy();
    expect(document.body.textContent).toContain('42,5 %');
    expect(amountsOnScreen()).toEqual([]);
  });

  it('masks a hovered flow of the budget, and keeps both its ends', () => {
    hidden(
      <SankeyTooltip
        active
        payload={[
          {
            payload: { value: FEES_TOTAL, source: { name: 'Salaire' }, target: { name: 'Loyer' } },
          },
        ]}
      />,
    );
    expect(document.body.textContent).toContain('Salaire → Loyer');
    expect(amountsOnScreen()).toEqual([]);
  });

  it('keeps the flows the reader typed into the budget simulator', () => {
    hidden(
      <SankeyTooltip
        typedInPage
        active
        payload={[
          {
            payload: { value: FEES_TOTAL, source: { name: 'Salaire' }, target: { name: 'Loyer' } },
          },
        ]}
      />,
    );
    expect(document.body.textContent).toContain(formatEur(FEES_TOTAL));
  });
});
