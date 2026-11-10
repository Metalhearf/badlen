import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { OperationsListCard } from './OperationsListCard';

// jsdom lays nothing out, so its scrollTop is always 0: give each box a value to hold.
beforeAll(() => {
  const held = new WeakMap<Element, number>();
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return held.get(this) ?? 0;
    },
    set(this: Element, v: number) {
      held.set(this, v);
    },
  });
});

afterEach(cleanup);

const noop = () => {};

function List() {
  const navigate = useNavigate();
  return (
    <>
      <OperationsListCard
        rows={[]}
        total={0}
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
          noting: null,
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
      <button onClick={() => navigate('/budget')}>away</button>
    </>
  );
}

function Elsewhere() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate('/operations')}>link</button>
    </>
  );
}

const box = () => document.querySelector<HTMLElement>('.max-h-\\[32rem\\]')!;

function app() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/operations']}>
        <Routes>
          <Route path="/operations" element={<List />} />
          <Route path="/budget" element={<Elsewhere />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function scrollAndLeave() {
  box().scrollTop = 4000;
  fireEvent.scroll(box());
  await act(async () => screen.getByText('away').click());
}

// The list scrolls inside its own box, which the browser does not restore: it was back at the
// top after Back, with all its rows still loaded under it.
describe('the operations list', () => {
  it('is where the reader left it after Back', async () => {
    app();
    await scrollAndLeave();
    await act(async () => screen.getByText('back').click());

    expect(box().scrollTop).toBe(4000);
  });

  it('starts at the top on a fresh visit to the same address', async () => {
    app();
    await scrollAndLeave();
    await act(async () => screen.getByText('link').click());

    expect(box().scrollTop).toBe(0);
  });
});
