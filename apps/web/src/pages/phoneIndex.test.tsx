import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';

installLocalStorage();

const { get } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({
  user: { username: 'ada', email: 'ada@example.test', role: 'admin', isDemo: false },
}));
const { Settings } = await import('./Settings');
const { Tools } = await import('./Tools');

let root: HTMLElement;
let path = '';
function Where() {
  path = useLocation().pathname;
  return null;
}

async function mount(at: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/reglages/*" element={<Settings />} />
          <Route path="/outils" element={<Tools />} />
          <Route path="/outils/:slug" element={<Tools />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  ).container;
  await settle();
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = async (el: Element) => {
  await act(async () => fireEvent.click(el));
  await settle();
};
const link = (text: string) =>
  [...root.querySelectorAll('a')].find((a) => a.textContent?.includes(text))!;
const s = (key: string, values: Record<string, unknown> = {}) => i18n.t(`settings:${key}`, values);

describe('a page of sections on a phone: the list, then one section per screen', () => {
  const media = { phone: installMatchMedia(true) };
  beforeAll(() => media.phone.emit(true));
  afterAll(() => installMatchMedia(false));
  beforeEach(async () => {
    get.mockReset();
    get.mockImplementation(async (p: string) =>
      p === '/bank-sync'
        ? { enabled: true, accounts: [{ id: 'a', linked: true }] }
        : p === '/api-keys'
          ? [{}, {}]
          : [],
    );
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('lists the settings under their groups with what each holds, and opens one with the way back', async () => {
    await mount('/reglages');
    expect(root.querySelector('[role=tablist]')).toBeNull();
    expect(root.textContent).toContain(s('groups.connections'));
    expect(root.textContent).toContain('ada@example.test');
    expect(root.textContent).toContain(s('summary.banks', { count: 1 }));
    expect(root.textContent).toContain(s('summary.keys', { count: 2 }));
    expect(root.querySelectorAll('nav a')).toHaveLength(11);

    await click(link(s('tabs.about')));
    expect(path).toBe('/reglages/apropos');
    expect(root.querySelector('h1')!.textContent).toBe(s('tabs.about'));
    const back = root.querySelector<HTMLAnchorElement>('a[href="/reglages"]')!;
    expect(back.textContent).toContain(s('title'));

    // "You" has an address of its own on a phone, /reglages being the list there.
    await click(back);
    await click(link(s('tabs.you')));
    expect(path).toBe('/reglages/vous');
    expect(root.querySelector('h1')!.textContent).toBe(s('tabs.you'));
  });

  it('opens a section linked directly, without the list in front of it', async () => {
    await mount('/reglages/synchronisations');
    expect(root.querySelector('h1')!.textContent).toBe(s('tabs.syncs'));
    expect(root.querySelector('a[href="/reglages"]')).not.toBeNull();
  });

  it('lists the simulators by family, and opens each with the way back', async () => {
    await mount('/outils');
    expect(path).toBe('/outils');
    const first = root.querySelector<HTMLAnchorElement>('nav a[href^="/outils/"]')!;
    await click(first);
    expect(path).toBe(first.getAttribute('href'));
    expect(root.querySelector('a[href="/outils"]')).not.toBeNull();
    expect(root.querySelector('[role=tablist]:not(.max-sm\\:hidden)')).toBeNull();
  });
});

describe('the same pages on a wider screen', () => {
  beforeAll(() => installMatchMedia(false));
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it('keeps the rail, lands on the first simulator, and sends the phone address of "You" home', async () => {
    await mount('/outils');
    expect(path).not.toBe('/outils');
    cleanup();
    await mount('/reglages/vous');
    expect(path).toBe('/reglages');
    expect(root.querySelector('[role=tablist]')).not.toBeNull();
  });
});
