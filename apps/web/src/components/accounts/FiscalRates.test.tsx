import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { get, patch } = await import('../../test/doubles/api');

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const { FiscalEstimate } = await import('./FiscalEstimate');
const i18n = (await import('../../i18n')).default;

/**
 * The rates the tax estimate applies, and the way to say they are not the reader's.
 *
 * What the card has to hold: it shows the shipped rates while nobody has stated anything
 * and says so, it writes nothing on an account whose value is a stated balance, a
 * correction goes out as a percentage on the three columns, and a return to the shipped
 * rates clears them rather than zeroing them, zero being a real answer.
 *
 * The account in these cases carries a line in gain, and so a real estimate: a settings
 * card checked with nothing to settle would prove little.
 *
 * THE RULE OF THIS FILE, AND OF THE ESTIMATE CARD'S BESIDE IT:
 *
 * where a test covers a sentence shown conditionally, it has to render the state in which
 * that sentence would be FALSE if it were served. Checking that it appears where it is
 * true proves nothing: the condition is what is being tested, not the sentence.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

/** A line of the account, as GET /positions answers it, and in gain. */
const LINE = {
  id: 'h1',
  name: 'Mappemonde Actions',
  ticker: 'CW8',
  isin: 'ZZTESTETF018',
  kind: 'etf',
  accountId: 'acc-1',
  accountName: 'Assurance-vie Sérénix',
  accountType: 'av',
  accountOpenedAt: '2015-01-01',
  quantity: '100',
  quantityFromLots: false,
  costBasis: '15000.00',
  costBasisUnit: '150.00',
  price: '200',
  value: '20000.00',
  priceDate: '2026-08-14',
  worthlessAt: null,
  quoteCurrency: null,
  weight: 100,
  gainAbs: '5000.00',
  gainPct: 33.33,
  feesTotal: null,
  feesFromLots: false,
  spark: ['19000.00', '20000.00'],
  editable: {
    quantity: '100',
    costBasis: '15000.00',
    feesTotal: null,
    ter: null,
    worthlessAt: null,
  },
};

