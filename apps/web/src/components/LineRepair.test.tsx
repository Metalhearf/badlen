import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { get, patch, del, ApiError } = await import('../test/doubles/api');

const { HoldingRepairForm } = await import('./HoldingRepairForm');
const { BalanceHistory } = await import('./BalanceHistory');

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

async function type(input: HTMLInputElement, value: string) {
  const { fireEvent } = await import('@testing-library/react');
  fireEvent.change(input, { target: { value } });
}

async function click(name: RegExp) {
  const button = screen.getByRole('button', { name });
  await act(async () => {
    button.click();
  });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

/**
 * Correcting a line already held, from the page that shows it.
 *
 * What matters here is not that the form renders: it is that the values leave as the
 * strings they arrived as. The stored quantity has eighteen decimals available and the
 * displayed one is rounded, so a form prefilled from the display would round the line
 * every time somebody opened it and saved it back unchanged.
 *
 * Every case below is a line carrying no dated lot (`quantityFromLots={false}`), which is
 * the state where the quantity is a field at all. What the form does on a line whose lots
 * decide its quantity is the toggle, and it has its own file: lotSwitch.test.tsx.
 */
describe('repairing a held line', () => {
  const editable = {
    quantity: '0.123456789012345678',
    costBasis: '15000.00',
    feesTotal: null,
    ter: null,
    worthlessAt: null,
    entryDate: null,
  };

  it('opens on the stored values, not on the displayed ones', () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    expect(field(/quantité/i).value).toBe('0,123456789012345678');
    expect(field(/montant investi/i).value).toBe('15000,00');
    expect(field(/frais payés/i).value).toBe('');
  });

  it('sends the quantity exactly as it was typed, without going through a number', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/quantité/i), '0.987654321098765432');
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1/holdings/hold-1', {
      quantity: '0.987654321098765432',
      // The quantity is eight times what it was, so the amount offered alongside is
      // eight times the stored one: the pre-fill and its sentence have their own
      // cases further down.
      costBasis: '120000.00',
      feesTotal: null,
      ter: null,
      worthless: false,
      entryDate: null,
    });
  });

  /**
   * The quantity and the amount invested are not independent boxes: a quantity divided
   * by ten with the amount left alone multiplies the cost per unit by ten, which is a
   * false loss at the top of the page. The answer is neither a silent adjustment nor one
   * more warning to read, so what follows is a value in the box and a sentence
   * explaining it.
   */
  describe('the invested amount offered with the corrected quantity', () => {
    const openForm = (over: { quantity?: string; costBasis?: string | null } = {}) =>
      wrap(
        <HoldingRepairForm
          accountId="acc-1"
          holdingId="hold-1"
          fromLots={false}
          feesFromLots={false}
          heldQuantity="0,1235"
          heldCostBasis="15 000,00 €"
          heldFees="24,00 €"
          editable={{ ...editable, ...over }}
          onDone={() => {}}
        />,
      );

    it('prefills the amount pro rata and names the figure it came from', async () => {
      openForm({ quantity: '100', costBasis: '15000.00' });
      expect(screen.queryByText(/au prorata/)).toBeNull();

      await type(field(/quantité/i), '10');

      expect(field(/montant investi/i).value).toBe('1500,00');
      // The sentence explains the figure, names the one it came from, and says what to
      // do with it. It is not an alert: nothing here is a problem to fix.
      const note = screen.getByText(/au prorata/);
      expect(note.textContent).toContain('15000.00');
      expect(note.textContent).toContain('Remplacez-le');
      expect(note.getAttribute('role')).toBe(null);
    });

    it('leaves the field editable and sends the offered amount as it stands', async () => {
      patch.mockResolvedValue({});
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/quantité/i), '10');
      expect(field(/montant investi/i).disabled).toBe(false);
      expect(field(/montant investi/i).readOnly).toBe(false);
      await click(/enregistrer/i);
      expect(patch.mock.calls[0]![1]).toMatchObject({ quantity: '10', costBasis: '1500.00' });
    });

    it('leaves the amount alone when the quantity is still the stored one', async () => {
      patch.mockResolvedValue({});
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/frais payés/i), '24');
      await click(/enregistrer/i);
      expect(field(/montant investi/i).value).toBe('15000,00');
      expect(screen.queryByText(/au prorata/)).toBeNull();
      expect(patch.mock.calls[0]![1]).toMatchObject({ costBasis: '15000.00' });
    });

    /**
     * The case the automatic adjustment was rejected for: a right amount beside a wrong
     * quantity. Once the reader has typed in the box it is theirs, and no later
     * keystroke on the quantity is allowed to take it back.
     */
    it('respects a rewritten amount and stops recomputing it behind the reader', async () => {
      patch.mockResolvedValue({});
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/quantité/i), '10');
      await type(field(/montant investi/i), '15000.00');
      expect(screen.queryByText(/au prorata/)).toBeNull();

      await type(field(/quantité/i), '5');
      expect(field(/montant investi/i).value).toBe('15000.00');
      expect(screen.queryByText(/au prorata/)).toBeNull();

      await click(/enregistrer/i);
      expect(patch.mock.calls[0]![1]).toMatchObject({ quantity: '5', costBasis: '15000.00' });
    });

    it('puts the stored amount back when the quantity returns to its value', async () => {
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/quantité/i), '10');
      await type(field(/quantité/i), '100');
      expect(field(/montant investi/i).value).toBe('15000,00');
      expect(screen.queryByText(/au prorata/)).toBeNull();
    });

    it('does not move while a quantity is half typed', async () => {
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/quantité/i), '10');
      await type(field(/quantité/i), '10.');
      expect(field(/montant investi/i).value).toBe('1500,00');
    });

    it('offers nothing when the line never said what it cost', async () => {
      openForm({ quantity: '100', costBasis: null });
      await type(field(/quantité/i), '10');
      expect(field(/montant investi/i).value).toBe('');
      expect(screen.queryByText(/au prorata/)).toBeNull();
    });

    it('accepts a comma on the quantity when computing the pro rata', async () => {
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(field(/quantité/i), '2,5');
      expect(field(/montant investi/i).value).toBe('375,00');
    });

    it('says the same thing in English', async () => {
      await i18n.changeLanguage('en');
      openForm({ quantity: '100', costBasis: '15000.00' });
      await type(screen.getByLabelText(/quantity/i) as HTMLInputElement, '10');
      expect(screen.getByText(/in proportion from/).textContent).toContain('Overwrite it');
    });
  });

  it('accepts a French keyboard comma and sends a point', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/montant investi/i), '14999,50');
    await click(/enregistrer/i);
    expect(patch.mock.calls[0]![1]).toMatchObject({ costBasis: '14999.50' });
  });

  it('refuses a quantity of zero without calling the API', async () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/quantité/i), '0');
    await click(/enregistrer/i);
    expect(patch).not.toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toContain('positive');
  });

  it('empties a field to say unknown, and not to say zero', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/montant investi/i), '');
    await click(/enregistrer/i);
    expect(patch.mock.calls[0]![1]).toMatchObject({ costBasis: null });
  });

  /**
   * The one field on this form that is not a number, and the one whose false value the
   * reader can only express by leaving a box unticked. Sending it only when it is true
   * would make undeclaring a line impossible from the only form that can declare one.
   */
  it('declares the line worthless, and brings it back when the box is cleared', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    const box = field(/ne vaut plus rien/i);
    expect(box.checked).toBe(false);
    await act(async () => {
      box.click();
    });
    await click(/enregistrer/i);
    expect(patch.mock.calls[0]![1]).toMatchObject({ worthless: true });

    await act(async () => {
      box.click();
    });
    await click(/enregistrer/i);
    expect(patch.mock.calls[1]![1]).toMatchObject({ worthless: false });
  });

  it('opens ticked and dated when the line has already been declared', () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={{ ...editable, worthlessAt: '2026-07-28' }}
        onDone={() => {}}
      />,
    );
    expect(field(/ne vaut plus rien/i).checked).toBe(true);
    expect(screen.getByText(/Sans valeur depuis le 28 juil. 2026/)).toBeTruthy();
    // Where that date comes from, and what happens to one written before the rule
    // existed: the stored day is not recomputed behind the reader's back, so the
    // form has to say so and say how to redo it.
    const said = screen.getByLabelText(/dernier cours connu/).getAttribute('aria-label')!;
    expect(said).toContain('garde la sienne');
  });

  /**
   * The one field on this form that changes the past rather than the present. It is
   * optional in both directions: left empty the rebuilt history of the line begins the
   * day the line was created, and filled it begins on the day stated, which is how a
   * portfolio held since 2015 and typed in today gets its past back.
   */
  it('sends the entry date exactly as it was typed, in ISO form', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/date d'entrée/i), '15/03/2015');
    await click(/enregistrer/i);
    expect(patch.mock.calls[0]![1]).toMatchObject({ entryDate: '2015-03-15' });
  });

  it("opens on the stored date and writes it in the reader's own format", () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={{ ...editable, entryDate: '2015-03-15' }}
        onDone={() => {}}
      />,
    );
    // The default one; `DateField.test.tsx` holds all four.
    expect(field(/date d'entrée/i).value).toBe('15 mars 2015');
  });

  it('empties the box to take the declaration back, and not to say today', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={{ ...editable, entryDate: '2015-03-15' }}
        onDone={() => {}}
      />,
    );
    await type(field(/date d'entrée/i), '');
    await click(/enregistrer/i);
    expect(patch.mock.calls[0]![1]).toMatchObject({ entryDate: null });
  });

  /**
   * A half-typed date and an empty box both come out of the shared date field as the
   * empty string, which is why this form keeps the raw text: sending null for the
   * first would drop what the reader typed without a word.
   */
  it('refuses a half-typed date rather than taking it for an erasure', async () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/date d'entrée/i), '15/03');
    await click(/enregistrer/i);
    expect(patch).not.toHaveBeenCalled();
    // The refusal prescribes no notation: the box takes all of them.
    expect((await screen.findByRole('alert')).textContent).toContain("n'a pas été comprise");
  });

  it('asks for confirmation before deleting the line', async () => {
    del.mockResolvedValue({ ok: true });
    const onDone = vi.fn();
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={onDone}
      />,
    );
    await click(/supprimer la ligne/i);
    expect(del).not.toHaveBeenCalled();
    // The confirmation says what survives the deletion, which is what a reader
    // hesitating over this button needs to know.
    expect(screen.getByText(/historique de cours/i)).toBeTruthy();
    await click(/^supprimer$/i);
    expect(del).toHaveBeenCalledWith('/accounts/acc-1/holdings/hold-1');
    expect(onDone).toHaveBeenCalled();
  });

  it("shows the server's own sentence when it refuses", async () => {
    patch.mockRejectedValue(
      new ApiError(400, 'Une quantité nulle ne se garde pas : supprimez la ligne'),
    );
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        feesFromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    await type(field(/quantité/i), '2');
    await click(/enregistrer/i);
    expect((await screen.findByRole('alert')).textContent).toContain('supprimez la ligne');
  });
});

