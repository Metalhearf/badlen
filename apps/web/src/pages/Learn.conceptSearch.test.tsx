import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';

installLocalStorage();
installMatchMedia();

const { get } = await import('../test/doubles/api');
get.mockImplementation((path: string) =>
  Promise.resolve(path.startsWith('/achievements') ? achievementsFixture([]) : {}),
);
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));
const { Learn } = await import('./Learn');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
  await i18n.loadNamespaces('learn');
});
afterEach(cleanup);

// What a search found is said on screen only; a screen reader has to be told as well.
it('announces what a concept search found, and that it found nothing', async () => {
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/apprendre/concepts']}>
          <Routes>
            <Route path="/apprendre/*" element={<Learn />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  const box = screen.getByRole('searchbox');
  await act(async () => fireEvent.change(box, { target: { value: 'taux' } }));
  expect(screen.getByRole('status').textContent).toMatch(/\d/);
  await act(async () => fireEvent.change(box, { target: { value: 'zzqxw' } }));
  expect(screen.getByRole('status').textContent).toContain('zzqxw');
});