/** The lines the route answers for this account, in gain unless stated otherwise. */
function positions(lines: unknown[] = [LINE]) {
  get.mockImplementation((path: string) => {
    if (path === '/positions') {
      return Promise.resolve({
        summary: { unrealized: '5000.00', realized: null, total: null },
        positions: lines,
        pricing: { pricedHoldings: lines.length, unpricedHoldings: 0, asOf: null },
      });
    }
    return Promise.resolve([]);
  });
}

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  positions();
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'Assurance-vie Sérénix',
    type: 'av',
    institution: 'Sérénix',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '48000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: '2015-01-01',
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    priceAsOfByKind: {},
    balanceAsOf: null,
    cashEur: null,
    contributionsEur: null,
    contributionsStatedAt: null,
    taxSocialPct: null,
    taxIncomePct: null,
    taxMaturedIncomePct: null,
    unpricedHoldings: 0,
    pricedHoldings: 1,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountSettingsTab account={account(over) as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** What the card says, printed or folded behind an information mark. */
function text(container: HTMLElement) {
  const marks = [...container.querySelectorAll('[aria-label]')]
    .map((el) => el.getAttribute('aria-label') ?? '')
    .join(' ');
  return `${plain(container)} ${marks}`.replace(/\s+/g, ' ');
}

function plain(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

/** The fields by their id, the way the other cards of this tab look for them. */
function field(id: string) {
  return document.querySelector(`#${id}`) as HTMLInputElement;
}

describe('the tax rates of an account', () => {
  it('shows the shipped rates while the reader corrects nothing', async () => {
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).toContain("Taux d'imposition");
    expect(said).toContain(
      "Badlen estime l'impôt latent de ce compte avec les taux en vigueur en 2026",
    );
    // The three rates of an assurance-vie, the one past the eight-year cap included:
    // 7,5 % and not zero. The term and its value are neighbours in a definition list, so
    // `textContent` runs them together, which is what proves the value read belongs to
    // that term.
    expect(said).toContain('Prélèvements sociaux17,2 %');
    expect(said).toContain('Impôt sur le revenu avant 8 ans12,8 %');
    expect(said).toContain('Impôt sur le revenu après 8 ans7,5 %');
    // The other half of the rule: while nothing is typed, the paragraph at the bottom may
    // name the ordinary case, and it does. The case beside this one proves it goes quiet
    // as soon as that stops being true; together they prove the condition, where either
    // alone would only prove a sentence.
    expect(said).toContain('Les taux ci-dessus sont donc ceux du cas courant');
  });

  /**
   * On an envelope past its threshold, the bare label would be false: the card would state
   * two income-tax rates for one account without saying which applies.
   *
   * The case rendered is the sharper of the two, a mature PEA: 12,8 % listed against 0 %
   * applied a couple of centimetres above. On the reference account's mature
   * assurance-vie it is 12,8 % against 7,5 %.
   */
  it('dates the pre-threshold rate on an account that has already passed it', async () => {
    const { container } = renderTab({
      type: 'pea',
      name: 'PEA Parquet Direct',
      openedAt: '2015-01-01',
    });
    await settle();

    const said = text(container);
    expect(said).toContain('Impôt sur le revenu avant 5 ans12,8 %');
    expect(said).toContain('Impôt sur le revenu après 5 ans0,0 %');
    // The bare label, the one that left the reader to choose between the two.
    expect(said).not.toContain('Impôt sur le revenu12,8 %');

    // And the field correcting that rate carries the name of the row announcing it: two
    // names for one rate would be the same ambiguity, one screen further on.
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(document.querySelector('label[for="account-tax-income"]')?.textContent).toBe(
      'Impôt sur le revenu avant 5 ans',
    );
  });

  it("says the rates shown are the reader's as soon as they have stated one", async () => {
    const { container } = renderTab({ taxMaturedIncomePct: '0' });
    await settle();

    const said = text(container);
    expect(said).toContain(
      "Badlen estime l'impôt latent de ce compte avec les taux que vous avez saisis",
    );
    expect(said).toContain('Impôt sur le revenu après 8 ans0,0 %');
    // The two they did not touch stay the table's.
    expect(said).toContain('Prélèvements sociaux17,2 %');
    // And the card stops calling rates it has just attributed to the reader the ordinary
    // case: the paragraph at the bottom would contradict the heading two lines above it,
    // on the very path this screen opens. What is left of that paragraph is what is true
    // in both states.
    expect(said).not.toContain('cas courant');
    expect(said).toContain('Badlen ne connaît pas votre foyer fiscal');
  });

  /**
   * The two cards sit on two tabs, and each names the other.
   *
   * One under the other, the estimate's sentence could say "below". What this case holds
   * is what replaces that adjacency: the estimate names the tab where the rates are set,
   * the rates card is on that tab, and the figures the sentence promises are drawn.
   */
  it('names the tab it is set on, from the card it sets', async () => {
    const { container } = renderTab({});
    await settle();
    const settings = text(container);
    expect(settings).toContain("Taux d'imposition");
    // And the settings tab does not draw the estimate: they are two questions.
    expect(settings).not.toContain('Fiscalité (estimation)');

    const estimate = render(
      <MemoryRouter>
        <FiscalEstimate
          lines={[LINE] as never}
          type="av"
          openedAt="2015-01-01"
          rates={account({}) as never}
        />
      </MemoryRouter>,
    );
    const drawn = text(estimate.container);
    expect(drawn).toContain('Fiscalité (estimation)');
    // 5 000 EUR of gain on a mature assurance-vie: 17,2 % + 7,5 % = 24,7 %.
    expect(drawn).toContain('1 235,00');
    // The sentence sends the reader to the tab and not further down this one. ("below" on
    // its own would prove nothing: the allowance note says an amount owed is lower.)
    expect(drawn).toContain("Ces taux se règlent sur l'onglet Réglages");
    expect(drawn).not.toContain('se règlent sur ce compte, plus bas');
  });

  /**
   * A freshly opened PEA, or an account whose every line is at a loss: `FiscalEstimate`
   * draws nothing, and the card must not point at an estimate that is absent. It stays in
   * place. A rate that could only be set once the account is in profit is a rate nobody
   * can set before buying.
   */
  it('announces no estimate when there is none, and is still settable', async () => {
    positions([
      {
        ...LINE,
        costBasis: '30000.00',
        costBasisUnit: '300.00',
        gainAbs: '-10000.00',
        gainPct: -33.3,
      },
    ]);
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).not.toContain('Fiscalité (estimation)');
    expect(said).toContain("Taux d'imposition");
    expect(said).not.toContain('estimation ci-dessus');
    expect(said).toContain("Badlen estime l'impôt latent de ce compte avec les taux en vigueur");
    // And the setting stays reachable: the button is there, and the field opens.
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(field('account-tax-social').value).toBe('17.2');
  });

  /**
   * What Badlen does not know is not the same from one envelope to the next, and the card
   * draws on four of them.
   *
   * The date of each payment (the reform turns on 27 September 2017 and on the day of each
   * premium, not on the day of the contract), the total paid across every contract and the
   * annual allowance are facts about an assurance-vie. A compte-titres is at the flat rate,
   * so telling it those facts decide its real rate is holding another envelope's scale
   * against it. What stays true everywhere is the tax household, which does decide between
   * the flat rate and the progressive scale.
   */
  it('cites the unknowns of a life-insurance contract only on one', async () => {
    const life = renderTab({});
    await settle();

    const onAv = text(life.container);
    expect(onAv).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(onAv).toContain('Sur une assurance-vie');
    expect(onAv).toContain('vos dates de versement');
    expect(onAv).toContain('ce que vous avez versé ailleurs');
    cleanup();

    const flat = renderTab({ type: 'cto', name: 'Compte-titres', openedAt: null });
    await settle();

    const onCto = text(flat.container);
    expect(onCto).toContain("Taux d'imposition");
    expect(onCto).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(onCto).not.toContain('vos versements');
    expect(onCto).not.toContain('vos autres contrats');
    expect(onCto).not.toContain('abattement');
  });

  /**
   * The allowance is a fact, and the tab may state it once.
   *
   * The two cards draw in one column. Carried on both, the note is four strings for one
   * claim, and half of them end up qualifying the estimate differently from the other
   * half. It stays on the card showing the amount it makes too high; the rates card,
   * which shows no amount, does not repeat it.
   *
   * The account here is a 2015 assurance-vie at the ordinary rates, which is the state
   * where the note IS served: the only one where the sentence coming back on the second
   * card makes two occurrences rather than one, and so the only one where this test can
   * fail.
   */
  it('names the allowance on the amounts card alone, and only once', async () => {
    const { container } = renderTab({});
    await settle();
    // Nothing on the settings tab: the note is about an amount, and no amount is written
    // here.
    expect(text(container)).not.toContain('abattement');

    const estimate = render(
      <MemoryRouter>
        <FiscalEstimate
          lines={[LINE] as never}
          type="av"
          openedAt="2015-01-01"
          rates={account({}) as never}
        />
      </MemoryRouter>,
    );
    const drawn = text(estimate.container);
    expect(drawn.match(/abattement/g)?.length).toBe(1);
    expect(drawn).toContain("Aucun abattement n'en est déduit");
  });

  it('draws nothing on an account whose value is a stated balance', async () => {
    const { container } = renderTab({ type: 'savings', name: 'Livret A', cashEur: null });
    await settle();

    expect(text(container)).not.toContain("Taux d'imposition");
  });

  /**
   * Correcting one rate must not freeze three.
   *
   * That is the whole point of three columns rather than one: a reader correcting their
   * social levies has said nothing about their income tax, and writing today's figure
   * into that row would take the account out of the table for good. The next finance act
   * would move `tax.ts` while the row went on quoting the old rate under the sentence
   * that calls them the rates the reader typed.
   */
  it('sends only the rate the reader moved', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    // The field opens on what applies rather than empty: the reader corrects one term of
    // three and does not have to go and find the other two.
    expect(field('account-tax-social').value).toBe('17.2');
    fireEvent.change(field('account-tax-social'), { target: { value: '15,5' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    // A French keyboard's comma becomes the point the route accepts, and the two rates
    // left alone stay absent, so their columns stay null and follow the table the day it
    // moves.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { taxSocialPct: '15.5' });
  });

  /**
   * A message nobody hears is a message that does not exist: the confirmation turns up
   * under a form a screen reader has no reason to look at again, so it is read out only
   * because `role="status"` tells the reader to. Asked of the rendered role rather than of
   * the source, which a change of one operator walked past.
   */
  it('announces the save politely rather than only painting it', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '15,5' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    const said = container.querySelector('[role="status"]');
    expect(said, 'the saved message is drawn into silence').not.toBeNull();
    expect(said!.textContent).toBe('Taux enregistrés.');
  });

  /**
   * Opening the form and closing it through Enregistrer does nothing, neither in the
   * database nor in what the card announces.
   *
   * No request: an empty PATCH would touch `updatedAt` without a column changing. And
   * above all no "Taux enregistrés.", which would announce a save two centimetres above a
   * paragraph still calling them the rates in force in 2026. The form stays open with its
   * answer in it: a reader told nothing wonders whether it went through.
   */
  it('saves nothing and announces nothing when the reader moved nothing', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    const said = text(container);
    expect(said).toContain("Aucun taux n'a changé");
    expect(said).not.toContain('Taux enregistrés');
    // And the card still says what it said: the account did not switch over.
    expect(said).toContain('avec les taux en vigueur en 2026');
    expect(document.querySelector('#account-tax-social')).not.toBeNull();
  });

  /**
   * Typing the value already applied is the same non-event and owes the same answer: the
   * comparison decides, not whether a key was pressed.
   */
  it('saves nothing when the reader retypes the value already applied', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '17,2' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain("Aucun taux n'a changé");
  });

  /**
   * An archived account is read and no longer written, so the button is absent and no
   * sentence on this card may offer a correction. What is left, the rate applied and what
   * Badlen does not know, is true of a closed account.
   */
  it('invites no correction on an archived account', async () => {
    const { container } = renderTab({ archived: true });
    await settle();

    const said = text(container);
    expect(said).toContain("Badlen estime l'impôt latent de ce compte avec les taux en vigueur");
    expect(said).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(said).not.toContain('corrigez-les ici');
    expect(said).not.toContain('vous laisse le corriger');
    expect(
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Régler les taux'),
    ).toBeUndefined();
  });

  it('refuses what is not a rate, without sending anything', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '120' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain('entre 0 et 100, avec au plus une décimale');
  });

  /**
   * The card promises to say which rates it applied. A rate with two decimals fits the
   * column and none of the surfaces quoting it: 17,25 shows as "17,3 %" under an estimate
   * computed at 30,05 %, and the figure shown stops being the figure applied.
   */
  it('refuses a decimal the display could not render', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '17,25' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain('au plus une décimale');
    // And one decimal goes through, or the bound would have eaten the ordinary case.
    fireEvent.change(field('account-tax-social'), { target: { value: '17,2' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    // 17,2 is what already applies, so nothing is sent: the entry is accepted, and no
    // column leaves the table for a figure that does not contradict it.
    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain("Aucun taux n'a changé");
  });

  /**
   * The form must not open on a value its own control refuses.
   *
   * The one-decimal bound lives in this card alone: the route and the column take four, so
   * a hand-edited export or a direct call can leave 17,25 there. Prefilled as is, the
   * reader is told off for one decimal too many on a figure the application typed for
   * them, and can save nothing without typing it again.
   */
  it('opens the field on a value its own check accepts', async () => {
    const { container } = renderTab({ taxSocialPct: '17.25' });
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(field('account-tax-social').value).toBe('17.3');

    // And the save goes through without the reader typing anything again.
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(text(container)).not.toContain('au plus une décimale');
    // 17,3 is not 17,25: it is a correction, and it is sent on its own.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { taxSocialPct: '17.3' });
  });

  /**
   * An envelope with no threshold has no "after", so no field for a second income-tax
   * rate: `tax.ts` states that the two figures are one number there. A field that is not
   * drawn must not send a value the reader has neither seen nor chosen.
   */
  it('does not let an undrawn field send a diverging rate', async () => {
    const { container } = renderTab({ type: 'cto', name: 'Compte-titres', openedAt: null });
    await settle();

    // Neither the matured row in the list nor its field in the form. And the rate
    // d'impôt garde son libellé nu : sans « après », il n'y a pas d'« avant » à dater.
    expect(text(container)).not.toContain('Impôt sur le revenu après');
    expect(text(container)).not.toContain('Impôt sur le revenu avant');
    expect(text(container)).toContain('Impôt sur le revenu12,8 %');
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(document.querySelector('#account-tax-matured-income')).toBeNull();

    fireEvent.change(field('account-tax-income'), { target: { value: '30' } });
    fireEvent.submit(field('account-tax-income').closest('form') as HTMLFormElement);
    await settle();

    // The rate past the threshold follows today's rather than staying at the 12,8 % the
    // absent field would have opened on. The social levies did not move, so their column
    // stays null.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', {
      taxIncomePct: '30',
      taxMaturedIncomePct: '30',
    });
  });

  it('clears the columns rather than zeroing them on a return to the shipped rates', async () => {
    const { container } = renderTab({ taxSocialPct: '15.5' });
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Revenir aux taux en vigueur',
      ) as HTMLButtonElement,
    );
    await settle();

    // Three empty strings: the route reads each as a return to null, so the account
    // follows the table again the day a finance act moves it. Three zeroes would say
    // nothing is owed, which is a different answer.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', {
      taxSocialPct: '',
      taxIncomePct: '',
      taxMaturedIncomePct: '',
    });
  });
});
