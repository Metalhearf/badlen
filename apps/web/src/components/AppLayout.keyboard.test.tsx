import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';

installLocalStorage();

const { get } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));

beforeEach(async () => {
  await i18n.changeLanguage('en');
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/achievements') ? achievementsFixture([]) : {}),
  );
});
afterEach(cleanup);

async function mount() {
  installMatchMedia(false);
  const { AppLayout } = await import('./AppLayout');
  const { ThemeProvider } = await import('../theme/ThemeProvider');
  const { PrivacyProvider } = await import('../lib/privacy');
  const { queryClient } = await import('../lib/queryClient');
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<p>page</p>} />
                </Route>
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('the skip link', () => {
  it('is the first stop, and lands on the page past the navigation', async () => {
    await mount();
    const first = document.querySelector<HTMLElement>('a[href], button');
    expect(first?.textContent).toBe('Skip to content');
    await act(async () => fireEvent.click(first!));
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});

// It covers the page, so it owes the keyboard what a dialog does.
describe('the navigation drawer', () => {
  it('takes focus, closes on Escape and hands focus back to its button', async () => {
    await mount();
    const opener = screen.getByRole('button', { name: 'Open menu' });
    opener.focus();
    await act(async () => fireEvent.click(opener));

    const drawer = screen.getByRole('dialog', { name: 'Menu' });
    expect(drawer.contains(document.activeElement)).toBe(true);

    await act(async () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes when a finger pushes it to the left, and stays for a scroll', async () => {
    await mount();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open menu' })));
    const panel = screen.getByRole('dialog', { name: 'Menu' }).querySelector('aside')!;
    const swipe = async (dx: number, dy: number) => {
      fireEvent.pointerDown(panel, { clientX: 200, clientY: 300 });
      fireEvent.pointerMove(panel, { clientX: 200 + dx, clientY: 300 + dy });
      await act(async () => fireEvent.pointerUp(panel, { clientX: 200 + dx, clientY: 300 + dy }));
    };

    await swipe(-4, 60);
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeTruthy();
    await swipe(-120, 0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
