import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

class FakeApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const get = vi.fn();
const post = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    put: vi.fn(),
    del: (path: string) => del(path),
  },
  ApiError: FakeApiError,
}));

vi.mock('../../lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));

// Imported after the mocks so the component picks them up.
const { AccessTab } = await import('./AccessTab');

const READER = {
  id: 'k1',
  name: 'Notebook',
  prefix: 'bdl_aaa',
  scopes: ['accounts:read', 'transactions:read'],
  expiresAt: null,
  lastUsedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const WRITER = {
  ...READER,
  id: 'k2',
  name: 'Import MCP',
  prefix: 'bdl_bbb',
  scopes: ['accounts:read', 'transactions:write'],
};

const SECRET = 'bdl_ccc_this_is_the_only_time_it_is_readable';

let keys: (typeof READER)[] = [];

/**
 * react-query hands a resolved query to the component through
 * `setTimeout(cb, 0)`, so a render is a macrotask behind the promise and `act`
 * alone leaves the card showing what it showed before the answer. Three ticks and
 * not a poll: this tab holds two queries and a mutation that invalidates one of
 * them, which is three notifications deep at its worst, and a fixed count of ticks
 * costs the same on an idle machine as on a loaded one. A `waitFor` budget is a
 * wall clock, and a wall clock is what makes a gate fail for reasons that have
 * nothing to do with the behaviour it names.
 */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AccessTab />
    </QueryClientProvider>,
  );
}

const click = (el: Element) => act(async () => (el as HTMLElement).click());

const type = (el: Element, value: string) =>
  act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

const label = (key: string) => i18n.t(`settings:${key}`);

describe('the access tab', () => {
  beforeEach(async () => {
    keys = [];
    get.mockReset();
    post.mockReset();
    del.mockReset();
    get.mockImplementation((path: string) =>
      path === '/api-keys' ? Promise.resolve(keys) : Promise.resolve([]),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('says of every key whether it can write, without reading its scopes one by one', async () => {
    keys = [READER, WRITER];
    mount();
    await settle();

    // One summary per key, and they disagree: that is the whole point of the line.
    expect(screen.getAllByText(label('apiKeys.reachRead'))).toHaveLength(1);
    expect(screen.getAllByText(label('apiKeys.reachWrite'))).toHaveLength(1);
  });

  it('shows a freshly created secret once, and never again after it is dismissed', async () => {
    mount();
    await settle();

    await click(screen.getByRole('button', { name: label('apiKeys.new') }));
    await type(screen.getByLabelText(label('apiKeys.nameLabel')), 'Import');
    // The write scopes are offered on this form, so a key that writes is one the
    // reader can actually make here.
    await click(screen.getByRole('checkbox', { name: /Import de transactions/ }));

    post.mockImplementation(() => {
      const made = { ...WRITER, id: 'k3', name: 'Import', key: SECRET };
      keys = [made];
      return Promise.resolve(made);
    });
    await click(screen.getByRole('button', { name: label('apiKeys.create') }));
    await settle();

    expect(screen.getByText(SECRET)).toBeTruthy();
    expect(screen.getByText(label('apiKeys.copyNow'))).toBeTruthy();

    await click(screen.getByRole('button', { name: label('apiKeys.copiedDone') }));
    await settle();
    expect(screen.queryByText(SECRET)).toBeNull();

    // The key itself survived the dismissal; only the secret went.
    expect(
      screen.getByRole('button', {
        name: i18n.t('settings:apiKeys.revokeNamed', { name: 'Import' }),
      }),
    ).toBeTruthy();
  });

  it('revokes the key the button names, and not the one beside it', async () => {
    keys = [READER, WRITER];
    mount();
    await settle();

    del.mockImplementation(() => {
      keys = [READER];
      return Promise.resolve({});
    });
    await click(
      screen.getByRole('button', {
        name: i18n.t('settings:apiKeys.revokeNamed', { name: WRITER.name }),
      }),
    );
    await settle();

    expect(del).toHaveBeenCalledWith(`/api-keys/${WRITER.id}`);
    expect(screen.queryByText(label('apiKeys.reachWrite'))).toBeNull();
    expect(screen.getByText(label('apiKeys.reachRead'))).toBeTruthy();
  });
});
