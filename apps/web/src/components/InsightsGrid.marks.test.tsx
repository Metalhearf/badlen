import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import { WEB_SRC } from '../test/sources';

installLocalStorage();

const { get } = await import('../test/doubles/api');

const i18n = (await import('../i18n')).default;
const { InsightsGrid } = await import('./InsightsGrid');

interface PodiumItem {
  label: string;
  value: string;
  seedKey?: string | null;
}

/** The podium card alone: the other tiles are the subject of the tests beside this one. */
function serve(items: PodiumItem[]) {
  get.mockImplementation((p: string) =>
    Promise.resolve(
      (p.startsWith('/insights')
        ? {
            smicNetMonthly: 1400,
            cards: [
              {
                id: 'top-category',
                title: 'Postes de dépense principaux',
                value: items[0]?.label ?? '',
                detail: '',
                tone: 'neutral',
                items,
              },
            ],
          }
        : p === '/profile'
          ? { risk: { score: 40, byClass: [] }, monthlyExpenses: 0, loanMonthly: 0, situation: {} }
          : p === '/goals'
            ? { cushion: null, goals: [] }
            : p.startsWith('/budget')
              ? { recurring: [] }
              : []) as unknown,
    ),
  );
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InsightsGrid />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** react-query answers a macrotask after the promise, and this screen runs four queries. */
const settled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

/** The lucide drawing on a podium line, by the label beside it. */
function markerOf(label: string): string {
  const line = screen.getByText(label).closest('li');
  return line?.querySelector('svg')?.getAttribute('class') ?? '';
}

beforeEach(async () => {
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the drawing of a podium line', () => {
  it('follows the category through a rename', async () => {
    // The whole point of the key. Under the old table, which was indexed on the displayed
    // name, every one of these three lines drew the fallback: the reader had renamed them,
    // and a rename was enough to lose the drawing until somebody added the new name beside
    // the old one.
    serve([
      { value: '900,00 €', label: 'Maison de famille', seedKey: 'logement' },
      { value: '400,00 €', label: 'Courses et compagnie', seedKey: 'vie-quotidienne' },
      { value: '100,00 €', label: 'Impôts & taxes', seedKey: 'impots-et-taxes' },
    ]);

    mount();
    await settled();

    expect(markerOf('Maison de famille')).toContain('lucide-house');
    expect(markerOf('Courses et compagnie')).toContain('lucide-shopping-cart');
    // Both spellings of the one category answer, because neither is what is read.
    expect(markerOf('Impôts & taxes')).toContain('lucide-receipt');
  });

  it('falls back for a category of the reader and keeps the uncategorised bucket', async () => {
    serve([
      { value: '900,00 €', label: 'Cave à vin', seedKey: null },
      { value: '400,00 €', label: 'Non catégorisé', seedKey: 'uncategorized' },
    ]);

    mount();
    await settled();

    // A category the reader made has no key and no drawing of its own; it is not a failure.
    expect(markerOf('Cave à vin')).toContain('lucide-tag');
    expect(markerOf('Non catégorisé')).toContain('lucide-circle-dashed');
  });

  it('draws one for every family the tree hands out', async () => {
    // The inventory: a family added to the taxonomy has to be given a drawing, and
    // until it is, this line names it. Read from the taxonomy rather than listed again,
    // since a second list of the families is a second thing to keep in step.
    const taxonomy = readFileSync(
      join(WEB_SRC, '../../api/src/categories/default-taxonomy.ts'),
      'utf8',
    );
    const families = [...taxonomy.matchAll(/^ {4}key: '([^']+)',$/gm)].map((m) => m[1]!);
    expect(families.length).toBeGreaterThan(15);

    serve(families.map((seedKey, i) => ({ value: `${i},00 €`, label: seedKey, seedKey })));

    mount();
    await settled();

    expect(families.filter((f) => markerOf(f).includes('lucide-tag'))).toEqual([]);
  });
});
