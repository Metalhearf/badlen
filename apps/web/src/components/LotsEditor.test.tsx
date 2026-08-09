import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const post = vi.fn();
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
    get: vi.fn(),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: FakeApiError,
}));

const { LotsEditor } = await import('./LotsEditor');
type Lot = Parameters<typeof LotsEditor>[0]['lots'][number];

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

async function type(label: RegExp, value: string) {
  const { fireEvent } = await import('@testing-library/react');
  fireEvent.change(field(label), { target: { value } });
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

/** A lot as the answer carries it: rounded numbers to show, stored strings to edit from. */
function lot(over: Partial<Lot> & { id: string }): Lot {
  return {
    date: '2026-03-02',
    type: 'buy',
    quantity: 5,
    unitPrice: 400,
    amount: 2000,
    fee: null,
    perfSince: null,
    editable: { quantity: '5', unitPrice: '400', fee: null },
    ...over,
  };
}

/**
 * The table that types the dated lots of a line.
 *
 * One table for the three gestures, because the lot history was already shown here and a
 * second table beside it for editing would be two lists of the same rows drifting apart.
 * What is proved below is that each gesture reaches its own route with the values as they
 * were typed, that a long list is paged rather than truncated, and that a refusal from the
 * API is shown where the reader is looking rather than swallowed.
 */
describe('Le tableau des lots', () => {
  it('affiche chaque lot avec sa date, son sens, sa quantite et son prix', () => {
    wrap(
      <LotsEditor
        holdingId="hold-1"
        lots={[lot({ id: 'l1' }), lot({ id: 'l2', date: '2026-04-02', type: 'sell', fee: 1.5 })]}
      />,
    );
    const rows = screen.getAllByRole('row');
    // A header and two lots, newest first: a correction is almost always to a recent lot.
    expect(rows).toHaveLength(3);
    // The reader's own date format, which defaults to the locale's rather than to the
    // pattern the input asks for.
    expect(rows[1]!.textContent).toMatch(/02 avr\.? 2026/);
    expect(rows[1]!.textContent).toContain('Vente');
    expect(rows[2]!.textContent).toMatch(/02 mars 2026/);
    expect(rows[2]!.textContent).toContain('Achat');
  });

  it('dit ce qu il faut faire quand la ligne ne porte aucun lot', () => {
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    expect(screen.getByText(/Ajoutez-en un ci-dessous/)).toBeTruthy();
  });

  it('pagine au lieu de tout dérouler, et la page suivante montre les plus anciens', async () => {
    // Nine lots against a page of eight: a line bought monthly for ten years carries a
    // hundred and twenty, and the reader who opens this is looking for one of them.
    const many = Array.from({ length: 9 }, (_, i) =>
      lot({ id: `l${i}`, date: `2026-0${(i % 9) + 1}-02` }),
    );
    wrap(<LotsEditor holdingId="hold-1" lots={many} />);
    expect(screen.getAllByRole('row')).toHaveLength(9); // header + eight lots
    expect(screen.getByText('Page 1 sur 2')).toBeTruthy();
    await click(/suivant/i);
    expect(screen.getAllByRole('row')).toHaveLength(2); // header + the ninth
    expect(screen.getByText('Page 2 sur 2')).toBeTruthy();
  });

  it('ajoute un lot avec les valeurs telles qu elles ont ete tapees', async () => {
    post.mockResolvedValue({ id: 'new' });
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02/2026');
    await type(/qté/i, '2.5');
    await type(/prix unit/i, '380.40');
    await type(/frais/i, '1.90');
    await click(/ajouter le lot/i);
    expect(post).toHaveBeenCalledWith('/positions/hold-1/lots', {
      date: '2026-02-14',
      side: 'buy',
      quantity: '2.5',
      unitPrice: '380.40',
      fee: '1.90',
    });
  });

  it('accepte la virgule du clavier francais et envoie un point', async () => {
    post.mockResolvedValue({ id: 'new' });
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02/2026');
    await type(/qté/i, '2,5');
    await type(/prix unit/i, '380,40');
    await click(/ajouter le lot/i);
    expect(post).toHaveBeenCalledWith(
      '/positions/hold-1/lots',
      expect.objectContaining({ quantity: '2.5', unitPrice: '380.40', fee: null }),
    );
  });

  it('refuse une date incomplete sans rien envoyer', async () => {
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02');
    await type(/qté/i, '1');
    await type(/prix unit/i, '400');
    await click(/ajouter le lot/i);
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/JJ\/MM\/AAAA/);
  });

  it('refuse une quantite nulle sans rien envoyer', async () => {
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02/2026');
    await type(/qté/i, '0');
    await type(/prix unit/i, '400');
    await click(/ajouter le lot/i);
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('accepte un prix unitaire nul: une attribution gratuite a coute zero', async () => {
    post.mockResolvedValue({ id: 'new' });
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02/2026');
    await type(/qté/i, '3');
    await type(/prix unit/i, '0');
    await click(/ajouter le lot/i);
    expect(post).toHaveBeenCalledWith(
      '/positions/hold-1/lots',
      expect.objectContaining({ unitPrice: '0' }),
    );
  });

  it('prefill le formulaire avec les valeurs stockees du lot a corriger', async () => {
    wrap(
      <LotsEditor
        holdingId="hold-1"
        lots={[
          lot({
            id: 'l1',
            quantity: 0.123_456_79,
            editable: { quantity: '0.12345679', unitPrice: '58000.12', fee: '2.00' },
          }),
        ]}
      />,
    );
    await click(/corriger/i);
    // The stored strings, not the rounded display: a form filled from the display would
    // round the lot every time somebody opened it and saved it back unchanged.
    expect(field(/qté/i).value).toBe('0.12345679');
    expect(field(/prix unit/i).value).toBe('58000.12');
    expect(field(/frais/i).value).toBe('2.00');
    expect(screen.getByText('Corriger ce lot')).toBeTruthy();
  });

  it('corrige le lot sur sa propre route, et sait revenir a l ajout', async () => {
    patch.mockResolvedValue({ id: 'l1' });
    wrap(<LotsEditor holdingId="hold-1" lots={[lot({ id: 'l1' })]} />);
    await click(/corriger/i);
    await type(/qté/i, '6');
    await click(/^enregistrer$/i);
    expect(patch).toHaveBeenCalledWith(
      '/positions/hold-1/lots/l1',
      expect.objectContaining({ quantity: '6', side: 'buy', date: '2026-03-02' }),
    );
    // The form is an addition again, empty, so the next thing typed is not a correction
    // of the lot that was just saved.
    expect(screen.getByText('Ajouter un lot')).toBeTruthy();
    expect(field(/qté/i).value).toBe('');
  });

  it('efface les frais d un lot en videant la case', async () => {
    patch.mockResolvedValue({ id: 'l1' });
    wrap(
      <LotsEditor
        holdingId="hold-1"
        lots={[
          lot({ id: 'l1', fee: 2, editable: { quantity: '5', unitPrice: '400', fee: '2.00' } }),
        ]}
      />,
    );
    await click(/corriger/i);
    await type(/frais/i, '');
    await click(/^enregistrer$/i);
    expect(patch).toHaveBeenCalledWith(
      '/positions/hold-1/lots/l1',
      expect.objectContaining({ fee: null }),
    );
  });

  // The bin names its own lot, and the answer it asks for is the word spelt out: an
  // unlabelled glyph that deleted on the first click would say less than the link it
  // replaced.
  it('demande confirmation avant de supprimer un lot', async () => {
    del.mockResolvedValue({ ok: true });
    wrap(<LotsEditor holdingId="hold-1" lots={[lot({ id: 'l1' })]} />);
    await click(/^supprimer le lot du /i);
    expect(del).not.toHaveBeenCalled();
    await click(/^supprimer$/i);
    expect(del).toHaveBeenCalledWith('/positions/hold-1/lots/l1');
  });

  it('montre le refus de l API la ou le lecteur regarde', async () => {
    post.mockRejectedValue(new FakeApiError(400, 'Ces lots vendraient plus que ce que la ligne'));
    wrap(<LotsEditor holdingId="hold-1" lots={[]} />);
    await type(/^date$/i, '14/02/2026');
    await type(/qté/i, '5');
    await type(/prix unit/i, '400');
    await click(/ajouter le lot/i);
    expect(screen.getByRole('alert').textContent).toContain('Ces lots vendraient plus');
  });

  it('additionne les frais des lots au-dessus du tableau', () => {
    wrap(
      <LotsEditor
        holdingId="hold-1"
        lots={[lot({ id: 'l1', fee: 1.9 }), lot({ id: 'l2', fee: 2.1 })]}
      />,
    );
    expect(screen.getByText(/Frais des lots/).textContent?.replace(/\s/g, ' ')).toContain('4,00');
  });
});
