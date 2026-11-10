import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { post, patch, ApiError } = await import('../../test/doubles/api');
const { AddManualCard } = await import('./AddManualCard');
const { AddObjectCard } = await import('./AddObjectCard');

/**
 * Each card writes the account first and its value after. An outage between the two used
 * to leave the account behind, and the next press of the button wrote a second one.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function wrap(card: ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{card}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const type = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } });

async function submitTwice() {
  const form = document.querySelector('form')!;
  for (let i = 0; i < 2; i += 1) {
    await act(async () => {
      fireEvent.submit(form);
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** The account is written, its balance falls to an outage once, then goes through. */
function outageOnce() {
  let balances = 0;
  post.mockImplementation(async (path: string) => {
    if (path === '/accounts') return { id: 'acc-new' };
    balances += 1;
    if (balances === 1) throw new ApiError(503, 'unreachable');
    return {};
  });
}

describe('an account refused half way', () => {
  it('is finished on the next press, not written twice: a manual account', async () => {
    outageOnce();
    const onDone = vi.fn();
    wrap(<AddManualCard onDone={onDone} presetType="savings" />);
    type('m-name', 'Livret');
    type('m-bal', '100');
    await submitTwice();
    expect(post.mock.calls.filter(([path]) => path === '/accounts')).toHaveLength(1);
    expect(post).toHaveBeenLastCalledWith('/accounts/acc-new/balance', { balance: '100' });
  });

  it('is finished on the next press, not written twice: an object', async () => {
    outageOnce();
    wrap(<AddObjectCard onDone={() => {}} />);
    type('o-name', 'Napoléon');
    type('o-qty', '2');
    type('o-unit', '400');
    await submitTwice();
    expect(post.mock.calls.filter(([path]) => path === '/accounts')).toHaveLength(1);
    expect(patch.mock.calls.every(([path]) => path === '/accounts/acc-new')).toBe(true);
    expect(post).toHaveBeenLastCalledWith('/accounts/acc-new/balance', { balance: '800' });
  });
});
