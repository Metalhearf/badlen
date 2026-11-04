import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { get } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', role: 'admin', isDemo: false } }));
const { Settings } = await import('./Settings');

const label = (key: string) => i18n.t(`settings:${key}`);
let root: HTMLElement;

async function mount(at: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/reglages/*" element={<Settings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ).container;
  await act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });
}

describe('the settings section picker on a phone', () => {
  beforeEach(async () => {
    get.mockReset();
    get.mockResolvedValue([]);
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('names the current section and its group, opens the grouped list, and closes on a choice', async () => {
    await mount('/reglages/apropos');
    const picker = root.querySelector<HTMLButtonElement>('.sm\\:hidden button[aria-expanded]')!;
    expect(picker.getAttribute('aria-expanded')).toBe('false');
    expect(picker.textContent).toContain(label('groups.instance'));
    expect(picker.textContent).toContain(label('tabs.about'));

    await act(async () => fireEvent.click(picker));
    expect(picker.getAttribute('aria-expanded')).toBe('true');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.sm\\:hidden a')];
    // Every tab an administrator has, once each, the current one marked.
    expect(links).toHaveLength(10);
    expect(links.find((a) => a.getAttribute('aria-current') === 'page')!.textContent).toBe(
      label('tabs.about'),
    );
    expect(root.querySelector('.sm\\:hidden')!.textContent).toContain(label('groups.connections'));

    await act(async () =>
      fireEvent.click(links.find((a) => a.textContent === label('tabs.syncs'))!),
    );
    expect(picker.getAttribute('aria-expanded')).toBe('false');
    expect(picker.textContent).toContain(label('tabs.syncs'));
  });
});
