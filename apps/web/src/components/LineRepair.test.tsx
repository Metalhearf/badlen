import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: FakeApiError,
}));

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
 * decide its quantity is the toggle, and it has its own file: lot-switch.test.tsx.
 */
describe('Corriger une ligne detenue', () => {
  const editable = {
    quantity: '0.123456789012345678',
    costBasis: '15000.00',
    feesTotal: null,
    ter: null,
    worthlessAt: null,
    entryDate: null,
  };

  it('part des valeurs stockees, pas des valeurs affichees', () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={editable}
        onDone={() => {}}
      />,
    );
    expect(field(/quantité/i).value).toBe('0.123456789012345678');
    expect(field(/montant investi/i).value).toBe('15000.00');
    expect(field(/frais payés/i).value).toBe('');
  });

  it('envoie la quantite telle qu elle a ete saisie, sans passer par un nombre', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
      costBasis: '15000.00',
      feesTotal: null,
      ter: null,
      worthless: false,
      entryDate: null,
    });
  });

  it('accepte la virgule du clavier francais et envoie un point', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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

  it('refuse une quantite nulle sans appeler l API', async () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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

  it('vide un champ pour dire inconnu, et non pour dire zero', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
  it('declare la ligne sans valeur, et la remet en vie quand on decoche', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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

  it('part cochee et datee quand la ligne a deja ete declaree', () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
    expect(screen.getByText(/dernier cours connu/)).toBeTruthy();
    expect(screen.getByText(/garde sa date/)).toBeTruthy();
  });

  /**
   * The one field on this form that changes the past rather than the present. It is
   * optional in both directions: left empty the rebuilt history of the line begins the
   * day the line was created, and filled it begins on the day stated, which is how a
   * portfolio held since 2015 and typed in today gets its past back.
   */
  it('renvoie la date d entree telle qu elle a ete saisie, au format ISO', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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

  it('part de la date deja enregistree et la rend au format du lecteur', () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
        heldQuantity="0,1235"
        heldCostBasis="15 000,00 €"
        heldFees="24,00 €"
        editable={{ ...editable, entryDate: '2015-03-15' }}
        onDone={() => {}}
      />,
    );
    expect(field(/date d'entrée/i).value).toBe('15/03/2015');
  });

  it('vide la case pour reprendre la declaration, et non pour dire aujourd hui', async () => {
    patch.mockResolvedValue({});
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
  it('refuse une date a moitie tapee au lieu de la prendre pour un effacement', async () => {
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
    expect((await screen.findByRole('alert')).textContent).toContain('JJ/MM/AAAA');
  });

  it('demande confirmation avant de supprimer la ligne', async () => {
    del.mockResolvedValue({ ok: true });
    const onDone = vi.fn();
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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

  it('montre la phrase du serveur quand il refuse', async () => {
    patch.mockRejectedValue(
      new FakeApiError(400, 'Une quantité nulle ne se garde pas : supprimez la ligne'),
    );
    wrap(
      <HoldingRepairForm
        accountId="acc-1"
        holdingId="hold-1"
        fromLots={false}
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
describe('Corriger un solde manuel', () => {
  const history = [
    { id: 'bal-2', date: '2026-02-28T00:00:00.000Z', balance: '12500.00', currency: 'EUR' },
    { id: 'bal-1', date: '2026-01-31T00:00:00.000Z', balance: '12000.00', currency: 'EUR' },
  ];

  it('ne montre rien sur un compte sans solde saisi', async () => {
    get.mockResolvedValue([]);
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {});
    expect(screen.queryByText(/historique des soldes/i)).toBeNull();
  });

  it('liste les soldes et corrige le montant de celui qu on choisit', async () => {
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

  it('montre le refus du serveur quand la date est deja prise', async () => {
    get.mockResolvedValue(history);
    patch.mockRejectedValue(
      new FakeApiError(409, 'Un solde existe déjà à cette date sur ce compte'),
    );
    wrap(<BalanceHistory accountId="acc-1" onChanged={() => {}} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /corriger/i }))[1]!.click();
    });
    await click(/enregistrer/i);
    expect((await screen.findByRole('alert')).textContent).toContain('existe déjà');
  });

  it('supprime un solde et previent la page', async () => {
    get.mockResolvedValue(history);
    del.mockResolvedValue({ ok: true });
    const onChanged = vi.fn();
    wrap(<BalanceHistory accountId="acc-1" onChanged={onChanged} />);
    await act(async () => {
      (await screen.findAllByRole('button', { name: /supprimer/i }))[0]!.click();
    });
    expect(del).toHaveBeenCalledWith('/accounts/acc-1/balance/bal-2');
    expect(onChanged).toHaveBeenCalled();
  });
});
