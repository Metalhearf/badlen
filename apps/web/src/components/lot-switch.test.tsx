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
const { LotsEditor } = await import('./LotsEditor');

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
  feesTotal: null,
  ter: null,
  worthlessAt: null,
  entryDate: null,
};

function form(quantityFromLots: boolean) {
  return wrap(
    <HoldingRepairForm
      accountId="acc-1"
      holdingId="hold-1"
      editable={editable}
      quantityFromLots={quantityFromLots}
      heldQuantity="12"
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
  it('previent que la quantite cessera d etre saisie', () => {
    wrap(
      <LotsEditor
        holdingId="hold-1"
        lots={[]}
        notice={<p>{i18n.t('wealth:positions.lotEdit.firstLotSwitch', { quantity: '10' })}</p>}
      />,
    );
    const said = screen.getByText(/Dès votre premier lot/);
    expect(said.textContent).toContain('10');
    // And what happens to what they typed, in the same breath: it is kept, and it comes
    // back. Without that sentence the warning reads as a threat to their data.
    expect(said.textContent).toMatch(/conservée/);
    expect(said.textContent).toMatch(/si vous supprimez tous les lots/);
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
});

describe('Des qu un lot existe, l ecran dit d ou vient la quantite', () => {
  it('montre la quantite deduite au lieu d offrir une case', () => {
    form(true);
    // No box: writing in it would land in a column nothing reads, and the API refuses it
    // for that reason. A field over a value that has no effect is the trap this replaces.
    expect(screen.queryByLabelText(/quantité/i)).toBeNull();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText(/Déduite des lots datés de cette ligne/)).toBeTruthy();
    expect(screen.getByText(/Corrigez le lot concerné/)).toBeTruthy();
  });

  it('montre la quantite saisie, conservee, et dit quand elle reviendra', () => {
    form(true);
    const kept = screen.getByText(/Votre quantité saisie/);
    expect(kept.textContent).toContain('10');
    expect(kept.textContent).toMatch(/si vous supprimez tous les lots/);
  });

  it('n envoie plus de quantite, et laisse corriger le reste de la ligne', async () => {
    patch.mockResolvedValue({});
    form(true);
    await click(/enregistrer/i);
    expect(patch).toHaveBeenCalledTimes(1);
    const body = patch.mock.calls[0]![1] as Record<string, unknown>;
    // Omitted rather than sent: the API answers 400 to a quantity on such a line, and a
    // reader correcting the amount invested must not be stopped by a field they never saw.
    expect('quantity' in body).toBe(false);
    expect(body.costBasis).toBe('4000.00');
  });

  it('ne refuse pas la sauvegarde a cause de la quantite qu il n affiche plus', async () => {
    // The client-side shape check on the quantity used to run whatever the state: on a
    // line whose lots decide it, the box is gone and there is nothing to check, so a
    // correction to the TER alone has to go through.
    patch.mockResolvedValue({});
    form(true);
    await click(/enregistrer/i);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
