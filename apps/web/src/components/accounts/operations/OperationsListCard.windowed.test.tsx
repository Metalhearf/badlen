// /operations drew its 200 loaded rows as about 8,000 nodes and froze a phone (screen audit):
// a long list draws only the rows near the screen. The counts a screen reader reads stay whole,
// since accessibility is never traded for speed here.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { TxRow } from '../../../lib/movements';
import recorded from '../../ghost/fixtures/transactions.json';
import { OperationsListCard } from './OperationsListCard';
import '../../../i18n';

afterEach(cleanup);

const noop = () => {};
/** The demonstration account's recorded operations, repeated to the length asked. */
const rowsOf = (n: number): TxRow[] =>
  Array.from({ length: n }, (_, i) => ({
    ...recorded.transactions.rows[i % recorded.transactions.rows.length]!,
    id: `tx-${i}`,
  }));

let renders = 0;

function card(rows: TxRow[], noting: string | null = null) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      {/* A box's scroll is restored by history key, so each render gets a key of its own. */}
      <MemoryRouter initialEntries={[{ pathname: '/operations', key: `render-${++renders}` }]}>
        <OperationsListCard
          rows={rows}
          total={rows.length}
          searching={false}
          categories={[]}
          actions={{
            onCategory: noop,
            onNote: noop,
            onNoteClose: noop,
            onNoteSaved: noop,
            onEdit: noop,
            onDelete: noop,
            savingCategory: new Map(),
            noting,
            archived: new Set(),
          }}
          onCategorized={noop}
          hasNextPage={false}
          loadingMore={false}
          loadMoreFailed={false}
          onLoadMore={noop}
          sort={{ key: 'date', dir: 'desc' }}
          onSort={noop}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const drawnRows = (c: ReturnType<typeof card>) => [
  ...c.container.querySelectorAll<HTMLElement>('tbody tr:not([aria-hidden])'),
];
const spacers = (c: ReturnType<typeof card>) => [
  ...c.container.querySelectorAll<HTMLElement>('tbody tr[aria-hidden]'),
];
const box = (c: ReturnType<typeof card>) =>
  c.container.querySelector<HTMLElement>('.max-h-\\[32rem\\]')!;

/** jsdom lays nothing out: the box holds whatever scrollTop it is given. */
function scrollBox(c: ReturnType<typeof card>, top: number) {
  Object.defineProperty(box(c), 'scrollTop', { configurable: true, writable: true, value: top });
  fireEvent.scroll(box(c));
}

describe('the operations table', () => {
  it('draws every row of a short list', () => {
    expect(drawnRows(card(rowsOf(40)))).toHaveLength(40);
  });

  it('draws the first rows of 200, the rest as one spacer, and says there are 200', () => {
    const c = card(rowsOf(200));
    const rows = drawnRows(c);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.length).toBeLessThan(40);
    expect(rows[0]!.textContent).toContain('Abonnement transports');
    expect(spacers(c)).toHaveLength(1);
    expect(spacers(c)[0]!.style.height).not.toBe('');
    // The header row is row 1.
    expect(c.container.querySelector('table')!.getAttribute('aria-rowcount')).toBe('201');
    expect(rows[0]!.getAttribute('aria-rowindex')).toBe('2');
  });

  it('draws the rows further down once the box is scrolled there', () => {
    const c = card(rowsOf(200));
    scrollBox(c, 72 * 100);
    const rows = drawnRows(c);
    expect(rows.length).toBeLessThan(40);
    const first = Number(rows[0]!.getAttribute('aria-rowindex'));
    expect(first).toBeGreaterThan(80);
    expect(first).toBeLessThan(102);
    expect(spacers(c)).toHaveLength(2);
  });

  it('keeps a row whose note is open drawn, alone, wherever the box is scrolled', () => {
    const c = card(rowsOf(200), 'tx-0');
    scrollBox(c, 72 * 150);
    const rows = drawnRows(c);
    expect(rows[0]!.getAttribute('aria-rowindex')).toBe('2');
    expect(rows.length).toBeLessThan(40);
  });

  it('keeps the row holding the focus drawn when the box scrolls away from it', () => {
    const c = card(rowsOf(200));
    const button = drawnRows(c)[2]!.querySelector('button')!;
    act(() => button.focus());
    scrollBox(c, 72 * 150);
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(drawnRows(c).length).toBeLessThan(40);
  });
});

describe('the operations records on a phone', () => {
  const wide = window.innerWidth;
  afterEach(() => {
    window.innerWidth = wide;
  });
  function phone(rows: TxRow[]) {
    window.innerWidth = 390;
    return card(rows);
  }
  const records = (c: ReturnType<typeof card>) => [
    ...c.container.querySelectorAll<HTMLElement>('ul[aria-label] > li:not([aria-hidden])'),
  ];

  it('draws the first records of 200 and gives each its place among 200', () => {
    const c = phone(rowsOf(200));
    const drawn = records(c);
    expect(drawn.length).toBeGreaterThan(10);
    expect(drawn.length).toBeLessThan(40);
    expect(drawn[0]!.getAttribute('aria-posinset')).toBe('1');
    expect(drawn[0]!.getAttribute('aria-setsize')).toBe('200');
  });

  it('draws the records further down once the page is scrolled there', () => {
    const c = phone(rowsOf(200));
    const list = c.container.querySelector('ul[aria-label]')!.parentElement!;
    list.getBoundingClientRect = () => ({ top: -72 * 100 }) as DOMRect;
    fireEvent.scroll(window);
    const first = Number(records(c)[0]!.getAttribute('aria-posinset'));
    expect(first).toBeGreaterThan(80);
    expect(first).toBeLessThan(102);
  });
});
