import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { refuseStorage } from '../../test/localStorage';

// A browser that refuses site data: the address of a fresh link must still be copyable.
refuseStorage();

const { get, post, del } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { ShareLinkCard } = await import('./ShareLinkCard');

const TOKEN = 'k3V9sZq1Yw0mQe7bT2uHcA8xLr5nPdJf4GiOoNyXvUE';
const LINK = {
  id: 'l1',
  note: 'Mon notaire',
  charts: ['net_worth', 'allocation'],
  mode: 'proportions',
  code: '482913',
  expiresAt: '2027-01-28T10:00:00.000Z',
  openCount: 0,
  lastOpenedAt: null,
};

let root: HTMLElement;
let links: (typeof LINK)[] = [];
const label = (key: string) => i18n.t(`settings:${key}`);
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const buttonSaying = (text: string) => {
  const found = [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text,
  );
  if (!found) throw new Error(`no button saying ${text}`);
  return found;
};

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <ShareLinkCard />
    </QueryClientProvider>,
  ).container;
}

describe('the share link card', () => {
  beforeEach(async () => {
    links = [];
    get.mockReset();
    post.mockReset();
    del.mockReset();
    get.mockImplementation(() => Promise.resolve(links));
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('offers the address of a link just created even when the browser keeps nothing', async () => {
    mount();
    await settle();
    await click(buttonSaying(label('shareLink.new')));
    await act(async () => {
      const box = root.querySelector('#share-note')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        'Mon notaire',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    post.mockImplementation(() => {
      links = [LINK];
      return Promise.resolve({ ...LINK, token: TOKEN });
    });
    await click(buttonSaying(label('shareLink.create')));
    await settle();

    const open = root.querySelector<HTMLAnchorElement>('a[target="_blank"]');
    expect(open?.href).toBe(`${window.location.origin}/lien#${TOKEN}`);
  });

  it('asks before revoking, and revokes only on the confirmation', async () => {
    links = [LINK];
    del.mockResolvedValue(undefined);
    mount();
    await settle();

    await click(buttonSaying(label('shareLink.revoke')));
    expect(del).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(label('shareLink.revokeTitle'));

    const confirm = [...document.querySelectorAll('.dialog-actions button')].find(
      (b) => b.textContent?.trim() === label('shareLink.revoke'),
    )!;
    await click(confirm);
    expect(del).toHaveBeenCalledWith('/share-links/l1');
  });
});
