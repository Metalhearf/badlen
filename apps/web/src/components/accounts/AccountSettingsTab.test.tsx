import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { get, post, patch } = await import('../../test/doubles/api');

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const { AccountDetail } = await import('./AccountDetail');
const { formatDate } = await import('../../lib/preferences');
const { AddObjectCard } = await import('../add/AddObjectCard');
const { openingDateWord } = await import('@badlen/shared');
const i18n = (await import('../../i18n')).default;

/**
 * The day an envelope was opened, as the Réglages tab lets it be stated.
 *
 * The column this card writes is the one the Fiscalité tab computes a threshold from, so
 * what is held here is what it refuses to send, and that it says so. The refusal that
 * matters most is the empty one: `DateField` answers `''` for anything it cannot parse and
 * the route reads `''` as "erase this column", so a save halfway through typing wipes a
 * date nobody meant to touch.
 *
 * Clearing on purpose is still reachable by its own button, and that is asserted too: a
 * refusal that also removed the way out would make the first typo permanent.
 *
 * Two more things are held here: the card is offered on the accounts, not the types,
 * where the date is useful and no other screen writes it, and a date typed on this tab is
 * what makes the Fiscalité tab date the threshold.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  post.mockReset();
  patch.mockResolvedValue({});
  post.mockResolvedValue({});
  get.mockImplementation((path: string) => answer(path, []));
});

/**
 * What this tab's cards read, for a reader who holds nothing.
 *
 * `/real-estate` is in here because the loan card of this tab asks it for the three terms
 * it states; every account that is not a loan leaves it unasked.
 */
function answer(path: string, positions: Record<string, unknown>[]): Promise<unknown> {
  if (path === '/positions') return Promise.resolve({ positions });
  if (path === '/real-estate') {
    return Promise.resolve({
      properties: [],
      loans: [],
      totals: { propertyValue: 0, debt: 0, equity: 0 },
    });
  }
  if (path.endsWith('/contributions/estimate')) {
    return Promise.resolve({
      amountEur: '0.00',
      orders: 0,
      otherCurrencyOrders: 0,
      from: null,
      to: null,
    });
  }
  return Promise.resolve([]);
}

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'Sérénix Horizon 2',
    type: 'av',
    institution: 'Sérénix',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '30000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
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
    savingsProduct: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return Object.assign(
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <AccountSettingsTab account={account(over) as never} />
        </QueryClientProvider>
      </MemoryRouter>,
    ),
    { client },
  );
}

/**
 * The whole account, opened on the tab asked for: the Fiscalité card and the field that
 * dates it live on two tabs of one screen, and that link is what is at stake below.
 */
