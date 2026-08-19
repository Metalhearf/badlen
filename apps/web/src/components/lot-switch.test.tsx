import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const patch = vi.fn();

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
    get: vi.fn(),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { HoldingRepairForm } = await import('./HoldingRepairForm');

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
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

const editable = {
  quantity: '10',
  costBasis: '4000.00',
  feesTotal: '9.90',
  ter: null,
  worthlessAt: null,
  entryDate: null,
};

/**
 * The form in one of its states, and there are two switches rather than one: the lots
 * decide the quantity and the amount as soon as one lot exists, and they decide the fees
 * only once one of them states a fee. `feesFromLots` defaults to `fromLots` because that
 * is the ordinary case of a portfolio typed lot by lot in this screen; the case where the
 * two differ is a fee-less import, and it has cases of its own below.
 */
function form(fromLots: boolean, feesFromLots = fromLots) {
  return wrap(
    <HoldingRepairForm
      accountId="acc-1"
      holdingId="hold-1"
      editable={editable}
      feesFromLots={feesFromLots}
      fromLots={fromLots}
      heldQuantity="12"
      heldCostBasis="22 978,36 €"
      heldFees="24,00 €"
      onDone={() => {}}
    />,
  );
}

/**
 * The switch, on screen.
 *
 * A held line can be held in two quantities: the one the reader typed, and the sum of the
 * dated lots they recorded. The lots decide as soon as there is one, which means the
 * quantity of a line stops being a value somebody types and becomes a value somebody
 * computes — and the reader has to be told that at the moment it happens. A figure that
 * changes on its own is the thing this exists to prevent.
 *
 * So it is said twice, in two states: before the first lot, where the change is still
 * ahead and the warning is the point, and after it, where the field is gone and the
 * question is where that number comes from and what became of the one that was typed.
 */
describe('Avant le premier lot, l ecran annonce la bascule', () => {
  it('previent que la quantite et le montant cesseront d etre saisis', () => {
    // La phrase elle-même, et ses quatre clauses. Où elle est rendue est tenu ailleurs :
    // le formulaire qui enregistre un ordre la porte tant que les lots ne décident pas
    // encore de la ligne (`accounts/OrderRecording.test.tsx`), et cette moitié-ci existe
    // pour que la phrase ne perde aucune de ses quatre clauses en étant réécrite.
    const said = i18n.t('wealth:positions.lotEdit.firstLotSwitch', { quantity: '10' });
    expect(said).toContain('10');
    expect(said).toMatch(/montant investi/);
    // And what happens to what they typed, in the same breath: it is kept, and it comes
    // back. Without that sentence the warning reads as a threat to their data.
    expect(said).toMatch(/conservée/);
    expect(said).toMatch(/si vous supprimez tous les lots/);
  });

  it('et la quantite reste un champ que l on saisit', async () => {
    patch.mockResolvedValue({});
    form(false);
    const field = screen.getByLabelText(/quantité/i) as HTMLInputElement;
    expect(field.value).toBe('10');
    await click(/enregistrer/i);
    // The quantity travels, as it always has on a line with no lot.
    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-1/holdings/hold-1',
      expect.objectContaining({ quantity: '10' }),
    );
  });

  it('et les frais aussi restent un champ, tant qu aucun lot n existe', async () => {
    // The third figure the lots take over. Without one, the amount typed on the line is
    // what every total reads, and it is corrected here as it always was.
    patch.mockResolvedValue({});
    form(false);
    expect((screen.getByLabelText(/frais payés/i) as HTMLInputElement).value).toBe('9.90');
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-1/holdings/hold-1',
      expect.objectContaining({ feesTotal: '9.90' }),
    );
  });
});

describe('Des qu un lot existe, l ecran dit d ou vient la quantite', () => {
  it('montre les trois valeurs deduites au lieu d offrir des cases', () => {
    form(true);
    // No boxes: writing in any would land in a column nothing reads, and the API refuses
    // all three outright. A field over a value that has no effect is the trap this replaces.
    expect(screen.queryByLabelText(/quantité/i)).toBeNull();
    expect(screen.queryByLabelText(/montant investi/i)).toBeNull();
    expect(screen.queryByLabelText(/frais payés/i)).toBeNull();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('22 978,36 €')).toBeTruthy();
    expect(screen.getByText('24,00 €')).toBeTruthy();
    expect(screen.getByText(/Déduite des lots datés de cette ligne/)).toBeTruthy();
    expect(screen.getByText(/coût moyen des unités encore détenues/)).toBeTruthy();
    expect(screen.getByText(/somme des frais de chaque ordre/)).toBeTruthy();
  });

  it('montre les valeurs saisies, conservees, et dit quand elles reviendront', () => {
    form(true);
    const keptQty = screen.getByText(/Votre quantité saisie/);
    expect(keptQty.textContent).toContain('10');
    expect(keptQty.textContent).toMatch(/si vous supprimez tous les lots/);
    const keptAmount = screen.getByText(/Votre montant saisi/);
    expect(keptAmount.textContent).toContain('4000.00');
    expect(keptAmount.textContent).toMatch(/si vous supprimez tous les lots/);
    const keptFees = screen.getByText(/Vos frais saisis/);
    expect(keptFees.textContent).toContain('9.90');
    expect(keptFees.textContent).toMatch(/aucun lot ne porte de frais/);
  });

  it('n envoie plus ni quantite ni frais, et laisse corriger le reste de la ligne', async () => {
    patch.mockResolvedValue({});
    form(true);
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledTimes(1);
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    // Omitted rather than sent: the API answers 400 to any of the three on such a line. A
    // reader correcting the fund's charges must not be stopped by fields they never saw.
    expect('quantity' in body).toBe(false);
    expect('costBasis' in body).toBe(false);
    expect('feesTotal' in body).toBe(false);
    expect(body.ter).toBeNull();
  });

  it('ne refuse pas la sauvegarde a cause de la quantite qu il n affiche plus', async () => {
    // The client-side shape checks must not run whatever the state: on a line whose lots
    // decide those two figures the boxes are gone and there is nothing to check, so a
    // correction to the fees alone has to go through.
    patch.mockResolvedValue({});
    form(true);
    await click(/enregistrer/i);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/**
 * The state of an imported line, which is the state most lines of a real portfolio are in.
 *
 * A broker export names the order, the quantity and the amount, and very often no fee at
 * all. The lots then decide what the line holds and what it cost while saying nothing
 * about brokerage, so the typed amount is the only fee figure anybody has and it stays a
 * field. Locked on the quantity's own switch, this form showed a dash where the reader had
 * typed the one number the fees page had to read, and offered no way of correcting it.
 */
describe('Des lots muets sur les frais laissent le champ des frais', () => {
  it('garde la case des frais alors que la quantite est deja deduite', () => {
    form(true, false);
    expect(screen.queryByLabelText(/quantité/i)).toBeNull();
    expect(screen.queryByLabelText(/montant investi/i)).toBeNull();
    const fees = screen.getByLabelText(/frais payés/i) as HTMLInputElement;
    expect(fees.value).toBe('9.90');
    // And no sentence claiming the lots answered about a figure they never mentioned.
    expect(screen.queryByText(/somme des frais de chaque ordre/)).toBeNull();
  });

  it('envoie les frais corriges sans envoyer la quantite ni le montant', async () => {
    patch.mockResolvedValue({});
    form(true, false);
    await click(/enregistrer/i);
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    expect(body.feesTotal).toBe('9.90');
    expect('quantity' in body).toBe(false);
    expect('costBasis' in body).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
