import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';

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
  code: '482913' as string | null,
  token: TOKEN as string | null,
  unreadable: false,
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

  it('asks for the password to create a link, and offers its address from the list, whichever browser made it', async () => {
    mount();
    await settle();
    await click(buttonSaying(label('shareLink.new')));
    const fill = (selector: string, value: string) =>
      act(async () => {
        const box = root.querySelector(selector)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await fill('#share-note', 'Mon notaire');
    await fill('#share-password', 'correct horse');
    post.mockImplementation(() => {
      links = [LINK];
      return Promise.resolve(LINK);
    });
    await click(buttonSaying(label('shareLink.create')));
    await settle();

    expect(post).toHaveBeenCalledWith(
      '/share-links',
      expect.objectContaining({ note: 'Mon notaire', password: 'correct horse' }),
    );
    const open = root.querySelector<HTMLAnchorElement>('a[target="_blank"]');
    expect(open?.href).toBe(`${window.location.origin}/lien#${TOKEN}`);
  });

  it('forgets a typed password when the form is cancelled', async () => {
    mount();
    await settle();
    await click(buttonSaying(label('shareLink.new')));
    await act(async () => {
      const box = root.querySelector('#share-password')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        'correct horse',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(buttonSaying(label('shareLink.cancel')));
    await click(buttonSaying(label('shareLink.new')));
    expect(root.querySelector<HTMLInputElement>('#share-password')!.value).toBe('');
  });

  it('says a link is unreadable after a restore under another key, and offers no address for it', async () => {
    links = [{ ...LINK, token: null, code: null, unreadable: true }];
    mount();
    await settle();

    expect(root.textContent).toContain(label('shareLink.unreadable'));
    expect(root.querySelector('a[target="_blank"]')).toBeNull();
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