function renderDetail(over: Record<string, unknown>, tab: 'settings' | 'fiscal') {
  const row = account(over) as never;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountDetail
          group={{
            key: 'assurance-vie',
            label: 'Assurance-vie',
            accounts: [row],
            total: '30000.00',
          }}
          account={row}
          tab={tab}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The lines /positions answers for this account: the Fiscalité card only exists above a
    positive latent gain. */
function heldLines(positions: Record<string, unknown>[]) {
  get.mockImplementation((path: string) => answer(path, positions));
}

/** Everything the screen says, whitespace normalised. */
function said() {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ');
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * The word this kind of account dates its column under, read where the product decides it
 * rather than copied here: a test that rewrote the word would pass the day the card went
 * back to naming it itself, which is exactly what it holds.
 */
function dateLabel(type = 'av') {
  return i18n.t(`accounts.settings.dates.${openingDateWord(type)}.label`, { ns: 'wealth' });
}

/** The card, by the heading it leads with: this tab draws five of them. */
function card(type = 'av') {
  return screen.getByRole('heading', { name: dateLabel(type) }).closest('.rounded-card')!;
}

const field = () => document.querySelector('#opened-acc-1') as HTMLInputElement | null;

/** Type into the date field the way a reader does: day, month, year, in that order. */
async function type(value: string) {
  await act(async () => {
    fireEvent.change(field()!, { target: { value } });
  });
}

async function save(type = 'av') {
  await act(async () => {
    fireEvent.click(within(card(type) as HTMLElement).getByRole('button', { name: 'Enregistrer' }));
  });
  await settle();
}

describe('the opening date of an account', () => {
  /* 2019 on an account created today, deliberately: a date earlier than the record is the
     ordinary case and not a mistake. An assurance-vie opened in 2019 and typed in 2026 is
     exactly the reader the eight-year threshold exists for. Only the future is refused,
     below. */
  it("sends the typed date to the account's own route", async () => {
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '2019-07-12' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('enregistrée');
  });

  /**
   * The defect this file exists to hold.
   *
   * A half-typed field answers the same empty string as a cleared one, and the route
   * reads an empty string as "clear this column". Saving at that point erases the date
   * without a word, and with it the threshold the Fiscalité card dates from it.
   *
   * What the field SHOWS then is not asserted here, deliberately: `DateField` takes its
   * text from the value it has just answered, so an entry that has become unreadable
   * empties under the reader's fingers. That is the shared component's behaviour on every
   * page it draws on, and it does not belong to this card.
   */
  it('refuses an empty date rather than erasing it in silence', async () => {
    renderTab({ openedAt: '2019-07-12' });
    await settle();

    await type('12/07');
    await save();

    expect(patch).not.toHaveBeenCalled();
    const shown = within(card() as HTMLElement).getByRole('alert').textContent ?? '';
    expect(shown).toContain('date complète');
    // The way back, named because it is there: this account carries a date and removing it
    // strands no property, so the button is drawn right beside it.
    expect(shown).toContain('Retirer la date');
  });

  /* And the same sentence without its way-back clause where the button is not drawn. Two
     sentences visible at once in one card, one pointing at a button the other calls
     impossible, is what makes a reader doubt the whole screen. Here the account carries
     no date at all: there is nothing to remove. */
  it('does not point at a button the card does not draw', async () => {
    renderTab({ type: 'loan', openedAt: null });
    await settle();

    await type('01/03');
    await save('loan');

    expect(patch).not.toHaveBeenCalled();
    const shown = within(card('loan') as HTMLElement).getByRole('alert').textContent ?? '';
    expect(shown).toContain('date complète');
    expect(shown).not.toContain('Retirer la date');
  });

  it('refuses a day the calendar does not have', async () => {
    renderTab();
    await settle();

    // 2026 is not a leap year: `new Date` would roll this day forward to 1 March.
    await type('29/02/2026');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain("n'existe pas");
  });

  it('refuses a date in the future, which no maturity can be counted from', async () => {
    renderTab();
    await settle();

    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    await type(`01/01/${next.getFullYear() + 1}`);
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain('futur');
  });

  /**
   * The future is not a mistake everywhere, and the table that says the word says this too.
   *
   * Nothing is opened tomorrow or bought tomorrow, so an envelope, an object and a SCPI
   * refuse it. The first instalment of a loan signed today falls next month: that is the
   * ordinary case, the API computes it right, and the property dialog accepts it. A card
   * that refused it would make the two doors say two things about one column.
   */
  it('accepts a first instalment in the future and refuses a future day elsewhere', async () => {
    const ahead = new Date(Date.now() + 30 * 86_400_000);
    const dd = String(ahead.getDate()).padStart(2, '0');
    const mm = String(ahead.getMonth() + 1).padStart(2, '0');
    const typed = `${dd}/${mm}/${ahead.getFullYear()}`;
    /* The expected day is read off the same local parts as the ones typed, and not through
       `toISOString`, which answers the UTC day: in Paris between midnight and two the two
       are different days, and the test fails for those two hours over a component that
       did nothing wrong. */
    const expected = `${ahead.getFullYear()}-${mm}-${dd}`;

    renderTab({ type: 'loan' });
    await settle();
    await type(typed);
    await save('loan');
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: expected });
    cleanup();

    for (const over of [
      { type: 'av' },
      { type: 'object' },
      { type: 'real_estate', realEstateKind: 'scpi' },
    ]) {
      patch.mockClear();
      renderTab(over);
      await settle();
      await type(typed);
      await save(over.type);
      expect(patch, JSON.stringify(over)).not.toHaveBeenCalled();
      expect(
        within(card(over.type) as HTMLElement).getByRole('alert').textContent,
        JSON.stringify(over),
      ).toContain('futur');
      cleanup();
    }
  });

  /* Refusing an empty field with no other door would make the first typo permanent. The
     gesture exists, it is named, and it is offered only when there is something to take
     back. */
  it('removes the date through a gesture that says so, and only when there is one', async () => {
    const { unmount } = renderTab();
    await settle();
    expect(
      within(card() as HTMLElement).queryByRole('button', { name: 'Retirer la date' }),
    ).toBeNull();
    unmount();

    renderTab({ openedAt: '2019-07-12' });
    await settle();
    await act(async () => {
      fireEvent.click(
        within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
      );
    });
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('retirée');
  });

  /**
   * The field cannot show a date under a message announcing its removal.
   *
   * `DateField` keeps what the reader is typing, which is deliberate: a Backspace in
   * "15/01/2015" leaves "15/01/201" on screen while the day falls to nothing. The Retirer
   * la date button stays drawn through that, reading what is stored rather than what is
   * typed, so an accepted removal that left the box alone would go on showing the
   * half-erased characters under "Date d'ouverture retirée." The card would say one thing
   * and show another.
   */
  it('empties the field once the removal is accepted, even mid-erasure', async () => {
    renderTab({ openedAt: '2015-01-15' });
    await settle();
    // The notation is the one the reader picked, here the default.
    expect(field()!.value).toBe('15 janv. 2015');

    await type('15/01/201');
    expect(field()!.value).toBe('15/01/201');

    await act(async () => {
      fireEvent.click(
        within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
      );
    });
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('retirée');
    expect(field()!.value).toBe('');
  });

  /* An archived account is read and no longer written, which the cap card just above
     already applies. The date stays readable: reading it is not writing it. */
  it('offers no field on an archived account, but shows what it carries', async () => {
    renderTab({ archived: true, openedAt: '2019-07-12' });
    await settle();

    expect(field()).toBeNull();
    const shown = card() as HTMLElement;
    expect(within(shown).queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(within(shown).queryByRole('button', { name: 'Retirer la date' })).toBeNull();
    expect(shown.textContent).toContain('2019');
  });

  /**
   * The note at the foot of the tab promises no card the account does not carry.
   *
   * Listing what the tab gathers (the record, the contribution cap, the tax rates, the
   * fees) puts six cards under the three a passbook actually has, three of them being
   * behind a guard. So the note states the rule instead, and names no type: a sentence
   * that takes one type as an example goes false again at the next card to gain or lose
   * its guard.
   */
  it('promises a passbook none of the cards a passbook does not carry', async () => {
    renderTab({ type: 'savings', name: 'Livret A' });
    await settle();

    // Nothing on the tab names a card this type does not carry: not a heading, not a
    // sentence, not an explanation behind a mark.
    const said = document.body.textContent ?? '';
    expect(said).not.toMatch(/plafond de versements/i);
    expect(said).not.toMatch(/taux d'imposition/i);
    expect(said).not.toMatch(/PEA|assurance-vie|emprunt/i);
    // And they are genuinely absent from the tab.
    expect(screen.queryByRole('heading', { name: 'Plafond de versements' })).toBeNull();
    expect(screen.queryByRole('heading', { name: "Taux d'imposition" })).toBeNull();
    expect(screen.queryByRole('heading', { name: dateLabel('savings') })).toBeNull();
  });

  /**
   * The card is offered where this date is used and where no other screen writes it.
   *
   * Two reasons and not one. On a PEA and an assurance-vie the date counts a tax
   * threshold. On a loan and an object it is the only record of the acquisition: a loan
   * added from Ajouter > Emprunt is tied to no property, so the property dialog never
   * reaches it and the Immobilier page renders it read-only, and an object's purchase date
   * is written at its creation with no edit dialog anywhere. Without this card a mistyped
   * date there would be permanent.
   *
   * The question is asked of the ACCOUNT rather than of its type, and a property shows
   * why: "unless another screen writes it" turns on what that other screen actually does
   * with that account. Walls have their door in the property dialog, so not this card. A
   * SCPI has none: /immobilier gives its edit button to `p.kind !== 'scpi'` alone, and
   * paper left that page for the `papier` category of /patrimoine. A type is enough to
   * get it wrong; the account is not.
   *
   * The cases are named one by one and write their expectation out. A sweep compared
   * against the rules would never fall: the card reads the predicate the assertion would
   * read, so it would prove itself right on a type whose rule had gone false.
   */
  it('offers the card where the date is useful and written nowhere else', async () => {
    const offeredOn = async (over: Record<string, unknown>) => {
      const { unmount } = renderTab(over);
      await settle();
      const offered =
        screen.queryByRole('heading', { name: dateLabel(over.type as string) }) !== null;
      unmount();
      return offered;
    };

    // The cases the rule is made of, named.
    for (const over of [
      { type: 'pea' },
      { type: 'av' },
      { type: 'loan' },
      { type: 'object' },
      { type: 'real_estate', realEstateKind: 'scpi' },
    ]) {
      expect(await offeredOn(over), JSON.stringify(over)).toBe(true);
    }
    // Walls keep the property dialog's door, `null` included.
    expect(await offeredOn({ type: 'real_estate', realEstateKind: 'appartement' })).toBe(false);
    expect(await offeredOn({ type: 'real_estate', realEstateKind: null })).toBe(false);
    expect(await offeredOn({ type: 'savings' })).toBe(false);
    expect(await offeredOn({ type: 'checking' })).toBe(false);
  });

  /**
   * The removal is offered on every account carrying a date, a mortgage included.
   *
   * What a loan owes is the balance its reader stated (`RealEstateService`), whatever its
   * schedule says, so clearing the day leaves no figure unprotected. Neither a refusal
   * nor a sentence explaining an absent button has anything left to stand on.
   */
  it('offers the removal on a mortgage as on everything else', async () => {
    renderTab({ type: 'loan', openedAt: '2015-01-15' });
    await settle();
    const shown = card('loan') as HTMLElement;
    expect(within(shown).getByRole('button', { name: 'Retirer la date' })).toBeTruthy();
    expect(within(shown).getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    // And no sentence explains an absence that does not exist.
    expect(shown.textContent).not.toContain('échéancier');
  });

  /**
   * The card calls this date by the word the creation screen already uses.
   *
   * A reader adding a bar types its date under "Date d'achat". If they were a month out,
   * the Réglages tab is the only place that corrects it, there being no object edit
   * dialog, and finding it there under "Date d'ouverture" is a word their bar does not
   * have. Nothing would tell them it is the same field, so the date is reachable without
   * being correctable.
   *
   * What this test holds is that one place decides the word: both screens are really
   * mounted and their words compared to each other, with neither string rewritten here.
   * Copying a table of words into the card would let them diverge, which is exactly the
   * condition under test.
   */
  it('names the date as the screen that first asked for it does, down to its sentences', async () => {
    // What the creation screen shows for an object.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <AddObjectCard onDone={() => {}} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await settle();
    const atCreation = (document.querySelector('label[for="o-date"]')?.textContent ?? '').trim();
    expect(atCreation).toBeTruthy();
    cleanup();

    // What the correction card shows for the same type of account.
    renderTab({ type: 'object', name: 'Louis d or 20F' });
    await settle();
    const shown = card('object') as HTMLElement;
    const heading = within(shown).getByRole('heading').textContent ?? '';
    expect(atCreation).toContain(heading);
    expect(within(shown).getByLabelText(heading)).toBe(field());

    // And the word follows into the sentences: a "Date d'achat" heading over a "Date
    // d'ouverture enregistrée" confirmation is the same defect one line lower.
    expect(shown.textContent).not.toContain("Date d'ouverture");
    await type('12/04/2021');
    await save('object');
    const confirmed = within(card('object') as HTMLElement).getByRole('status').textContent ?? '';
    expect(confirmed).toContain(heading);
    expect(confirmed).not.toContain("Date d'ouverture");
  });

  /**
   * The card's sentences are true of the account carrying it.
   *
   * Written as tax sentences and nothing else, the subtitle promises a tax maturity and
   * the removal announces that the Fiscalité card can no longer date the threshold. On a
   * loan and on an object, which have no threshold, both are false. So the tax clause is
   * served only where `taxMaturityYears` answers, and what is left is the sentence that
   * is true of all four.
   */
  it('promises a tax maturity only where there is one', async () => {
    renderTab({ type: 'av' });
    await settle();
    // The tax clause is behind the mark on the card's title.
    expect(within(card() as HTMLElement).getByLabelText(/maturité fiscale/)).toBeTruthy();
    cleanup();

    for (const type of ['loan', 'object']) {
      renderTab({ type });
      await settle();
      const shown = card(type) as HTMLElement;
      expect(shown, type).toBeTruthy();
      expect(shown.textContent, type).not.toContain('fiscale');
      expect(shown.textContent, type).not.toContain('seuil');
      expect(within(shown).queryByLabelText(/maturité fiscale/), type).toBeNull();
      cleanup();
    }
  });

  /* Removing the date says it the same way: the tax consequence is announced only to the
     account that has one. */
  it('announces the tax consequence of a removal only on an account with a threshold', async () => {
    renderTab({ type: 'av', openedAt: '2019-07-12' });
    await settle();
    fireEvent.click(within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }));
    await settle();
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain(
      "seuil de durée de ce compte n'est plus daté",
    );
    cleanup();

    renderTab({ type: 'object', openedAt: '2019-07-12' });
    await settle();
    fireEvent.click(
      within(card('object') as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
    );
    await settle();
    const message = within(card('object') as HTMLElement).getByRole('status').textContent ?? '';
    expect(message).toContain('retirée.');
    expect(message).not.toContain('seuil');
  });

  /**
   * The only reason this field exists, and so the only proof worth having.
   *
   * Typing a date and checking it leaves on the route proves nothing. What is at stake is
   * that the Fiscalité card of the same account stops saying it does not know the opening
   * date and dates the eight-year threshold. The two live on two tabs of one screen,
   * `AccountDetail`, which hands `account.openedAt` to the card, so that screen is what is
   * mounted here rather than the two components sewn together by hand.
   *
   * The second render receives the string the card has just sent, as is: the route answers
   * it in the account row, which the `accounts` query this same card invalidates will
   * fetch. The test does not rewrite that string.
   */
  it("dates the Fiscalité card's threshold with the date just typed", async () => {
    // An assurance-vie opened three years ago: its eight-year threshold is ahead whatever
    // day this test runs on.
    const opened = new Date();
    opened.setFullYear(opened.getFullYear() - 3);
    const dd = String(opened.getDate()).padStart(2, '0');
    const mm = String(opened.getMonth() + 1).padStart(2, '0');
    const year = opened.getFullYear();
    heldLines([{ id: 'h1', accountId: 'acc-1', gainAbs: '10000.00' }]);

    // Before the entry: the card cannot date the threshold, and that is what it says.
    const before = renderDetail({ type: 'av', openedAt: null }, 'fiscal');
    await settle();
    expect(said()).toContain("Date d'ouverture inconnue");
    before.unmount();

    const during = renderDetail({ type: 'av', openedAt: null }, 'settings');
    await settle();
    await type(`${dd}/${mm}/${year}`);
    await save();
    const sent = (patch.mock.calls[0]![1] as { openedAt: string }).openedAt;
    expect(sent).toBe(`${year}-${mm}-${dd}`);
    during.unmount();

    renderDetail({ type: 'av', openedAt: sent }, 'fiscal');
    await settle();
    expect(said()).toContain('seuil des 8 ans est atteint');
    // Eight years after the day typed, in the format the reader reads everywhere else.
    expect(said()).toContain(formatDate(`${year + 8}-${mm}-${dd}`));
  });

  /* A write that fails without a word reads as a write that worked: the field shows what
     was typed either way. */
  it('says what the route refused', async () => {
    const { ApiError } = await import('../../lib/api');
    patch.mockRejectedValue(new ApiError(400, 'La date est invalide.'));
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain(
      'La date est invalide.',
    );
  });
});

/**
 * Which regulated product a passbook is.
 *
 * The card exists because the ceiling on a passbook is set per product and not per type,
 * and what is held here is the state it starts in: until the reader says which product it
 * is, the card says Badlen does not know, and no ceiling is shown. A card that fell back
 * on the commonest product would put a legal figure about the wrong product in front of
 * somebody deciding whether to pay in.
 */
describe('the savings product of a passbook', () => {
  // The house Select is a button and a listbox, not a native field, so the choice is made
  // the way a reader makes it.
  const choose = async (label: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Type de livret/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: label }));
    });
  };

  it('says it does not know until the reader states one', () => {
    renderTab({ type: 'savings', name: 'Livret bleu' });
    expect(
      screen.getByText(
        "Badlen ne sait pas de quel livret il s'agit et ne peut donc rien dire de son plafond.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Plafond de versements de/)).toBeNull();
  });

  it('names the ceiling the stated product is read against', () => {
    renderTab({ type: 'savings', savingsProduct: 'livret_a' });
    const shown = screen.getByText(/Plafond de versements de/).textContent ?? '';
    expect(shown.replace(/\u202f|\u00a0/g, ' ')).toBe('Plafond de versements de 22 950 \u20ac.');
  });

  it('says a product the law caps at nothing has no ceiling', () => {
    renderTab({ type: 'savings', savingsProduct: 'autre' });
    expect(screen.getByText("Ce produit n'a pas de plafond fixé par la loi.")).toBeTruthy();
  });

  it('saves the choice as it is made', async () => {
    renderTab({ type: 'savings', id: 'acc-livret' });
    await choose('LDDS');
    expect(patch).toHaveBeenCalledWith('/accounts/acc-livret', { savingsProduct: 'ldds' });
  });

  it('is asked of no other type', () => {
    renderTab({ type: 'checking' });
    expect(screen.queryByText('Type de livret')).toBeNull();
  });
});