/** The dated balances of an account, and the repair of one of them. */
describe('repairing a manual balance', () => {
  const history = [
    { id: 'bal-2', date: '2026-02-28T00:00:00.000Z', balance: '12500.00', currency: 'EUR' },
    { id: 'bal-1', date: '2026-01-31T00:00:00.000Z', balance: '12000.00', currency: 'EUR' },
  ];

  it('shows nothing on an account with no stated balance', async () => {
    get.mockResolvedValue([]);
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {});
    expect(screen.queryByText(/historique des soldes/i)).toBeNull();
  });

  it('lists the balances and corrects the amount of the one picked', async () => {
    get.mockResolvedValue(history);
    patch.mockResolvedValue({});
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    expect(await screen.findByText(/historique des soldes/i)).toBeTruthy();
    await act(async () => {
      screen.getAllByRole('button', { name: /corriger/i })[1]!.click();
    });
    await type(field(/montant/i), '11950,25');
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1/balance/bal-1', {
      balance: '11950.25',
      date: '2026-01-31',
    });
  });

  it('saves the correction when Enter is pressed in a box', async () => {
    get.mockResolvedValue(history);
    patch.mockResolvedValue({});
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /corriger/i }))[1]!.click();
    });
    await type(field(/montant/i), '11950,25');
    // jsdom has no implicit submission: what Enter does is submit the box's own form.
    await act(async () => (field(/montant/i) as HTMLInputElement).form!.requestSubmit());
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1/balance/bal-1', {
      balance: '11950.25',
      date: '2026-01-31',
    });
  });

  it('keeps the focus on Save while the correction is sent', async () => {
    get.mockResolvedValue(history);
    patch.mockReturnValue(new Promise(() => {}));
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /corriger/i }))[1]!.click();
    });
    await click(/enregistrer/i);
    const save = screen.getByRole('button', { name: /enregistrer/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens on the twenty latest balances and offers the older ones', async () => {
    get.mockResolvedValue(
      Array.from({ length: 25 }, (_, i) => ({
        id: `bal-${i}`,
        date: `${2026 - i}-01-31T00:00:00.000Z`,
        balance: '100.00',
        currency: 'EUR',
      })),
    );
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await screen.findByText(/historique des soldes/i);
    const edits = () => screen.getAllByRole('button', { name: /^Corriger le solde/ });
    expect(edits()).toHaveLength(20);
    await click(/^Charger les suivants \(5 restants\)$/);
    expect(edits()).toHaveLength(25);
  });

  it("shows the server's refusal when the date is already taken", async () => {
    get.mockResolvedValue(history);
    patch.mockRejectedValue(new ApiError(409, 'Un solde existe déjà à cette date sur ce compte'));
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /corriger/i }))[1]!.click();
    });
    await click(/enregistrer/i);
    expect((await screen.findByRole('alert')).textContent).toContain('existe déjà');
  });

  // Two rows, two bins, and each one says which balance it would take: the icons carry
  // the date.
  it('names the line in every icon', async () => {
    get.mockResolvedValue(history);
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    const names = (await screen.findAllByRole('button')).map((b) => b.getAttribute('aria-label'));
    expect(names.filter((n) => n?.startsWith('Corriger le solde du '))).toHaveLength(2);
    expect(names.filter((n) => n?.startsWith('Supprimer le solde du '))).toHaveLength(2);
    expect(new Set(names).size).toBe(names.length);
  });

  it('deletes a balance after confirmation and tells the page', async () => {
    get.mockResolvedValue(history);
    del.mockResolvedValue({ ok: true });
    const onChanged = vi.fn();
    wrap(<BalanceHistory accountId="acc-1" onChanged={onChanged} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /^supprimer le solde du /i }))[0]!.click();
    });
    // The bin asks. Nothing is written until the word is read and clicked.
    expect(del).not.toHaveBeenCalled();
    await click(/^supprimer$/i);
    expect(del).toHaveBeenCalledWith('/accounts/acc-1/balance/bal-2');
    expect(onChanged).toHaveBeenCalled();
  });
});
