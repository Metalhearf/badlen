import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { patch } = await import('../test/doubles/api');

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
function form(fromLots: boolean, feesFromLots = fromLots, heldFees: string | null = '24,00 €') {
  return wrap(
    <HoldingRepairForm
      accountId="acc-1"
      holdingId="hold-1"
      editable={editable}
      feesFromLots={feesFromLots}
      fromLots={fromLots}
      heldQuantity="12"
      heldCostBasis="22 978,36 €"
      heldFees={heldFees}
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
 * computes, and the reader has to be told that at the moment it happens. A figure that
 * changes on its own is the thing this exists to prevent.
 *
 * So it is said twice, in two states: before the first lot, where the change is still
 * ahead and the warning is the point, and after it, where the field is gone and the
 * question is where that number comes from and what became of the one that was typed.
 */
describe('before the first lot, the screen announces the switch', () => {
  it('warns that the quantity and the amount will stop being typed', () => {
    // The sentence itself, and its four clauses. Where it is rendered is held elsewhere
    // (`accounts/OrderRecording.test.tsx`); this half exists so the sentence loses none of
    // its four clauses on being reworded.
    const said = i18n.t('wealth:positions.lotEdit.firstLotSwitch', { quantity: '10' });
    expect(said).toContain('10');
    expect(said).toMatch(/montant investi/);
    // And what happens to what they typed, in the same breath: it is kept, and it comes
    // back. Without that sentence the warning reads as a threat to their data.
    // And what became of what they typed is one mark away, in the same breath.
    const why = i18n.t('wealth:positions.lotEdit.firstLotSwitchWhy');
    expect(why).toMatch(/conservées/);
    expect(why).toMatch(/si vous supprimez tous les lots/);
  });

  it('and the quantity stays a field to type in', async () => {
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

  it('and the fees stay a field too, while no lot exists', async () => {
    // The third figure the lots take over. Without one, the amount typed on the line is
    // what every total reads, and it is corrected here as it always was.
    patch.mockResolvedValue({});
    form(false);
    expect((screen.getByLabelText(/frais payés/i) as HTMLInputElement).value).toBe('9,90');
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-1/holdings/hold-1',
      expect.objectContaining({ feesTotal: '9.90' }),
    );
  });
});

describe('once a lot exists, the screen says where the quantity comes from', () => {
  it('shows the three derived values instead of offering boxes', () => {
    form(true);
    // No boxes: writing in any would land in a column nothing reads, and the API refuses
    // all three outright. A field over a value that has no effect is the trap this replaces.
    expect(screen.queryByRole('textbox', { name: /quantité/i })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /montant investi/i })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /frais payés/i })).toBeNull();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('22 978,36 €')).toBeTruthy();
    expect(screen.getByText('24,00 €')).toBeTruthy();
    // Where each figure comes from is behind the mark beside its name.
    expect(screen.getByLabelText(/Déduite des lots datés de cette ligne/)).toBeTruthy();
    expect(screen.getByLabelText(/prix de revient moyen des parts encore détenues/)).toBeTruthy();
    expect(screen.getByLabelText(/somme des frais de chaque ordre/)).toBeTruthy();
  });

  it('shows the typed values, kept, and says when they will come back', () => {
    form(true);
    const keptQty = screen
      .getByLabelText(/La quantité que vous avez saisie/)
      .getAttribute('aria-label')!;
    expect(keptQty).toContain('10');
    expect(keptQty).toMatch(/si vous supprimez tous les lots/);
    const keptAmount = screen
      .getByLabelText(/Le montant que vous avez saisi/)
      .getAttribute('aria-label')!;
    expect(keptAmount).toContain('4000.00');
    expect(keptAmount).toMatch(/si vous supprimez tous les lots/);
    const keptFees = screen
      .getByLabelText(/Les frais que vous avez saisis/)
      .getAttribute('aria-label')!;
    expect(keptFees).toContain('9.90');
    expect(keptFees).toMatch(/aucun lot n'en indique/);
  });

  it('sends neither quantity nor fees, and leaves the rest of the line correctable', async () => {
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

  it('does not refuse the save over a quantity it no longer shows', async () => {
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
describe('lots that say nothing about fees leave the fees field', () => {
  it('keeps the fees box while the quantity is already derived', () => {
    form(true, false);
    expect(screen.queryByRole('textbox', { name: /quantité/i })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /montant investi/i })).toBeNull();
    const fees = screen.getByLabelText(/frais payés/i) as HTMLInputElement;
    expect(fees.value).toBe('9,90');
    // And no sentence claiming the lots answered about a figure they never mentioned.
    expect(screen.queryByLabelText(/somme des frais de chaque ordre/)).toBeNull();
  });

  it('sends the corrected fees without sending the quantity or the amount', async () => {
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

/**
 * The third state, where the orders state a fee and the line still cannot be answered.
 *
 * One new order typed with its brokerage onto a line whose older lots carry none: the lots
 * know what one order cost and nothing says what the others did, and the typed total is
 * cumulative over a history nothing dates. The API answers no figure there (`heldFees`),
 * and it refuses a typed one, so the box stays away and the dash has to say why it is a
 * dash rather than read as a figure that went missing.
 */
describe('orders stating a fee in part say so instead of showing a total', () => {
  it('shows a dash, and the sentence that explains it', () => {
    form(true, true, null);
    expect(screen.queryByRole('textbox', { name: /frais payés/i })).toBeNull();
    expect(screen.queryByLabelText(/somme des frais de chaque ordre/)).toBeNull();
    expect(screen.getByLabelText(/ne peut pas être établi/)).toBeTruthy();
    expect(screen.getByLabelText(/sur chaque ordre, ou sur aucun/)).toBeTruthy();
  });

  it('and still keeps the typed amount visible underneath', () => {
    form(true, true, null);
    const kept = screen
      .getByLabelText(/Les frais que vous avez saisis/)
      .getAttribute('aria-label')!;
    expect(kept).toContain('9.90');
  });
});
